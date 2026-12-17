import { Client, Room } from '@colyseus/core';
import {
  AOI_RADIUS_M,
  C2S,
  HUB_BOUNDS,
  HUB_OBSTACLES,
  HUB_SPAWN,
  MAX_CLIENTS_PER_REGION,
  MAX_INPUT_DT,
  PROTOCOL_VERSION,
  SIZE_CLASSES,
  STARTER_BREED_ID,
  TICK_RATE,
  getBreed,
  initialMoveState,
  maxHp,
  sanitizeInput,
  sanitizeName,
  stepMovement,
  type JoinOptions,
  type MoveInput,
  type MoveState,
} from '@dog/shared';
import { DogState, RegionState } from '@dog/shared/schema';

interface Session {
  move: MoveState;
  queue: MoveInput[];
  /** Simulated-time allowance so a client cannot out-run the server clock. */
  budget: number;
  lastSeq: number;
  msgCount: number;
  msgWindowStart: number;
}

const MAX_QUEUE = 10;
const MAX_BUDGET = 0.25;
const MAX_MSGS_PER_SEC = 45; // 30 Hz input + slack

/**
 * One room per region instance. M1 scope: join/leave, authoritative movement with
 * shared prediction code, collision against the greybox hub. Combat, missions and NPC
 * dogs plug into tick() later (BE-5..BE-8).
 */
export class RegionRoom extends Room<RegionState> {
  maxClients = MAX_CLIENTS_PER_REGION;
  private sessions = new Map<string, Session>();
  private regionId = 'hub';

  onCreate(options: JoinOptions) {
    this.regionId = options.regionId ?? 'hub';
    this.setState(new RegionState());
    this.setSimulationInterval((ms) => this.tick(ms / 1000), 1000 / TICK_RATE);

    this.onMessage(C2S.input, (client, raw: Partial<MoveInput>) => {
      const s = this.sessions.get(client.sessionId);
      if (!s) return;
      const now = Date.now();
      if (now - s.msgWindowStart >= 1000) {
        s.msgWindowStart = now;
        s.msgCount = 0;
      }
      if (++s.msgCount > MAX_MSGS_PER_SEC) return;
      if (s.queue.length >= MAX_QUEUE) s.queue.shift();
      s.queue.push(sanitizeInput(raw));
    });
  }

  onAuth(_client: Client, options: JoinOptions) {
    if (options?.protocol !== undefined && options.protocol !== PROTOCOL_VERSION) {
      throw new Error('protocol_mismatch');
    }
    return true;
  }

  onJoin(client: Client, options: JoinOptions) {
    const breed = getBreed(STARTER_BREED_ID);
    const dog = new DogState();
    dog.id = client.sessionId;
    dog.kind = 'player';
    dog.name = sanitizeName(options?.name);
    dog.breedId = breed.id;
    dog.maxHp = maxHp(breed.stats.hp);
    dog.hp = dog.maxHp;

    const jitter = () => (Math.random() - 0.5) * 6;
    const move = initialMoveState(HUB_SPAWN.x + jitter(), HUB_SPAWN.z + jitter(), breed.stats);
    this.writeDog(dog, move, 0);
    this.state.dogs.set(client.sessionId, dog);
    this.sessions.set(client.sessionId, {
      move,
      queue: [],
      budget: 0,
      lastSeq: 0,
      msgCount: 0,
      msgWindowStart: Date.now(),
    });
    console.log(`[${this.regionId}] ${dog.name} joined (${this.clients.length}/${this.maxClients})`);
  }

  onLeave(client: Client) {
    this.sessions.delete(client.sessionId);
    this.state.dogs.delete(client.sessionId);
  }

  private writeDog(dog: DogState, m: MoveState, lastSeq: number) {
    dog.x = m.x;
    dog.y = m.y;
    dog.z = m.z;
    dog.vy = m.vy;
    dog.yaw = m.yaw;
    dog.stamina = m.stamina;
    dog.lastSeq = lastSeq;
  }

  private tick(dt: number) {
    this.state.serverTime = Date.now();
    for (const [id, s] of this.sessions) {
      const dog = this.state.dogs.get(id);
      if (!dog) continue;
      const breed = getBreed(dog.breedId);
      const params = {
        stats: breed.stats,
        modelScale: SIZE_CLASSES[breed.sizeClass].modelScale,
        bounds: HUB_BOUNDS,
        obstacles: HUB_OBSTACLES,
      };
      s.budget = Math.min(MAX_BUDGET, s.budget + dt);
      const moving = s.queue.length > 0;
      for (const input of s.queue) {
        s.lastSeq = input.seq;
        const d = Math.min(input.dt, MAX_INPUT_DT);
        if (s.budget < d) continue; // over budget: drop (speed-hack guard)
        s.budget -= d;
        s.move = stepMovement(s.move, { ...input, dt: d }, params);
      }
      s.queue.length = 0;
      if (moving) {
        const speedSq = (s.move.x - dog.x) ** 2 + (s.move.z - dog.z) ** 2;
        dog.anim = speedSq > 1e-4 ? 'run' : 'idle';
      }
      this.writeDog(dog, s.move, s.lastSeq);
    }
  }
}

export { AOI_RADIUS_M };
