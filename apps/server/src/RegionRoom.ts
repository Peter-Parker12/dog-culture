import { Client, Room } from '@colyseus/core';
import {
  BITE_COOLDOWN_S,
  BITE_WINDUP_S,
  C2S,
  CHAMPION_RESPAWN_SEC,
  DAMAGE_CREDIT_WINDOW_MS,
  DOMINANCE_REPEAT_WINDOW_MS,
  DOWNED_SECONDS,
  HUB_BOUNDS,
  HUB_CHAMPION,
  HUB_OBSTACLES,
  HUB_SPAWN,
  MAX_CLIENTS_PER_REGION,
  MAX_INPUT_DT,
  NPC_RESPAWN_SEC,
  PROTOCOL_VERSION,
  REGEN_DELAY_MS,
  REGEN_PER_SEC,
  RESPAWN_INVULN_S,
  S2C,
  SAFE_ZONE_REGEN_PER_SEC,
  SHIELD_MAX_TIER,
  SIZE_CLASSES,
  SPAWN_SHIELD_S,
  STARTER_BREED_ID,
  TICK_RATE,
  addDominanceWins,
  addXp,
  biteDamage,
  combatXpFor,
  evaluateDominanceWin,
  getBreed,
  inBiteArc,
  initialMoveState,
  isInSafeZone,
  maxHp,
  nextBreed,
  sanitizeInput,
  sanitizeName,
  stepMovement,
  xpAfterDefeat,
  type ActionMessage,
  type JoinOptions,
  type MoveInput,
  type PromotionResult,
} from '@dog/shared';
import { DogState, RegionState } from '@dog/shared/schema';
import type { Actor, NpcActor, PlayerActor } from './actors';
import { newRun, objectiveTarget, tryPee } from './missionEngine';
import { createNpc, thinkNpc, type NpcSpec } from './npc';

const MAX_QUEUE = 10;
const MAX_BUDGET = 0.25;
const MAX_MSGS_PER_SEC = 60; // 30 Hz input + actions + slack
const NPC_TARGET_COUNT = Number(process.env.DOG_NPC_COUNT ?? 14);
/** Test hook: DOG_SHIELD_SECONDS=0 disables the new-player spawn shield. */
const SHIELD_SECONDS = Number(process.env.DOG_SHIELD_SECONDS ?? SPAWN_SHIELD_S);
const NPC_DOWNED_REMOVE_MS = 2000;
const PEE_COOLDOWN_MS = 1500;
const DAY_MS = DOMINANCE_REPEAT_WINDOW_MS;

const scaleOf = (a: Actor) => SIZE_CLASSES[getBreed(a.dog.breedId).sizeClass].modelScale;
const paramsOf = (a: Actor) => ({
  stats: getBreed(a.dog.breedId).stats,
  modelScale: scaleOf(a),
  bounds: HUB_BOUNDS,
  obstacles: HUB_OBSTACLES,
});

/**
 * One room per region instance. Authoritative movement, bite combat with defeat/respawn,
 * NPC dogs, Dominance + XP progression and the first mission. Everything that affects fairness
 * is decided here (DESIGN.md section 0, rule 4).
 */
export class RegionRoom extends Room<RegionState> {
  maxClients = MAX_CLIENTS_PER_REGION;
  private players = new Map<string, PlayerActor>();
  private npcs = new Map<string, NpcActor>();
  private respawnQueue: { at: number; spec: NpcSpec }[] = [];
  private regionId = 'hub';

  // ---------------------------------------------------------------- lifecycle

  onCreate(options: JoinOptions) {
    this.regionId = options.regionId ?? 'hub';
    this.setState(new RegionState());
    this.setSimulationInterval((ms) => this.tick(ms / 1000), 1000 / TICK_RATE);

    this.onMessage(C2S.input, (client, raw: Partial<MoveInput>) => {
      const p = this.players.get(client.sessionId);
      if (!p || !this.allowMessage(p)) return;
      if (p.queue.length >= MAX_QUEUE) p.queue.shift();
      p.queue.push(sanitizeInput(raw));
    });

    this.onMessage(C2S.action, (client, msg: ActionMessage) => {
      const p = this.players.get(client.sessionId);
      if (!p || !this.allowMessage(p) || p.dog.status === 'downed') return;
      if (msg?.type === 'bite') this.startBite(p, Date.now());
      else if (msg?.type === 'pee') this.pee(p, Date.now());
    });

    for (let i = 0; i < NPC_TARGET_COUNT; i++) this.spawnNpc({});
    if (NPC_TARGET_COUNT > 0) this.spawnNpc({ ...HUB_CHAMPION, champion: true });
  }

