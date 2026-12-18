import { Client, Room } from '@colyseus/core';
import {
  BITE_COOLDOWN_S,
  BITE_WINDUP_S,
  C2S,
  CHAMPION_RESPAWN_SEC,
  DAMAGE_CREDIT_WINDOW_MS,
  DOMINANCE_REPEAT_WINDOW_MS,
  DOWNED_SECONDS,
  WORLD_BOUNDS,
  WORLD_GRID,
  WORLD_OBSTACLES,
  HUB_CHAMPION,
  getMission,
  ALL_MISSIONS,
  HUB_LAYOUT,
  FOOD_HEAL_FRAC,
  FOOD_REACH_M,
  FOOD_RESPAWN_S,
  FOOD_STAMINA_FRAC,
  VEHICLE_DAMAGE_FRAC,
  staminaPool,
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
  HUMANS_NEAR_PLAYER,
  HUMAN_SPAWN_MAX_M,
  HUMAN_DESPAWN_M,
  MAX_DYNAMIC_HUMANS,
  pavementSpot,
  type HumanRole,
} from '@dog/shared';
import { DogState, RegionState } from '@dog/shared/schema';
import type { Actor, NpcActor, PlayerActor } from './actors';
import { BARK_REACH_M, FRIEND_TALKS, FRIEND_XP, INTERACT_REACH_M, canStart, newRun, onBark, onBefriend, onDefeat, onInteract, pointsFor, targetRole, tickMission, tryPee, type MissionEvent } from './missionEngine';
import { spawnVehicles, stepVehicle, VEHICLE_RADIUS, type VehicleActor } from './vehicles';
import { onCounter } from './missionEngine';
import { createWalker, spawnAllHumans, stepHuman, syncHuman, type HumanActor } from './humans';
import { createNpc, thinkNpc, type NpcSpec } from './npc';

const MAX_QUEUE = 10;
const MAX_BUDGET = 0.25;
const MAX_MSGS_PER_SEC = 60; // 30 Hz input + actions + slack
const NPC_TARGET_COUNT = Number(process.env.DOG_NPC_COUNT ?? 28);
/** Test hook: DOG_SHIELD_SECONDS=0 disables the new-player spawn shield. */
const SHIELD_SECONDS = Number(process.env.DOG_SHIELD_SECONDS ?? SPAWN_SHIELD_S);
const NPC_DOWNED_REMOVE_MS = 2000;
const PEE_COOLDOWN_MS = 1500;
const DAY_MS = DOMINANCE_REPEAT_WINDOW_MS;

