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
export const JUMP_VELOCITY = 5.5;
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