  onAuth(_client: Client, options: JoinOptions) {
    if (options?.protocol !== undefined && options.protocol !== PROTOCOL_VERSION) {
      throw new Error('protocol_mismatch');
    }
    return true;
  }

  onJoin(client: Client, options: JoinOptions) {
    const now = Date.now();
    const breed = getBreed(STARTER_BREED_ID);
    const dog = new DogState();
    dog.id = client.sessionId;
    dog.kind = 'player';
    dog.name = sanitizeName(options?.name);
    dog.breedId = breed.id;
    dog.maxHp = maxHp(breed.stats.hp);
    dog.hp = dog.maxHp;

    const jitter = () => (Math.random() - 0.5) * 6;
    const player: PlayerActor = {
      id: client.sessionId,
      kind: 'player',
      client,
      dog,
      move: initialMoveState(HUB_SPAWN.x + jitter(), HUB_SPAWN.z + jitter(), breed.stats),
      dmgMult: 1,
      attackReadyAt: 0,
      pendingBiteAt: 0,
      animUntil: 0,
      invulnUntil: breed.tier <= SHIELD_MAX_TIER ? now + SHIELD_SECONDS * 1000 : 0,
      downedUntil: 0,
      lastDamagedAt: 0,
      damageFrom: new Map(),
      queue: [],
      budget: 0,
      lastSeq: 0,
      msgCount: 0,
      msgWindowStart: now,
      progress: { breedId: breed.id, xp: 0, dominanceWins: 0 },
      recent: [],
      lostTo: new Map(),
      peeReadyAt: 0,
      mission: newRun(),
    };
    this.players.set(client.sessionId, player);
    this.syncDog(player);
    this.state.dogs.set(client.sessionId, dog);
    this.sendMissionUpdate(player);
    this.notice(player, `Welcome, ${dog.name}! Left-click to bite, E to mark poles. Beat dogs your size to evolve faster.`);
    console.log(`[${this.regionId}] ${dog.name} joined (${this.players.size} players, ${this.npcs.size} NPC dogs)`);
  }

  onLeave(client: Client) {
    this.players.delete(client.sessionId);
    this.state.dogs.delete(client.sessionId);
  }

  // ---------------------------------------------------------------- helpers

  private allowMessage(p: PlayerActor): boolean {
    const now = Date.now();
    if (now - p.msgWindowStart >= 1000) {
      p.msgWindowStart = now;
      p.msgCount = 0;
    }
    return ++p.msgCount <= MAX_MSGS_PER_SEC;
  }

  private notice(p: PlayerActor, text: string) {
    p.client.send(S2C.notice, { text });
  }

  private spawnNpc(spec: NpcSpec) {
    const npc = createNpc(spec);
    this.npcs.set(npc.id, npc);
    this.syncDog(npc);
    this.state.dogs.set(npc.id, npc.dog);
  }

  private actorById(id: string): Actor | undefined {
    return this.players.get(id) ?? this.npcs.get(id);
  }

  private allActors(): Actor[] {
    return [...this.players.values(), ...this.npcs.values()];
  }

  private syncDog(a: Actor) {
    const d = a.dog;
    d.x = a.move.x;
    d.y = a.move.y;
    d.z = a.move.z;
    d.vy = a.move.vy;
    d.yaw = a.move.yaw;
    d.stamina = a.move.stamina;
    if (a.kind === 'player') {
      const p = a as PlayerActor;
      d.lastSeq = p.lastSeq;
      d.xp = p.progress.xp;
      d.dominanceWins = p.progress.dominanceWins;
    }
  }

  // ---------------------------------------------------------------- combat