const scaleOf = (a: Actor) => SIZE_CLASSES[getBreed(a.dog.breedId).sizeClass].modelScale;
const paramsOf = (a: Actor) => ({
  stats: getBreed(a.dog.breedId).stats,
  modelScale: scaleOf(a),
  bounds: WORLD_BOUNDS,
  obstacles: WORLD_OBSTACLES,
  grid: WORLD_GRID,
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
  private humans = new Map<string, HumanActor>();
  private vehicles = new Map<string, VehicleActor>();
  /** Food piece id -> epoch ms when it comes back. */
  private eatenFood = new Map<string, number>();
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
      else if (msg?.type === 'interact') this.missionAction(p, 'interact');
      else if (msg?.type === 'bark') this.missionAction(p, 'bark');
    });

    this.onMessage(C2S.missionAccept, (client, msg: { missionId?: string }) => {
      const p = this.players.get(client.sessionId);
      if (!p || !this.allowMessage(p)) return;
      const id = typeof msg?.missionId === 'string' ? msg.missionId : '';
      if (!canStart(id)) return this.notice(p, 'That mission is not available yet.');
      const wanted = getMission(id).breed;
      if (wanted && wanted !== p.progress.breedId) return this.notice(p, `Only a ${getBreed(wanted).name} can take that mission.`);
      p.nextMissionAt = 0;
      p.mission = newRun(id);
      this.sendMissionUpdate(p);
      this.notice(p, `Mission started: ${getMission(id).name}`);
    });
    this.onMessage(C2S.missionAbandon, (client) => {
      const p = this.players.get(client.sessionId);
      if (!p || !this.allowMessage(p) || !p.mission) return;
      p.mission = null;
      p.nextMissionAt = Date.now() + 3500;
      this.sendMissionUpdate(p);
      this.notice(p, 'Mission abandoned. A new one starts shortly.');
    });
    this.onMessage(C2S.missionSkip, (client) => {
      const p = this.players.get(client.sessionId);
      if (!p || !this.allowMessage(p)) return;
      if (p.mission) p.skipped.add(p.mission.missionId);
      p.mission = null;
      this.startNextMission(p, 'Skipped.');
    });

    if (process.env.DOG_VEHICLES !== '0') {
      for (const v of spawnVehicles()) {
        this.vehicles.set(v.id, v);
        this.state.dogs.set(v.id, v.dog);
      }
    }
    if (process.env.DOG_HUMANS !== '0') {
      for (const h of spawnAllHumans().slice(0, Number(process.env.DOG_HUMAN_COUNT ?? 1000))) {
        this.humans.set(h.id, h);
        syncHuman(h);
        this.state.dogs.set(h.id, h.dog);
      }
    }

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
      talks: new Map(),
      friends: new Set(),
      peeReadyAt: 0,
      mission: newRun(),
      completed: new Set(),
      skipped: new Set(),
      nextMissionAt: 0,
    };
    this.players.set(client.sessionId, player);
    this.syncDog(player);
    this.state.dogs.set(client.sessionId, dog);
    this.sendMissionUpdate(player);
    this.sendMissionLog(player);
    player.client.send(S2C.food, { eaten: [...this.eatenFood.keys()] });
    this.notice(player, `Welcome, ${dog.name}! Arrow keys move, J bites, K talks to people, E marks poles. Beat dogs your size to evolve faster.`);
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

  private crowdAt = 0;
  /** Keep ~HUMANS_NEAR_PLAYER people walking around every player; drop them once everyone is far away. */
  private manageCrowd(now: number) {
    if (process.env.DOG_HUMANS === '0' || now < this.crowdAt) return;
    this.crowdAt = now + 500;
    const ps = [...this.players.values()];
    const dyn = [...this.humans.values()].filter((h) => h.dynamic);
    for (const h of dyn) {
      if (!ps.some((p) => Math.hypot(p.move.x - h.x, p.move.z - h.z) < HUMAN_DESPAWN_M)) {
        this.humans.delete(h.id);
        this.state.dogs.delete(h.id);
      }
    }
    let total = dyn.length;
    const target = Number(process.env.DOG_CROWD ?? Math.round(HUMANS_NEAR_PLAYER * 1.1));
    for (const p of ps) {
      let near = 0;
      for (const h of this.humans.values()) if (Math.hypot(p.move.x - h.x, p.move.z - h.z) < HUMAN_SPAWN_MAX_M) near++;
      // Fill in bursts so people keep appearing around a player who is moving.
      for (let k = 0; k < 60 && near < target && total < MAX_DYNAMIC_HUMANS; k++) {
        const spot = pavementSpot(p.move.x, p.move.z, near < target / 2 ? 25 : 70, HUMAN_SPAWN_MAX_M, Math.random);
        if (!spot) break;
        const q = Math.random();
        const role: HumanRole = q < 0.55 ? 'neighbor' : q < 0.67 ? 'tourist' : q < 0.79 ? 'student' : q < 0.9 ? 'driver' : 'vendor';
        const h = createWalker(role, spot.path, spot.idx);
        this.humans.set(h.id, h);
        syncHuman(h);
        this.state.dogs.set(h.id, h.dog);
        near++;
        total++;
      }
    }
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
    if (a.kind === 'player') {
      const bp = a as PlayerActor;
      if (bp.mission) this.applyMissionEvent(bp, onCounter(bp.mission, 'bites', 1));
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

    if (winner?.kind === 'player') {
      this.reward(winner as PlayerActor, victim, now);
      const wp = winner as PlayerActor;
      if (wp.mission) {
        const isNpcDog = victim.kind === 'npc';
        this.applyMissionEvent(
          wp,
          onDefeat(wp.mission, {
            champion: victim.dog.champion,
            isNpcDog,
            sizeClass: getBreed(victim.dog.breedId).sizeClass,
            breedId: victim.dog.breedId,
            temperament: victim.dog.temperament,
          }),
        );
      }
    }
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
    const m = p.mission;
    if (!m) {
      p.client.send(S2C.missionUpdate, { missionId: null, auto: p.nextMissionAt > 0, progress: 0, target: 0, marked: [], points: [], role: null });
      return;
    }
    const def = getMission(m.missionId);
    p.client.send(S2C.missionUpdate, {
      missionId: m.missionId,
      name: def.name,
      breed: def.breed ? getBreed(def.breed).name : null,
      text: m.spec.text,
      progress: m.spec.kind === 'tail' ? Math.floor(m.progress) : m.progress,
      target: m.target,
      marked: [...m.marked],
      points: pointsFor(m),
      role: targetRole(m),
      carrying: m.carrying,
      endsAt: m.spec.timeLimitSec ? m.startedAt + m.spec.timeLimitSec * 1000 : 0,
    });
  }

  /**
   * Missions run automatically: whenever a player has none, the next one is chosen for them. Half the time it is one of
   * their breed's specials (if any are left), otherwise a universal one, always among the easier ones not done yet.
   */
  private pickMission(p: PlayerActor): string | null {
    const breed = p.progress.breedId;
    const open = (m: { id: string; breed?: string; implemented: boolean }) =>
      m.implemented && canStart(m.id) && (!m.breed || m.breed === breed) && m.id !== 'mark_territory';
    for (let pass = 0; pass < 3; pass++) {
      if (pass === 1) p.skipped.clear();
      if (pass === 2) p.completed.clear();
      const pool = ALL_MISSIONS.filter((m) => open(m) && !p.completed.has(m.id) && !p.skipped.has(m.id));
      if (!pool.length) continue;
      const special = pool.filter((m) => m.breed);
      const universal = pool.filter((m) => !m.breed);
      const src = special.length && (!universal.length || Math.random() < 0.5) ? special : universal;
      const easy = [...src].sort((a, b) => a.xp - b.xp).slice(0, 8);
      return easy[Math.floor(Math.random() * easy.length)].id;
    }
    return null;
  }

  private startNextMission(p: PlayerActor, prefix = '') {
    const id = this.pickMission(p);
    p.nextMissionAt = 0;
    if (!id) {
      p.mission = null;
      this.sendMissionUpdate(p);
      return;
    }
    p.mission = newRun(id);
    this.sendMissionUpdate(p);
    this.sendMissionLog(p);
    const def = getMission(id);
    this.notice(p, `${prefix} ${def.breed ? `${getBreed(def.breed).name} special` : 'New mission'}: ${def.name}`.trim());
  }

  private sendMissionLog(p: PlayerActor) {
    p.client.send(S2C.missionLog, { completed: [...p.completed] });
  }

  /** Applies the outcome of a mission step: text, completion payout, failure. */
  private applyMissionEvent(p: PlayerActor, ev: MissionEvent) {
    const m = p.mission;
    if (!m) return;
    if (ev.say) {
      const h = ev.say.humanId ? this.humans.get(ev.say.humanId) : undefined;
      if (h) {
        h.reactUntil = Date.now() + 2500;
        h.yaw = Math.atan2(p.move.x - h.x, p.move.z - h.z);
        syncHuman(h);
      }
      p.client.send(S2C.say, { humanId: ev.say.humanId ?? null, text: ev.say.text });
    }
    if (ev.failed) {
      this.notice(p, `${ev.failed} A new mission starts shortly.`);
      p.mission = null;
      p.nextMissionAt = Date.now() + 3500;
      this.sendMissionUpdate(p);
      return;
    }
    if (ev.complete) {
      this.sendMissionUpdate(p);
      p.client.send(S2C.missionComplete, { missionId: m.missionId, xp: ev.complete.xp });
      p.client.send(S2C.xp, { amount: ev.complete.xp, reason: 'mission' });
      this.applyProgress(p, addXp(p.progress, ev.complete.xp));
      p.completed.add(m.missionId);
      p.mission = null;
      p.nextMissionAt = Date.now() + 3500;
      this.sendMissionUpdate(p);
      this.sendMissionLog(p);
      return;
    }
    if (ev.changed) this.sendMissionUpdate(p);
  }

  /** Walking over a food scrap eats it (when hurt or tired). The scrap vanishes until it respawns. */
  private autoEat(p: PlayerActor, now: number) {
    if (p.dog.status === 'downed') return;
    const pool = staminaPool(getBreed(p.dog.breedId).stats.sta);
    if (p.dog.hp >= p.dog.maxHp - 0.5 && p.move.stamina >= pool - 0.5) return;
    let best: { id: string; d: number } | null = null;
    for (const f of HUB_LAYOUT.food) {
      if (this.eatenFood.has(f.id)) continue;
      const d = Math.hypot(f.x - p.move.x, f.z - p.move.z);
      if (d <= FOOD_REACH_M && (!best || d < best.d)) best = { id: f.id, d };
    }
    if (!best) return;
    this.eatenFood.set(best.id, now + FOOD_RESPAWN_S * 1000);
    const hp0 = p.dog.hp;
    p.dog.hp = Math.min(p.dog.maxHp, p.dog.hp + p.dog.maxHp * FOOD_HEAL_FRAC);
    const st0 = p.move.stamina;
    p.move.stamina = Math.min(pool, p.move.stamina + pool * FOOD_STAMINA_FRAC);
    p.dog.anim = 'eat';
    p.animUntil = now + 700;
    p.client.send(S2C.notice, { text: `Yum! +${Math.round(p.dog.hp - hp0)} HP, +${Math.round(p.move.stamina - st0)} stamina` });
    this.broadcast(S2C.food, { eaten: [...this.eatenFood.keys()] });
  }

  /** K near a person: every talk counts toward friendship, whatever mission is active. */
  private talkToNearest(p: PlayerActor, now: number): boolean {
    let best: HumanActor | null = null;
    let bd = INTERACT_REACH_M;
    for (const h of this.humans.values()) {
      const d = Math.hypot(h.x - p.move.x, h.z - p.move.z);
      if (d <= bd) {
        best = h;
        bd = d;
      }
    }
    if (!best) return false;
    const h = best;
    h.reactUntil = now + 2500;
    h.yaw = Math.atan2(p.move.x - h.x, p.move.z - h.z);
    syncHuman(h);
    if (p.friends.has(h.id)) {
      p.client.send(S2C.say, { humanId: h.id, text: `"${h.dog.name}: Good to see you again, friend!"` });
      return true;
    }
    const n = (p.talks.get(h.id) ?? 0) + 1;
    p.talks.set(h.id, n);
    if (n < FRIEND_TALKS) {
      p.client.send(S2C.say, { humanId: h.id, text: `"Hello there!" (friendship ${n}/${FRIEND_TALKS})` });
      return true;
    }
    p.friends.add(h.id);
    p.client.send(S2C.say, { humanId: h.id, text: '"We\'re friends now!"' });
    this.notice(p, `New friend! ${h.dog.name} (${p.friends.size} friends)`);
    p.client.send(S2C.xp, { amount: FRIEND_XP, reason: 'new friend' });
    this.applyProgress(p, addXp(p.progress, FRIEND_XP));
    if (p.mission) this.applyMissionEvent(p, onBefriend(p.mission, h));
    return true;
  }

  private missionAction(p: PlayerActor, kind: 'interact' | 'bark') {
    const now = Date.now();
    const humans = [...this.humans.values()];
    if (kind === 'interact') {
      const talked = this.talkToNearest(p, now);
      // Mission-specific K actions (greet, pose, deliver) still run when a mission is active.
      if (!p.mission) return talked ? undefined : this.notice(p, 'Walk up to a person and press K to talk. Three talks make a friend.');
      if (p.mission.spec.kind === 'befriend') return;
    }
    if (!p.mission) return this.notice(p, 'No active mission. Press M to pick one.');
    const ev =
      kind === 'interact'
        ? onInteract(p.mission, p.move.x, p.move.z, humans, now)
        : onBark(p.mission, p.move.x, p.move.z, humans, now);
    if (kind === 'bark') {
      p.dog.anim = 'bark';
      p.animUntil = now + 500;
    }
    this.applyMissionEvent(p, ev);
  }

  private pee(p: PlayerActor, now: number) {
    if (now < p.peeReadyAt) return;
    p.peeReadyAt = now + PEE_COOLDOWN_MS;
    if (!p.mission) return this.notice(p, 'No active mission. Press M to pick one.');
    const r = tryPee(p.mission, p.move.x, p.move.z);
    if (r.result === 'no_pole') return this.notice(p, 'No hydrant nearby. Get close to a red hydrant (yellow ring).');
    if (r.result === 'already') return this.notice(p, 'You already marked this hydrant.');
    p.dog.anim = 'pee';
    p.animUntil = now + 1200;
    if (r.result === 'complete') this.applyMissionEvent(p, { changed: true, complete: { xp: r.xp } });
    else this.sendMissionUpdate(p);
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
      let sprintedDist = 0;
      for (const input of p.queue) {
        p.lastSeq = input.seq;
        if (p.dog.status === 'downed') continue;
        const d = Math.min(input.dt, MAX_INPUT_DT);
        if (p.budget < d) continue; // over budget: drop (speed-hack guard)
        p.budget -= d;
        const grounded = p.move.y <= 0 && p.move.vy <= 0;
        const sx = p.move.x;
        const sz = p.move.z;
        p.move = stepMovement(p.move, { ...input, dt: d }, params);
        if (input.jump && grounded && p.mission) this.applyMissionEvent(p, onCounter(p.mission, 'jumps', 1));
        if (input.sprint && p.move.stamina > 0) sprintedDist += Math.hypot(p.move.x - sx, p.move.z - sz);
      }
      if (p.mission) {
        const moved = Math.hypot(p.move.x - before.x, p.move.z - before.z);
        if (moved > 0.001 && moved < 12) {
          this.applyMissionEvent(p, onCounter(p.mission, 'travel', moved));
          if (sprintedDist > 0) this.applyMissionEvent(p, onCounter(p.mission, 'sprint', Math.min(moved, sprintedDist)));
        }
      }
      p.queue.length = 0;
      this.updateAnim(p, now, before);
    }

    // Food scraps come back after a while
    if (this.eatenFood.size) {
      let back = false;
      for (const [id, at] of this.eatenFood) {
        if (now >= at) {
          this.eatenFood.delete(id);
          back = true;
        }
      }
      if (back) this.broadcast(S2C.food, { eaten: [...this.eatenFood.keys()] });
    }

    // Traffic: drive, and knock over dogs that step in front of a car
    for (const v of this.vehicles.values()) {
      stepVehicle(v, dt);
      for (const a of playerList) {
        if (a.dog.status !== 'alive' || isInSafeZone(a.move.x, a.move.z)) continue;
        if (a.move.y > 1.4) continue; // jumped clear
        const reach = VEHICLE_RADIUS + 0.35 * scaleOf(a);
        if (Math.abs(a.move.x - v.x) > reach + 2 || Math.abs(a.move.z - v.z) > reach + 2) continue;
        // Car footprint: a 4.4 x 2 m box along its heading.
        const dx = a.move.x - v.x;
        const dz = a.move.z - v.z;
        const sn = Math.sin(v.yaw);
        const cs = Math.cos(v.yaw);
        const fwd = dx * sn + dz * cs;
        const side = dx * cs - dz * sn;
        const r = 0.35 * scaleOf(a);
        if (Math.abs(fwd) > 2.2 + r || Math.abs(side) > 1 + r) continue;
        if ((v.hitUntil.get(a.id) ?? 0) > now) continue;
        v.hitUntil.set(a.id, now + 1500);
        const dmg = Math.round(a.dog.maxHp * VEHICLE_DAMAGE_FRAC);
        a.dog.hp = Math.max(0, a.dog.hp - dmg);
        a.lastDamagedAt = now;
        // Knock the dog sideways off the road lane.
        const push = (Math.sign(side) || 1) * 2.4;
        a.move.x += cs * push;
        a.move.z -= sn * push;
        this.broadcast(S2C.hit, { attackerId: v.id, targetId: a.id, damage: dmg, hp: a.dog.hp });
        this.notice(a, 'Watch out for cars!');
        if (a.dog.hp <= 0) this.defeat(a, now);
      }
    }

    for (const p of playerList) this.autoEat(p, now);

    // Humans: walk their loops
    this.manageCrowd(now);
    const humanList = [...this.humans.values()];
    for (const h of humanList) {
      stepHuman(h, dt, now);
      syncHuman(h);
    }
    // Mission ticks (visits, tailing, fetching, time limits)
    for (const p of playerList) {
      if (!p.mission && p.nextMissionAt && now >= p.nextMissionAt) this.startNextMission(p);
      if (!p.mission || p.dog.status === 'downed') continue;
      const ev = tickMission(p.mission, p.move.x, p.move.z, humanList, now, dt);
      if (ev.changed || ev.say || ev.complete || ev.failed) this.applyMissionEvent(p, ev);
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
