export const PROTOCOL_VERSION = 1;
export const DATA_VERSION = 1;

/** Server simulation and snapshot rate (Hz). */
export const TICK_RATE = 20;
/** Client fixed input step (Hz). Must stay <= 30 (rate limit in DESIGN.md 8.2). */
export const INPUT_RATE = 30;
export const INPUT_DT = 1 / INPUT_RATE;
/** Server rejects any single input with dt above this. */
export const MAX_INPUT_DT = 0.05;

export const GRAVITY = 18;
export const JUMP_VELOCITY = 6.5; // apex ~1.17 m: clears fences (0.75-1.1 m), not cars or walls
export const SPRINT_MULTIPLIER = 1.35;
export const STAMINA_DRAIN_PER_SEC = 15;
export const STAMINA_REGEN_PER_SEC = 10;
export const BASE_PLAYER_RADIUS = 0.35;

export const AOI_RADIUS_M = 150;
export const MAX_CLIENTS_PER_REGION = 60;

export const DOMINANCE_REPEAT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const DOMINANCE_PAIR_LIMIT = 3;
export const COMBAT_XP_DAILY_SHARE_CAP = 0.3;
export const DEATH_XP_LOSS_FRACTION = 0.02;

// ---- Combat (DESIGN.md 5.4) ----
export const BITE_RANGE_M = 1.6;
export const BITE_WINDUP_S = 0.2;
export const BITE_COOLDOWN_S = 0.8;
/** cos(60 degrees): target must be inside a 120 degree cone in front of the biter. */
export const BITE_CONE_COS = 0.5;
export const DOWNED_SECONDS = 5;
export const RESPAWN_INVULN_S = 3;
export const SPAWN_SHIELD_S = 60;
export const SHIELD_MAX_TIER = 2;
export const DAMAGE_CREDIT_WINDOW_MS = 30_000;
export const REGEN_DELAY_MS = 8_000;
export const REGEN_PER_SEC = 1.5;
export const SAFE_ZONE_REGEN_PER_SEC = 15;

// ---- NPC dogs (DESIGN.md 8.7). Respawn times are shortened for development. ----
export const NPC_RESPAWN_SEC = 45; // design: 120-300
export const CHAMPION_RESPAWN_SEC = 300; // design: 1800
export const CHAMPION_STAT_BONUS = 1.25;
export const NPC_SIGHT_M = 18;
export const NPC_LEASH_M = 60;

// ---- Population caps (per area / region) ----
/** Maximum human NPCs in one area. */
/** People are spawned around each player and removed when everyone is far away. */
export const HUMANS_NEAR_PLAYER = 200;
export const HUMAN_SPAWN_MAX_M = 150;
export const HUMAN_DESPAWN_M = 210;
export const MAX_DYNAMIC_HUMANS = 800;
/** Maximum moving vehicles in one area. */
export const MAX_VEHICLES_PER_AREA = 30;

// ---- Food (trash cans) and traffic ----
/** One food piece restores this fraction of max HP and of the stamina pool. */
export const FOOD_HEAL_FRAC = 0.12;
export const FOOD_STAMINA_FRAC = 0.3;
/** Food is eaten automatically when a dog that needs it gets this close. */
export const FOOD_REACH_M = 1.2;
export const FOOD_RESPAWN_S = 300;
/** A car hit costs this fraction of max HP. */
export const VEHICLE_DAMAGE_FRAC = 0.1;