  private startBite(a: Actor, now: number) {
    if (a.dog.status === 'downed' || now < a.attackReadyAt) return;
    if (isInSafeZone(a.move.x, a.move.z)) {
      if (a.kind === 'player') this.notice(a as PlayerActor, 'No fighting in the safe zone.');
      return;
    }
    a.attackReadyAt = now + BITE_COOLDOWN_S * 1000;
    a.pendingBiteAt = now + BITE_WINDUP_S * 1000;
    a.dog.anim = 'bite';
    a.animUntil = now + 450;
    if (a.kind === 'player' && a.invulnUntil > now) a.invulnUntil = 0; // spawn shield ends on first attack
  }

  private resolveBite(attacker: Actor, now: number) {
    attacker.pendingBiteAt = 0;
    if (attacker.dog.status === 'downed' || isInSafeZone(attacker.move.x, attacker.move.z)) return;
    const aScale = scaleOf(attacker);
    const candidates: Actor[] = attacker.kind === 'player' ? this.allActors() : [...this.players.values()];
    let best: { t: Actor; d: number } | null = null;
    for (const t of candidates) {
      if (t.id === attacker.id || t.dog.status !== 'alive') continue;
      if (isInSafeZone(t.move.x, t.move.z)) continue;
      if (!inBiteArc(attacker.move, aScale, t.move, scaleOf(t))) continue;
      const d = Math.hypot(t.move.x - attacker.move.x, t.move.z - attacker.move.z);
      if (!best || d < best.d) best = { t, d };
    }
    if (best) this.applyDamage(attacker, best.t, now);
  }

  private applyDamage(attacker: Actor, target: Actor, now: number) {
    const dmg = biteDamage(getBreed(attacker.dog.breedId).stats.bite) * attacker.dmgMult;
    target.dog.hp = Math.max(0, target.dog.hp - dmg);
    target.lastDamagedAt = now;
    const prev = target.damageFrom.get(attacker.id)?.dmg ?? 0;
    target.damageFrom.set(attacker.id, { dmg: prev + dmg, at: now });
    this.broadcast(S2C.hit, { attackerId: attacker.id, targetId: target.id, damage: Math.round(dmg), hp: target.dog.hp });

    if (target.kind === 'npc' && attacker.kind === 'player') {
      const ai = (target as NpcActor).ai;
      if (ai.temperament === 'friendly') {
        ai.fleeId = attacker.id;
        ai.fleeUntil = now + 6000;
      } else {
        ai.aggroId = attacker.id;
        ai.aggroUntil = now + 15_000;
      }
    }
    if (target.dog.hp <= 0) this.defeat(target, now);
  }

  private topDamager(victim: Actor, now: number): Actor | undefined {
    let best: { id: string; dmg: number } | null = null;
    for (const [id, e] of victim.damageFrom) {
      if (now - e.at > DAMAGE_CREDIT_WINDOW_MS || !this.actorById(id)) continue;
      if (!best || e.dmg > best.dmg) best = { id, dmg: e.dmg };
    }
    return best ? this.actorById(best.id) : undefined;
  }

  private defeat(victim: Actor, now: number) {
    const winner = this.topDamager(victim, now);
    victim.dog.status = 'downed';
    victim.dog.hp = 0;
    victim.dog.anim = 'downed';
    victim.pendingBiteAt = 0;
    victim.damageFrom.clear();

    if (victim.kind === 'player') {
      const v = victim as PlayerActor;
      v.downedUntil = now + DOWNED_SECONDS * 1000;
      v.queue.length = 0;
      v.progress = { ...v.progress, xp: xpAfterDefeat(v.progress.breedId, v.progress.xp) };
      if (winner) {
        const list = v.lostTo.get(winner.id) ?? [];
        list.push(now);
        v.lostTo.set(winner.id, list);
      }
      this.notice(v, winner ? `${winner.dog.name} defeated you. Respawning...` : 'You were defeated. Respawning...');
    } else {
      victim.downedUntil = now + NPC_DOWNED_REMOVE_MS;
    }
    this.broadcast(S2C.downed, { id: victim.id, by: winner?.id ?? null });

    if (winner?.kind === 'player') this.reward(winner as PlayerActor, victim, now);
  }

