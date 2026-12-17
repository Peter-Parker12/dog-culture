import { MapSchema, Schema, defineTypes } from '@colyseus/schema';

/**
 * Colyseus state (DESIGN.md 8.3). Server-only import: `@dog/shared/schema`.
 *
 * Fields use `declare` + constructor assignment so they work regardless of the
 * compiler's class-field semantics (class fields would shadow Schema's accessors).
 */
export class DogState extends Schema {
  declare id: string;
  declare kind: string;
  declare name: string;
  declare breedId: string;
  declare x: number;
  declare y: number;
  declare z: number;
  declare vy: number;
  declare yaw: number;
  declare hp: number;
  declare maxHp: number;
  declare stamina: number;
  declare anim: string;
  declare status: string;
  /** Last input sequence the server has processed (for client reconciliation). */
  declare lastSeq: number;
  declare xp: number;
  declare dominanceWins: number;
  /** NPC only: friendly | neutral | territorial | aggressive */
  declare temperament: string;
  declare champion: boolean;

  constructor() {
    super();
    this.id = '';
    this.kind = 'player';
    this.name = '';
    this.breedId = 'mutt';
    this.x = 0;
    this.y = 0;
    this.z = 0;
    this.vy = 0;
    this.yaw = 0;
    this.hp = 100;
    this.maxHp = 100;
    this.stamina = 100;
    this.anim = 'idle';
    this.status = 'alive';
    this.lastSeq = 0;
    this.xp = 0;
    this.dominanceWins = 0;
    this.temperament = '';
    this.champion = false;
  }
}
defineTypes(DogState, {
  id: 'string',
  kind: 'string',
  name: 'string',
  breedId: 'string',
  x: 'float32',
  y: 'float32',
  z: 'float32',
  vy: 'float32',
  yaw: 'float32',
  hp: 'float32',
  maxHp: 'float32',
  stamina: 'float32',
  anim: 'string',
  status: 'string',
  lastSeq: 'uint32',
  xp: 'uint32',
  dominanceWins: 'uint16',
  temperament: 'string',
  champion: 'boolean',
});

export class RegionState extends Schema {
  declare dogs: MapSchema<DogState>;
  declare serverTime: number;

  constructor() {
    super();
    this.dogs = new MapSchema<DogState>();
    this.serverTime = 0;
  }
}
defineTypes(RegionState, {
  dogs: { map: DogState },
  serverTime: 'float64',
});