  private reward(winner: PlayerActor, victim: Actor, now: number) {
    // 1. Combat XP (DESIGN.md 6.3)
    const xp = combatXpFor(victim.dog.breedId);
    const before = winner.progress;
    let res = addXp(before, xp);
    winner.client.send(S2C.xp, { amount: xp, reason: 'combat' });

    // 2. Dominance (DESIGN.md 6.2)
    winner.recent = winner.recent.filter((e) => now - e.at < DAY_MS);
    const verdict = evaluateDominanceWin({
      player: { kind: 'player', id: winner.id, breedId: before.breedId, accountId: winner.id },
      opponent: {
        kind: victim.kind,
        id: victim.id,
        breedId: victim.dog.breedId,
        accountId: victim.kind === 'player' ? victim.id : undefined,
        isChampion: victim.dog.champion,
      },
      dealtMostDamage: true,
      now,
      recent: winner.recent,
      opponentWinsAgainstPlayer24h: (winner.lostTo.get(victim.id) ?? []).filter((t) => now - t < DAY_MS).length,
    });
    winner.recent.push({ opponentId: victim.id, counted: verdict.counted, at: now });

    if (verdict.counted) {
      const next = nextBreed(before.breedId);
      const wins = before.dominanceWins + verdict.weight;
      res = mergePromotions(res, addDominanceWins(res.progress, verdict.weight));
      winner.client.send(S2C.dominanceWin, {
        opponentId: victim.id,
        weight: verdict.weight,
        count: Math.min(wins, next?.dominanceWinsRequired ?? wins),
        required: next?.dominanceWinsRequired ?? 0,
      });
    } else if (verdict.reason !== 'opponent_smaller') {
      this.notice(winner, `No Dominance credit: ${verdict.reason.replace(/_/g, ' ')}.`);
    } else {
      this.notice(winner, 'No Dominance credit: that dog was smaller than you.');
    }
    this.applyProgress(winner, res);
  }

  private applyProgress(p: PlayerActor, res: PromotionResult) {
    p.progress = res.progress;
    for (const promo of res.promotions) {
      const breed = getBreed(promo.breedId);
      p.dog.breedId = breed.id;
      p.dog.maxHp = maxHp(breed.stats.hp);
      p.dog.hp = p.dog.maxHp;
      p.client.send(S2C.levelUp, { breedId: breed.id, via: promo.via });
      this.broadcast(S2C.notice, { text: `${p.dog.name} evolved into a ${breed.name}!` });
    }
  }

  private respawnPlayer(p: PlayerActor, now: number) {
    const breed = getBreed(p.dog.breedId);
    const jitter = () => (Math.random() - 0.5) * 6;
    p.move = initialMoveState(HUB_SPAWN.x + jitter(), HUB_SPAWN.z + jitter(), breed.stats);
    p.dog.hp = p.dog.maxHp;
    p.dog.status = 'invulnerable';
    p.invulnUntil = now + RESPAWN_INVULN_S * 1000;
    p.downedUntil = 0;
    p.dog.anim = 'idle';
    this.broadcast(S2C.respawn, { id: p.id, x: p.move.x, z: p.move.z });
  }

  // ---------------------------------------------------------------- mission

  private sendMissionUpdate(p: PlayerActor) {
    p.client.send(S2C.missionUpdate, {
      missionId: p.mission.missionId,
      objectiveId: 'mark',
      progress: p.mission.marked.size,
      target: objectiveTarget(p.mission.missionId),
      marked: [...p.mission.marked],
    });
  }

  private pee(p: PlayerActor, now: number) {
    if (now < p.peeReadyAt) return;
    p.peeReadyAt = now + PEE_COOLDOWN_MS;
    const r = tryPee(p.mission, p.move.x, p.move.z);
    if (r.result === 'no_pole') return this.notice(p, 'No hydrant nearby. Get close to a red hydrant (yellow ring).');
    if (r.result === 'already') return this.notice(p, 'You already marked this hydrant.');
    p.dog.anim = 'pee';
    p.animUntil = now + 1200;
    this.sendMissionUpdate(p);
    if (r.result === 'complete') {
      p.client.send(S2C.missionComplete, { missionId: p.mission.missionId, xp: r.xp });
      p.client.send(S2C.xp, { amount: r.xp, reason: 'mission' });
      this.applyProgress(p, addXp(p.progress, r.xp));
      p.mission = newRun(p.mission.missionId);
      this.sendMissionUpdate(p);
    }
  }

  // ---------------------------------------------------------------- tick

  private tick(dt: number) {
    const now = Date.now();
    this.state.serverTime = now;
    const playerList = [...this.players.values()];

    // Players: movement
    for (const p of playerList) {
      const params = paramsOf(p);
      p.budget = Math.min(MAX_BUDGET, p.budget + dt);
      const before = { x: p.move.x, z: p.move.z };
      for (const input of p.queue) {
        p.lastSeq = input.seq;
        if (p.dog.status === 'downed') continue;
        const d = Math.min(input.dt, MAX_INPUT_DT);
        if (p.budget < d) continue; // over budget: drop (speed-hack guard)
        p.budget -= d;
        p.move = stepMovement(p.move, { ...input, dt: d }, params);
      }
      p.queue.length = 0;
      this.updateAnim(p, now, before);
    }

    // NPCs: AI then movement
    for (const n of this.npcs.values()) {
      if (n.dog.status === 'downed') continue;
      const before = { x: n.move.x, z: n.move.z };
      const decision = thinkNpc(n, playerList, now);
      n.move = stepMovement(n.move, { seq: 0, dt, ...decision.input }, paramsOf(n));
      if (decision.wantBite) this.startBite(n, now);
      this.updateAnim(n, now, before, decision.growl);
    }

    // Pending bites
    for (const a of this.allActors()) {
      if (a.pendingBiteAt && now >= a.pendingBiteAt) this.resolveBite(a, now);
    }

    // Status, regen, downed timers
    for (const a of this.allActors()) {
      if (a.dog.status === 'downed') {
        if (now >= a.downedUntil) {
          if (a.kind === 'player') this.respawnPlayer(a as PlayerActor, now);
          else this.removeNpc(a as NpcActor, now);
        }
        continue;
      }
      a.dog.status = now < a.invulnUntil ? 'invulnerable' : 'alive';
      if (a.dog.hp < a.dog.maxHp) {
        const inSafe = isInSafeZone(a.move.x, a.move.z);
        const rate = inSafe ? SAFE_ZONE_REGEN_PER_SEC : now - a.lastDamagedAt > REGEN_DELAY_MS ? REGEN_PER_SEC : 0;
        a.dog.hp = Math.min(a.dog.maxHp, a.dog.hp + rate * dt);
      }
    }

    // NPC respawns
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      if (now >= this.respawnQueue[i].at) {
        this.spawnNpc(this.respawnQueue[i].spec);
        this.respawnQueue.splice(i, 1);
      }
    }

    for (const a of this.allActors()) this.syncDog(a);
  }

  private removeNpc(n: NpcActor, now: number) {
    this.npcs.delete(n.id);
    this.state.dogs.delete(n.id);
    const champion = n.dog.champion;
    this.respawnQueue.push({
      at: now + (champion ? CHAMPION_RESPAWN_SEC : NPC_RESPAWN_SEC) * 1000,
      // A fresh individual (new id), same champion identity (DESIGN.md 8.7).
      spec: champion ? { ...HUB_CHAMPION, champion: true } : {},
    });
  }

  private updateAnim(a: Actor, now: number, before: { x: number; z: number }, growl = false) {
    if (a.dog.status === 'downed') return void (a.dog.anim = 'downed');
    if (now < a.animUntil) return;
    const moved = Math.hypot(a.move.x - before.x, a.move.z - before.z) > 0.005;
    a.dog.anim = growl ? 'growl_guard' : moved ? 'run' : 'idle';
  }
}

function mergePromotions(a: PromotionResult, b: PromotionResult): PromotionResult {
  return { progress: b.progress, promotions: [...a.promotions, ...b.promotions] };
}
