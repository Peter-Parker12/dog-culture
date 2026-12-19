# Dog Culture: Design and Build Spec

A 3D multiplayer browser game. Every player starts as the same dog, completes missions or wins fights to evolve through 20 breeds, and explores a compact, zoned city shared with other players and roaming NPC dogs.

This document is the single source of truth for building the **map**, the **characters** and the **backend**. The machine-readable data lives in [data/breeds.json](data/breeds.json). When this document and the data disagree, fix the data and tell the owner.

---

## 0. How to use this document (for AI agents)

1. Read sections 1–2 (vision, stack, repo layout) in full. They apply to every task.
2. Work from section 11 (work packages). Each package has an ID, inputs, outputs and acceptance criteria. Packages in different tracks (MAP, CHR, BE, CL) can run in parallel because they only meet at the **contracts** in section 3.
3. Never invent a number that already exists here or in `data/breeds.json`. If a number is missing, pick a sensible default, put it in `packages/shared/src/constants.ts`, and note it in your PR.
4. Server is authoritative for everything that affects fairness: movement validation, hits, damage, XP, missions, dominance wins. The client never decides an outcome.
5. All gameplay numbers (cooldowns, damage, XP) are data or constants, never inline magic numbers.

---

## 1. Vision and pillars

- **Start equal, grow different.** Everyone is a Mutt. Breeds are earned, not bought.
- **Two ways up.** Peaceful (missions → XP) or aggressive (win fights → Dominance). Either one promotes you.
- **A world with places.** About 2.5 × 2.5 km, divided into 20 breed-themed territories plus a hub. Walled by terrain so it never feels like an empty open world.
- **Alive.** NPC dogs of every breed roam, play, guard and fight.
- **Free movement.** No territory restrictions or XP modifiers by location or breed. A territory is only a themed place. Breed abilities (small gaps, swimming, high ledges) are the only reason a place can favor a dog.

Platform: desktop browsers first (WebGL2). Mobile browsers are a stretch goal. View: **3D third-person**.

---

## 2. Tech stack and repo layout

| Layer | Choice |
|---|---|
| Language | TypeScript everywhere |
| Client | Vite, Three.js via React Three Fiber (`@react-three/fiber`, `drei`), Rapier (`@dimforge/rapier3d-compat`), Zustand, Howler |
| Server | Node 20+, **Colyseus** (rooms and state sync), **Fastify** (REST), Rapier (server-side collision) |
| NPC navigation | `recast-navigation-js` |
| DB | PostgreSQL (accounts, progress), Redis (presence, leaderboards, rate limits) |
| Auth | Email + Google + guest, JWT |
| Tooling | pnpm workspaces, Vitest, ESLint, Prettier, GitHub Actions |
| Art | Blender → glTF 2.0 (Draco geometry, KTX2 textures) |
| Hosting | Static client on CDN (Cloudflare Pages); server on Fly.io or Railway; managed Postgres and Redis |

```
dog-culture/
  DESIGN.md
  package.json            # pnpm workspace root
  pnpm-workspace.yaml
  data/
    breeds.json           # breeds, tiers, stats, abilities, territory placement
    missions.json         # generated from section 7 (work package BE-7)
    world.json            # world manifest, see section 4.3 (work package MAP-1)
    npc_spawns/<territoryId>.json
  packages/shared/        # types, constants, schemas, data loaders, math. NO runtime deps on client or server.
  apps/server/            # Colyseus rooms, Fastify API, NPC AI, mission engine
  apps/client/            # Vite app, renderer, UI, input, networking
  assets/
    src/                  # .blend sources
    export/               # .glb and .ktx2 outputs, referenced by world.json
  tools/                  # validators, glTF extras exporter, bot clients for load tests
```

---

## 3. Contracts (the seams between tracks)

These are defined once in `packages/shared` and imported by everyone.

1. **`data/breeds.json`**: breed and tier data (exists).
2. **World manifest `data/world.json`** and glTF node-naming rules: section 4.
3. **Protocol types** (messages and state schema): section 8.3. These are TypeScript types plus Colyseus `Schema` classes in `packages/shared/src/protocol.ts`.
4. **Animation names** for the dog rig: section 5.2.
5. **Mission schema** in `packages/shared/src/mission.ts`: section 7.

Changing a contract needs a note in the PR description and a version bump of `PROTOCOL_VERSION` (for protocol) or `DATA_VERSION` (for data).

---

## 4. World and map

### 4.1 Layout

Coordinates: meters, **x = east, z = south, y = up**, origin = center of the Hub.

The world is a 3 × 3 grid of 800 m cells (2.4 km square). Six cells are playable regions. The three remaining corner cells are **impassable terrain** (cliffs, sea, dense forest) that hide the world's edge.

```
        x:  -800        0        +800
z: -800 [ cliffs ] [ R5 Wild ] [ cliffs ]
z:    0 [ R4 Down ] [  HUB   ] [ R2 Park ]
z: +800 [ cliffs ] [ R1 Sub  ] [ R3 River]
```

| Region id | Cell center (x, z) | Territories (breed) |
|---|---|---|
| `hub` | (0, 0) | Mutt (Doghouse Alley, safe zone, shop, mission board) |
| `r1_suburbs` | (0, 800) | Pug, Corgi, Dachshund, Beagle |
| `r2_park_plaza` | (800, 0) | Shiba Inu, Poodle, Cocker Spaniel, Bulldog |
| `r3_riverside` | (800, 800) | Border Collie, Labrador, Golden Retriever, Husky |
| `r4_downtown` | (-800, 0) | Boxer, Doberman, German Shepherd, Rottweiler |
| `r5_wild_estates` | (0, -800) | Akita, Great Dane, Alpha Wolfdog |

Exact territory centers and sizes are in `data/breeds.json` under each breed's `territory`. Territories are about 300 × 300 m. The remaining space in each region cell is **connecting streets and alleys**, which are shared and unthemed.

Region connections: each region touches the hub by a **gateway corridor** (a gate or tunnel about 20 m wide). R3 also connects to R1 and R2, and R4 and R5 connect to the hub only. Hub and region fast travel uses **manhole fast-travel nodes** (`TP_` nodes) that link territories within the player's discovered set.

### 4.2 Design rules for the map

- **Not open.** Every territory is bounded by buildings, fences, water or terrain with a small number of gaps. Sightlines are broken up. There must be no point where a player can see across more than about 150 m.
- **Vertical layering.** Each territory has at least 2 elevation layers (ground plus rooftops, ledges, tunnels or water).
- **Breed-route shortcuts.** Include a few small-gap routes (Corgi/Dachshund size), water routes (Labrador), high ledges (Great Dane) and snow (Husky). These are optional shortcuts, never required for a mission.
- **Mission density.** At least 6 mission start points per territory and the 20 minimum interactables listed in 4.4.
- **Scale.** Authored in real meters. A dog's shoulder height is 0.3–0.85 m, so doors, curbs and fences are scaled so a medium dog can jump a 0.8 m fence and a small dog needs a gap or ramp.

### 4.3 World manifest (`data/world.json`)

```json
{
  "version": 1,
  "worldSizeM": [2400, 2400],
  "regions": [
    {
      "id": "r1_suburbs",
      "centerXZ": [0, 800],
      "sizeM": [800, 800],
      "territories": ["r1_pug", "r1_corgi", "r1_dachshund", "r1_beagle"],
      "streetsScene": "assets/export/regions/r1_streets.glb",
      "gateways": [{ "to": "hub", "positionXZ": [0, 400], "widthM": 20 }]
    }
  ],
  "territories": [
    {
      "id": "r1_pug",
      "breedId": "pug",
      "regionId": "r1_suburbs",
      "boundsXZ": { "min": [-350, 450], "max": [-50, 750] },
      "scene": "assets/export/territories/r1_pug.glb",
      "navmesh": "assets/export/territories/r1_pug.navmesh.bin",
      "ambient": "audio/r1_pug.ogg",
      "npcSpawns": "data/npc_spawns/r1_pug.json"
    }
  ]
}
```

A validator in `tools/validate-world.ts` must check: every breed's territory id exists, bounds do not overlap, every referenced file exists, and every territory is reachable from the hub on the navmesh.

### 4.4 glTF node-naming convention (read by the server and client at load time)

Level artists place **empty nodes** with these prefixes. The exporter script reads node name plus `extras` and writes the gameplay data. Nothing gameplay-related is hard-coded in code.

| Prefix | Meaning | Required `extras` |
|---|---|---|
| `COL_` | Static collision mesh (invisible) | none |
| `NAV_` | Navmesh source geometry | none |
| `SP_` | Player spawn point (hub only, plus respawn points) | `safe: bool` |
| `SAFE_` | Safe-zone volume (no combat) | `shape: box/sphere`, size |
| `POLE_` | Peeable pole or hydrant | `id` |
| `DIG_` | Diggable spot | `id`, `item?` |
| `BIN_` | Searchable trash bin | `id` |
| `MS_` | Mission start | `missionId` |
| `MO_` | Mission objective position | `missionId`, `objectiveId` |
| `NPC_` | Human NPC spawn or patrol waypoint | `npcId`, `route?` |
| `DOG_` | NPC dog spawn zone | `radius`, `weights?` |
| `TP_` | Manhole fast-travel node | `id` |
| `GW_` | Region gateway | `to` |
| `SHORT_S` / `SHORT_W` / `SHORT_H` / `SHORT_C` | Small-gap, water, high-ledge, climbable shortcut | none |

### 4.5 Asset budgets (per territory)

- Visible triangles: ≤ 150k. Draw calls: ≤ 150 (use instancing and merged static meshes).
- Textures: atlases ≤ 2048², KTX2/BasisU compressed.
- Exported `.glb`: ≤ 15 MB compressed, with all textures. Navmesh binary ≤ 2 MB.
- Lighting: baked lightmaps for static geometry, one dynamic sun with shadow cascades, day/night by swapping sky and light colors.
- Style: **stylized low-poly / toon**. Palette per territory (name the palette in `world.json`).
- Streaming: client loads the player's current territory and its neighbors, and unloads others beyond 400 m.

### 4.6 Territory themes (art brief)

Use the `theme` field in `data/breeds.json` as the brief. Each territory needs: a unique silhouette landmark visible above rooftops, an ambient sound bed, 2–3 unique prop sets, a palette, and at least one breed-route shortcut matching the breed.

---

## 5. Characters

### 5.1 Rig and model

- **One shared quadruped skeleton** (about 48 bones, same bone names for all breeds) so every animation works on every breed.
- **One base dog mesh** with per-breed **morph targets** (snout length, ear shape, body width, leg length, tail) and per-breed textures. Breeds that don't fit the base (Pug, Dachshund, Great Dane) may get their own meshes on the same skeleton.
- Triangle budget: LOD0 ≤ 8k, LOD1 ≤ 3k (beyond 25 m), LOD2 ≤ 1k (beyond 60 m).
- Scale by size class from `data/breeds.json` → `sizeClasses.modelScale`.
- Shading: toon with a rim light and an outline pass for interactables and enemies.
- Cosmetic slots (no stat effect): collar, harness, bandana, hat, coat color, coat pattern.

### 5.2 Animation set (exact clip names)

`idle`, `idle_sit`, `idle_look`, `walk`, `trot`, `run`, `sprint`, `jump_start`, `jump_loop`, `land`, `crouch_idle`, `crouch_walk`, `swim`, `bite`, `lunge`, `bark`, `growl_guard`, `dodge`, `hit_react`, `downed`, `get_up`, `sniff`, `sniff_walk`, `dig`, `pee`, `wag`, `play_bow`, `beg`, `roll`, `carry_walk`, `howl`, `shake_off`, `ability_cast` (generic, tinted per ability).

Each clip must loop correctly or be flagged one-shot in `assets/export/dog_anims.json`.

### 5.3 Stats → gameplay formulas

Stats are 1–10 per breed in `data/breeds.json`. All formulas live in `packages/shared/src/stats.ts` so server and client agree.

| Derived value | Formula |
|---|---|
| Run speed (m/s) | `5 + 0.5 * spd` |
| Sprint speed (m/s) | `run * 1.35` |
| Stamina pool | `60 + 12 * sta` (sprint drains 15/s, regen 10/s after 1 s idle) |
| Max HP | `50 + 25 * hp` |
| Bite damage | `6 + 3 * bite` |
| Nose radius (m) | `10 + 8 * nose` |
| Detection multiplier | `1.4 - 0.08 * stl` (applied to NPC and enemy sight radius) |

### 5.4 Combat rules

| Action | Rules |
|---|---|
| **Bite** | Range 1.2 m × model scale, 0.2 s wind-up, 0.8 s cooldown, hit validated by server |
| **Lunge** | 4 m gap-closer, 4 s cooldown, damage 0.8 × bite |
| **Bark** | 6 m cone, 0.5 s flinch, 10 s cooldown, no damage |
| **Dodge** | 0.3 s invulnerability, 25 stamina, 2 s cooldown |
| **Guard** | Hold: −40% damage, speed ×0.5 |
| **Ability** | Per breed in `data/breeds.json`, own cooldown |
| **Defeat** | HP 0 → `downed` state for 5 s. Respawn at the nearest safe spawn with 3 s invulnerability. Loser drops carried items and loses 2% of the XP of the current tier (never a tier). |
| **Submission** | An NPC or player below 15% HP that stops attacking and flees beyond 20 m counts as defeated. |

Combat is allowed everywhere except `SAFE_` volumes. A new player (tier 1–2) gets a **60 s spawn shield** that ends on their first attack.

---

## 6. Progression

### 6.1 Two paths to each next breed

Each tier has two progress bars. The first to fill promotes the player.

| Path | Requirement |
|---|---|
| **XP** | `xp >= breed.xpRequired` for the next tier (from `data/breeds.json`) |
| **Dominance** | `dominanceWins >= breed.dominanceWinsRequired` for the next tier: **2 wins into tiers 2–9, 3 wins into tiers 10–20** |

On a Dominance promotion, set `xp = max(xp, nextBreed.xpRequired)`. On promotion, reset `dominanceWins` to 0.

### 6.2 What counts as a Dominance win

A win counts when all of these hold:

- The opponent is in the player's **size class or larger** (`small < medium < large < giant`).
- The player defeated the opponent (HP 0, or submission per 5.4). The player must have dealt the most damage to them in that fight.
- The same opponent (player id or NPC individual id) has not counted for this player in the last 24 hours.
- The opponent is not in the player's party, and is not on the same account or device fingerprint.
- Not repeated win-trading: a pair of accounts that defeat each other more than 3 times in 24 h stop counting for each other.

Wins from a **Champion NPC** count double. A formal **Rank Duel** (bark challenge, accepted by the other player, 1v1 in a duel ring) also counts.

### 6.3 XP sources

- **Missions**: see section 7.
- **Combat**: 5% of the defeated dog's tier XP (min 5), capped so that combat XP is at most 30% of total XP earned per day.
- **Social and play**: sniff-greet and play with friendly NPC dogs give 2–5 XP, with a cap of 50 XP per hour.
- No XP changes with location or breed (except explicit ability effects like Puppy Eyes and Trick Master).

### 6.4 Persistence

Save on every XP change (debounced 2 s), on promotion, and on disconnect. Mission progress resets if the player leaves the room mid-mission. Dominance wins persist across sessions.

---

## 7. Missions

Missions are data in `data/missions.json`, loaded by the server mission engine. Anyone can take any mission. `suggestedTerritory` is a placement hint for map artists, not a restriction.

### 7.1 Schema

```ts
interface MissionDef {
  id: string;
  name: string;
  description: string;
  difficulty: 'easy' | 'medium' | 'hard';
  mode: 'solo' | 'coop' | 'competitive';
  maxPlayers: number;               // 1 for solo
  xp: number;
  bones: number;                    // soft currency
  timeLimitSec?: number;
  suggestedTerritory?: string;
  objectives: Objective[];         // completed in order unless parallel: true
  failOn?: FailCondition[];
}
type Objective =
  | { id: string; type: 'pee_on'; count: number; targetPrefix: 'POLE_' }
  | { id: string; type: 'sniff_follow'; trailId: string }
  | { id: string; type: 'dig'; spotId: string }
  | { id: string; type: 'interact_npc'; npcId: string; count?: number }
  | { id: string; type: 'bark_at'; npcId: string; count: number }
  | { id: string; type: 'fetch_item'; itemId: string; deliverTo: string }
  | { id: string; type: 'deliver'; itemId: string; to: string }
  | { id: string; type: 'tail_target'; npcId: string; maxDistM: number; minDistM: number }
  | { id: string; type: 'escort'; npcId: string; to: string }
  | { id: string; type: 'race'; checkpoints: string[] }
  | { id: string; type: 'defeat_npc'; npcId: string }
  | { id: string; type: 'hold_zone'; zoneIds: string[]; holdSec: number }
  | { id: string; type: 'collect'; itemPrefix: string; count: number }
  | { id: string; type: 'trick_sequence'; tricks: string[] }
  | { id: string; type: 'stay_undetected'; durationSec: number };
```

Rules: **solo and co-op missions are instanced** per player or party (private NPCs and items); **competitive missions are shared** within the room.

### 7.2 Launch mission list (30)

| # | id | Name | Diff | Mode | XP | Objective summary | Suggested territory |
|---|---|---|---|---|---|---|---|
| 1 | `mark_territory` | Mark Your Territory | easy | solo | 20 | Pee on 5 poles | any |
| 2 | `buried_bone` | Sniff Out the Bone | easy | solo | 30 | Follow scent trail, dig up bone | `r1_beagle` |
| 3 | `greet_neighbors` | Greet the Neighbors | easy | solo | 25 | Wag at 3 NPCs | `r1_pug` |
| 4 | `beg_treats` | Beg for Treats | easy | solo | 20 | Sit by a food vendor until fed | `r1_pug` |
| 5 | `fetch_stick` | Fetch the Stick | easy | solo | 30 | Fetch thrown stick, return to owner | `r3_golden` |
| 6 | `roll_in_grass` | Roll in the Grass | easy | solo | 10 | Roll in the muddy patch | `r2_cocker` |
| 7 | `chase_pigeons` | Chase the Pigeons | easy | solo | 25 | Scatter 10 pigeons | `r2_shiba` |
| 8 | `fountain_tour` | Drink from the Fountain | easy | solo | 20 | Reach 3 fountains | `r2_poodle` |
| 9 | `tourist_photo` | Pose for a Photo | easy | solo | 15 | Sit still 5 s near a tourist | `r2_poodle` |
| 10 | `steal_sock` | Steal a Sock | easy | solo | 40 | Grab a sock unseen | `r1_corgi` |
| 11 | `talk_to_people` | Talk to the People | medium | solo | 60 | Bark at 5 NPCs, finish their requests | `r1_pug` |
| 12 | `deliver_message` | Deliver the Message | medium | solo | 80 | Carry a note to another district in 3 min | any |
| 13 | `follow_thief` | Follow the Thief | medium | solo | 100 | Tail a suspicious NPC unnoticed | `r4_doberman` |
| 14 | `sausage_raid` | Sausage Raid | medium | solo | 90 | Steal sausages while owner is distracted | `r2_bulldog` |
| 15 | `rescue_kitten` | Rescue the Kitten | medium | solo | 110 | Find a route to a roof, free kitten | `r1_corgi` |
| 16 | `lost_tourist` | Lost Tourist | medium | solo | 70 | Guide a tourist to a landmark | `r2_shiba` |
| 17 | `mailman_showdown` | Mailman Showdown | medium | solo | 60 | Bark at the mailman 3 times unseen | `r1_corgi` |
| 18 | `dig_treasure` | Dig for Treasure | medium | solo | 100 | Find 3 diggable spots from clues | `r1_dachshund` |
| 19 | `park_race` | Park Race | medium | competitive | 100 | Race through checkpoints | `r2_cocker` |
| 20 | `trash_raid` | Trash Can Raid | medium | solo | 80 | Search 5 bins quietly | `r4_rottweiler` |
| 21 | `doggy_therapy` | Doggy Therapy | medium | solo | 70 | Comfort 3 sad NPCs | `r3_golden` |
| 22 | `jailbreak` | Jailbreak | hard | coop (2–4) | 250 | Find key, free 4 dogs from the pound | `r4_german_shepherd` |
| 23 | `sewer_run` | Sewer Run | hard | solo | 200 | Collect 5 lost items underground | `r1_dachshund` |
| 24 | `guard_house` | Guard the House | hard | coop (1–4) | 220 | Stop NPC burglars for 2 min | `r5_great_dane` |
| 25 | `pack_leader_trial` | Pack Leader Trial | hard | solo | 300 | Defeat a Champion NPC (counts as 2 wins) | any |
| 26 | `butcher_heist` | Heist at the Butcher | hard | coop (4) | 400 | Roles: distract, dig, carry, lookout | `r2_bulldog` |
| 27 | `dog_show` | Dog Show Champion | hard | solo | 180 | Perform trick sequence in order | `r2_poodle` |
| 28 | `storm_docks` | Storm the Docks | hard | solo | 250 | Retrieve a package from a patrolled area | `r4_rottweiler` |
| 29 | `search_rescue` | Search and Rescue | hard | solo | 300 | Find a missing person by scent | `r3_labrador` |
| 30 | `turf_war` | Turf War | hard | competitive | 350 | Hold 3 poles for 3 min (no lasting territory effect) | `r5_akita` |

Also: **daily** missions (3 per day, small XP plus bones) and **weekly** events. Use the same schema with `repeat: 'daily' | 'weekly'`.

---

## 8. Backend

### 8.1 Architecture

```
Browser client ──HTTPS──> Fastify (REST: auth, profile, leaderboards)
      │
      └──WebSocket──> Colyseus (RegionRoom per region instance)
                         │
                         ├── Postgres (accounts, progress, dominance log)
                         └── Redis (presence, rate limits, leaderboards)
```

- One Node process runs both Fastify and Colyseus in development. They can be split in production.
- **Room model:** one `RegionRoom` per region instance (`hub`, `r1_suburbs` and so on), `maxClients = 60`. If full, spawn another instance. Players pick or are matched to the least-full instance, or join a friend by party invite.
- **Region transitions:** at a gateway the client asks the server to transfer. The server saves state, issues a short-lived transfer token, and the client joins the target room with it.
- **Interest management:** each client receives only entities within **150 m** (players, NPC dogs, items) via Colyseus state filters.

### 8.2 Simulation

- Fixed tick **20 Hz** for movement, combat and NPC AI. State snapshots to clients at 20 Hz (delta-encoded).
- **Movement:** client sends inputs with a sequence number. Server simulates with the same shared movement code (`packages/shared/src/movement.ts`), validates speed and collision (Rapier kinematic character controller), and returns the authoritative position. Client does prediction and reconciliation, and interpolates remote entities (100 ms buffer).
- **Combat:** hits are validated on the server using a **lag-compensation window of up to 200 ms** (rewind positions). The client plays hit effects optimistically but waits for the server for damage and defeat.
- **Rate limits:** inputs capped at 30/s, actions capped by cooldown on the server.

### 8.3 Protocol

Put all of this in `packages/shared/src/protocol.ts`.

**State schema** (Colyseus `Schema`):

```ts
class DogState extends Schema {
  id: string;           // player session id or npc id
  kind: 'player' | 'npc';
  name: string;
  breedId: string;
  x: number; y: number; z: number;
  yaw: number;
  vx: number; vz: number;
  anim: string;         // clip name from section 5.2
  hp: number; maxHp: number;
  stamina: number;
  status: 'alive' | 'downed' | 'invulnerable' | 'stealth';
  temperament?: string; // npc only
  aiState?: string;     // npc only
  partyId?: string;
}
class ItemState extends Schema { id; itemId; x; y; z; }
class RegionState extends Schema {
  dogs: MapSchema<DogState>;
  items: MapSchema<ItemState>;
  serverTime: number;
}
```

**Client → server messages**

| Message | Payload |
|---|---|
| `input` | `{ seq, dt, moveX, moveZ, yaw, sprint, jump, crouch }` |
| `action` | `{ type: 'bite'\|'lunge'\|'bark'\|'dodge'\|'guard'\|'sniff'\|'pee'\|'dig'\|'interact'\|'ability'\|'emote', targetId?, pos?, emoteId? }` |
| `duel_challenge` | `{ targetId }` |
| `duel_response` | `{ challengerId, accept }` |
| `mission_accept` / `mission_abandon` | `{ missionId }` |
| `party_invite` / `party_respond` / `party_leave` | party payloads |
| `transfer_request` | `{ gatewayId }` |

**Server → client events**

`hit {attackerId, targetId, damage}`, `downed {id}`, `respawn {id, pos}`, `xp {amount, reason}`, `dominance_win {opponentId, count, required}`, `level_up {breedId, via: 'xp'|'dominance'}`, `mission_update {missionId, objectiveId, progress}`, `mission_complete {missionId, xp, bones}`, `duel_request {challengerId}`, `notice {text}`.

### 8.4 Database (Postgres)

```sql
CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE,
  provider TEXT NOT NULL,                -- 'guest' | 'email' | 'google'
  display_name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  banned BOOLEAN NOT NULL DEFAULT false
);

CREATE TABLE players (
  account_id UUID PRIMARY KEY REFERENCES accounts(id),
  breed_id TEXT NOT NULL DEFAULT 'mutt',
  xp INTEGER NOT NULL DEFAULT 0,
  dominance_wins INTEGER NOT NULL DEFAULT 0,
  bones INTEGER NOT NULL DEFAULT 0,
  last_region TEXT NOT NULL DEFAULT 'hub',
  last_x REAL, last_y REAL, last_z REAL,
  cosmetics JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dominance_log (
  id BIGSERIAL PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES accounts(id),
  opponent_kind TEXT NOT NULL,           -- 'player' | 'npc'
  opponent_id TEXT NOT NULL,             -- account uuid or npc individual id
  opponent_breed TEXT NOT NULL,
  weight SMALLINT NOT NULL DEFAULT 1,    -- 2 for Champion NPCs
  counted BOOLEAN NOT NULL,              -- false if rejected by anti-abuse rules
  reason TEXT,
  at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON dominance_log (account_id, opponent_id, at DESC);

CREATE TABLE mission_progress (
  account_id UUID NOT NULL REFERENCES accounts(id),
  mission_id TEXT NOT NULL,
  completed_count INTEGER NOT NULL DEFAULT 0,
  last_completed_at TIMESTAMPTZ,
  PRIMARY KEY (account_id, mission_id)
);

CREATE TABLE inventory (
  account_id UUID NOT NULL REFERENCES accounts(id),
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (account_id, item_id)
);
```

Redis: `presence:{accountId}` (room id, TTL 30 s), `lb:xp:daily|weekly|alltime` (sorted sets), rate-limit counters.

### 8.5 REST API (Fastify)

| Method | Path | Purpose |
|---|---|---|
| POST | `/auth/guest` | Create guest account, return JWT |
| POST | `/auth/register`, `/auth/login` | Email auth |
| GET | `/auth/google/callback` | Google OAuth |
| GET | `/me` | Profile (breed, xp, dominance, bones, cosmetics) |
| PATCH | `/me/cosmetics` | Update cosmetics |
| GET | `/leaderboard/:board` | `xp-daily`, `xp-weekly`, `xp-alltime`, `wins-weekly` |
| GET | `/missions` | Static mission catalog |
| GET | `/health` | Liveness |

JWT in the `Authorization` header and passed to Colyseus at join. Validate every join.

### 8.6 Services (inside the server)

- **ProgressionService**: `addXp(player, amount, reason)`, `addDominanceWin(player, opponent)`, `checkPromotion(player)`. Applies section 6 rules and emits `level_up`. Unit-test heavily.
- **DominanceService**: enforces 6.2 rules, writes `dominance_log` (including rejected rows with a reason).
- **CombatSystem**: hit detection, damage, abilities, defeat and respawn, duel rings, spawn shield.
- **MissionEngine**: loads `missions.json`, tracks per-player or per-party instances, evaluates objectives from game events, grants rewards.
- **NpcDogSystem**: spawns, AI, respawn (see 8.7).
- **PartyService**: up to 4 players, party chat presets, shared mission instances.
- **Persistence**: debounced saves, transactional promotion.

### 8.7 NPC dogs

All 20 breeds roam every region (free movement), with the territory's home breed weighted about 40–50%.

| Type | Behavior |
|---|---|
| **Stray** | Wander, sniff, scavenge. Random temperament. |
| **Walker** | Leashed to a human NPC on a patrol route. Attacking it makes the owner shout and raises dog-catcher attention (mild). |
| **Pack** | 2–4 dogs patrolling a turf, defend each other. |
| **Guard** | Stationed at junkyards, warehouses and estates. |
| **Champion** | One named elite per territory, +25% stats, counts as 2 Dominance wins. Respawns after 30 min. |

Temperament: `friendly` (greet, play, hints), `neutral` (ignores unless provoked), `territorial` (growls, then attacks if you stay within 8 m for 3 s), `aggressive` (attacks on sight).

- AI: behavior tree per type, states `wander → investigate → greet/play | warn → chase → fight → flee → return`. Uses the shared combat code and the navmesh.
- Stats: breed stats ±10% per individual (seeded by individual id).
- Density: 20–40 NPC dogs per territory (config per `npc_spawns/<territoryId>.json`). Simulate only territories that have players within 400 m, freeze or despawn the rest.
- Respawn: 2–5 min after defeat as a **different individual** (new id), so the 24 h repeat rule in 6.2 behaves correctly.

Example spawn table:

```json
{
  "territory": "r3_labrador",
  "max": 30,
  "homeBreedWeight": 0.45,
  "temperament": { "friendly": 0.35, "neutral": 0.3, "territorial": 0.25, "aggressive": 0.1 },
  "types": { "stray": 0.5, "walker": 0.25, "pack": 0.15, "guard": 0.1 },
  "champion": { "breed": "labrador", "name": "Captain Splash", "winsGranted": 2, "respawnMin": 30 }
}
```

### 8.8 Security and safety

- Server authoritative (see section 0). Reject impossible movement, cooldown violations, out-of-range hits.
- Rate-limit REST and WebSocket messages. Validate every payload with a schema (zod).
- Chat is **preset phrases and emotes only** at launch. No free-text or voice chat.
- Guest accounts are rate-limited and cannot appear on leaderboards.
- If minors are expected, plan COPPA/GDPR-K compliance before public launch.
- Log anti-abuse rejections (6.2) for review.

---

## 9. Client

- **Camera (default, follow view):** first-person-style. The camera sits behind and above the dog and always looks the way the dog is heading, at a point ahead of it, so the dog sits low in the frame rather than centered. Steering is heading-based: **A/D** turn (D = right), **W** walks forward, **S** is a u-turn, mouse X also steers. **C** (or Settings) switches to the front view that shows the dog's face. Both modes pull in when a building, car or tree is in the way. **Esc** or the Settings button opens the settings panel (camera distance, FOV, mouse sensitivity, turn speed, invert Y, graphics quality, shadows, name tags, FPS counter, controls bar, dog name), saved in localStorage.
- **Sniff mode (hold key):** lowers camera to nose level, shows scent trails and highlighted objects within the nose radius.
- **Controls:** WASD move, Shift sprint, Space jump, C crouch, LMB bite, RMB guard, Q lunge, E interact, F bark, V sniff, Ctrl dodge, 1–4 ability and emotes, M map, Tab party/scoreboard. Gamepad supported.
- **HUD:** HP and stamina bars, breed and tier, XP bar and Dominance meter (`wins / required`), ability cooldown, mini-map, mission tracker, kill/defeat feed.
- **Rendering:** Three.js through R3F, toon materials, baked lightmaps, instanced props, LODs, outline pass for interactables. Target 60 FPS on a mid-range laptop.
- **Networking:** Colyseus JS client, prediction and reconciliation (8.2), remote interpolation.
- **Loading:** show a district loading screen; stream territory chunks while the player stays in the hub.

---

## 10. Quality bars

| Area | Target |
|---|---|
| Frame rate | 60 FPS desktop (mid-range laptop), 30 FPS stretch mobile |
| Initial load | ≤ 10 MB before the hub is playable; territories stream at ≤ 15 MB each |
| Server | 60 players plus 60 NPC dogs per region room at 20 Hz on 1 vCPU, p95 tick < 25 ms |
| Bandwidth | ≤ 10 KB/s per client average |
| Tests | Unit tests for shared stats, movement, progression and anti-abuse. Integration tests with headless bot clients (`tools/bots`). |

---

## 11. Work packages

Tracks: **MAP** (world), **CHR** (characters), **BE** (backend), **CL** (client). Dependencies are listed. Packages in different tracks can run in parallel once **SETUP** is done.

### SETUP

| ID | Task | Acceptance |
|---|---|---|
| SETUP-1 | Create pnpm workspace with `packages/shared`, `apps/server`, `apps/client`, `tools`. Add lint, format, Vitest, CI. | `pnpm install && pnpm test && pnpm lint` pass in CI |
| SETUP-2 | In `packages/shared`: types for `data/breeds.json`, loaders, `stats.ts` (formulas from 5.3), `constants.ts`, `protocol.ts` (8.3), `mission.ts` (7.1). | Types compile. `stats.ts` has tests that match the formulas for all 20 breeds |

### MAP track

| ID | Task | Depends | Acceptance |
|---|---|---|---|
| MAP-1 | Produce `data/world.json` and `tools/validate-world.ts` (4.3). | SETUP-2 | Validator passes. Every breed territory is present and reachable |
| MAP-2 | **Greybox the whole world** in Blender: terrain, regions, 20 territory blockouts at 300 × 300 m, gateways, cliffs on the corners. Use node naming (4.4). Export glTF per territory plus region streets. | MAP-1 | World walkable hub → every territory in a headless test. Budgets met (4.5) |
| MAP-3 | Exporter: read `extras` from glTF and write `data/gameplay/<territoryId>.json` (poles, dig spots, mission starts, spawns, NPC zones, teleports, safe zones). | MAP-2 | Re-running the exporter is idempotent. JSON passes schema validation |
| MAP-4 | Generate navmeshes per territory with `recast-navigation-js`, ship as `.navmesh.bin`. | MAP-2 | NPC pathfinds between any two `DOG_` zones in a territory |
| MAP-5 | **Hub (Doghouse Alley) art pass**: safe zone, mission board, shop, 6+ mission starts, 10+ poles. Stylized low-poly, baked light. | MAP-3 | Vertical slice playable at 60 FPS |
| MAP-6 | Art pass for territories in priority order: `r1_*` (4), `r2_*` (4), `r3_*` (4), `r4_*` (4), `r5_*` (3). Each includes the landmark, palette, ambient audio and a breed-route shortcut. | MAP-5 | Each territory meets 4.2 and 4.5 |

### CHR track

| ID | Task | Depends | Acceptance |
|---|---|---|---|
| CHR-1 | Base dog mesh and **shared skeleton** with LODs. | SETUP-2 | Skeleton bone names documented. LOD budgets met (5.1) |
| CHR-2 | Full animation set (5.2) retargeted on the skeleton. `assets/export/dog_anims.json` lists loop/one-shot. | CHR-1 | All clips play on the base mesh without foot sliding at run speed |
| CHR-3 | **Mutt** model, toon material and outline pass. | CHR-1 | Mutt visible in the hub with idle/walk/run |
| CHR-4 | Remaining 19 breeds via morph targets and textures (own mesh for Pug, Dachshund, Great Dane if needed). Scale from size classes. | CHR-2 | Breed lineup scene shows all 20, correct relative sizes |
| CHR-5 | Cosmetic slot system (collar, harness, bandana, hat, color, pattern). | CHR-3 | Equip/unequip at runtime without a reload |
| CHR-6 | Ability VFX set (one per ability in `data/breeds.json`). Instanced particles. | CHR-3 | Each ability has a cast, hit and end effect under 0.3 ms GPU |

### BE track

| ID | Task | Depends | Acceptance |
|---|---|---|---|
| BE-1 | Fastify + Colyseus skeleton, config, logging, health, Docker compose with Postgres and Redis. | SETUP-1 | `docker compose up` gives a healthy server |
| BE-2 | Postgres migrations (8.4) and data access layer. | BE-1 | Migrations apply cleanly and roll back |
| BE-3 | Auth: guest, email, Google, JWT and join validation. | BE-2 | A guest can authenticate and join a room. Invalid tokens are rejected |
| BE-4 | `RegionRoom`: join/leave, spawn in the hub, state sync, interest management, shared movement code, input validation. | BE-3, SETUP-2 | 2 bot clients see each other move. A speed-hack bot is corrected by the server |
| BE-5 | CombatSystem: bite, lunge, bark, dodge, guard, abilities (20), defeat/respawn, spawn shield, safe zones, lag compensation. | BE-4, MAP-3 | Unit tests for damage formulas. 2-bot duel ends with a winner and correct state |
| BE-6 | ProgressionService + DominanceService (section 6), including all anti-abuse rules and the dominance log. | BE-2, SETUP-2 | Tests: XP promotion, dominance promotion (2 and 3 wins), size-class rule, 24 h repeat rule, party and alt exclusion, Champion double weight |
| BE-7 | MissionEngine and generate `data/missions.json` from the 7.2 table. Implement all objective types in 7.1. | BE-4, MAP-3 | Tests complete 5 sample missions end to end with bots |
| BE-8 | NpcDogSystem: spawn tables, behavior trees, temperaments, Champions, respawn, simulation LOD. | BE-5, MAP-4 | 30 NPC dogs per territory run at 20 Hz. Bots can defeat NPCs and get Dominance wins |
| BE-9 | Duels (challenge/accept/ring), parties, region transfer tokens. | BE-5 | Duel win counts as Dominance. A bot moves hub → R1 without losing state |
| BE-10 | Leaderboards (Redis), daily/weekly missions, persistence hardening, rate limits. | BE-6 | Leaderboards update live. Load test: 60 bots plus 60 NPC dogs, p95 tick < 25 ms |

### CL track

| ID | Task | Depends | Acceptance |
|---|---|---|---|
| CL-1 | Vite + R3F app shell, asset loader (Draco, KTX2), game loop, input layer (keyboard, mouse, gamepad). | SETUP-1 | Empty scene at 60 FPS |
| CL-2 | Third-person camera and local dog controller using the shared movement code, with Rapier collision against `COL_` meshes. | CL-1, MAP-2, CHR-3 | Walk and jump around the greybox hub with no clipping |
| CL-3 | Networking: auth, join, prediction/reconciliation, interpolation, protocol handling. | CL-2, BE-4 | 2 browsers see each other smoothly at 100 ms latency |
| CL-4 | HUD, mini-map, mission tracker, XP bar and Dominance meter, level-up flow. | CL-3, BE-6 | Dominance win and promotion visibly update the HUD |
| CL-5 | Combat feel: hit reactions, animations, VFX, floating numbers, outline on enemies. | CL-3, BE-5, CHR-6 | A duel is readable and responsive |
| CL-6 | Sniff mode, pee/dig/interact interactions, NPC dialogue bubbles. | CL-3, BE-7 | Missions 1, 2 and 3 completable from the client |
| CL-7 | Territory streaming, loading screens, fast travel, region transfer. | CL-3, MAP-5 | Walk from the hub into R1 with no hitch over 50 ms |
| CL-8 | Menus: login, breed gallery, cosmetics, party UI, settings. | CL-4 | Full session flow from title to play |

### Milestones

| Milestone | Includes | Done when |
|---|---|---|
| **M0: Prototype** | SETUP, MAP-1/2 (hub and one greybox territory), CHR-1/3, CL-1/2 | One Mutt walks around a greybox hub |
| **M1: Multiplayer slice** | BE-1–4, CL-3 | Two browsers see each other |
| **M2: Core loop** | BE-5–7, CL-4–6, MAP-3/5, 5 missions | A player can fight, complete missions and promote to Pug by XP or Dominance |
| **M3: Alive world** | BE-8–9, MAP-4, CL-7, CHR-4 | NPC dogs roam, all 20 breeds exist, duels and parties work |
| **M4: Full world** | MAP-6, BE-10, CL-8, CHR-5/6, all 30 missions | Every territory playable, load test passes |

---

## 12. Assumptions and open questions

Assumptions (change if wrong): desktop browser first; guest play allowed; no real-money purchases at launch; cosmetic-only monetization later; chat is presets only.

Open questions for the owner:

1. Is a mobile browser a launch requirement or later?
2. Should dying cost XP (currently 2% of the current tier's XP, never below the tier)?
3. Should Dominance wins decay over time (currently no), or should losing a duel remove a win (currently no)?
4. Final art style: stylized low-poly (assumed) or something else?
5. Maximum concurrent players expected at launch (sizes the hosting)?

---

## 13. Build status

| Item | State |
|---|---|
| SETUP-1, SETUP-2 | Done. Workspace, shared types, stat formulas, movement, progression, dominance rules, combat helpers (33 unit tests) |
| BE-4 | Done for the hub: authoritative movement, collision, input budget (speed-hack guard), sequence acks |
| BE-5 (partial) | Bite combat: wind-up, cone and range check, cooldown, damage from breed stats, downed 5 s, respawn with 3 s invulnerability, spawn shield for tier 1-2 (ends on first attack), safe zone, HP regen. Not yet: lunge, bark, dodge, guard, the 20 breed abilities, lag compensation |
| BE-6 | Done in memory: combat XP, death XP loss, Dominance verdicts (size class, repeats, win-trading, champion double), promotion by XP or Dominance, level-up events. Not yet persisted (no database) |
| BE-7 (partial) | `data/missions.json` has all 30 missions. Engine runs `mark_territory` (pee on 5 poles, key E). Other missions are flagged `implemented: false` |
| BE-8 (partial) | NPC dogs in the hub: 14 strays plus the champion Captain Crumb. Temperaments (friendly flees, neutral and territorial fight back, aggressive hunts), wander, chase, leash, respawn as new individuals. Not yet: walkers, packs, guards, navmesh pathfinding |
| CL-1..CL-4, CL-5 (basic) | Client: prediction, camera, HUD, bite with lunge animation, damage numbers, hit flash, HP bars, mission tracker, toasts, level-up banner, defeat screen, safe-zone ring |
| MAP-2 (hub only), CHR-3 (placeholder) | Hub is now a generated city (below). Dog is still a box-built placeholder with a face. Real glTF art pending |
| Not started | BE-2/3 (database, auth), BE-9 (duels, parties, region transfer), BE-10, MAP-3+ (exporter, navmesh), CHR-2/4+, CL-6+ |

**Hub city (`packages/shared/src/hubLayout.ts`)**: one seeded generator shared by server (colliders) and client (rendering). 300 x 300 m, 3 roads each way (two streets, one avenue) forming 16 blocks with 4 m sidewalks: 4 corner towers, offices, apartments, a market with stalls, shops, a diner, row houses with picket fences, a warehouse district, a park with a bone statue, and a fenced dog park with agility hurdles and a tunnel. Cobbled plaza with a fountain at the spawn (the safe zone). About 120 buildings, 140 trees, 60 parked cars, 100 street lamps and 500 colliders. Rendering is procedural (canvas textures, merged instanced props, sky dome, clouds, soft shadows that follow the player, ACES tone mapping) with no external assets. Hydrants are the mission targets and have a pulsing yellow ring.

Deviations from sections above, to revisit:
- The client uses plain Three.js (no React Three Fiber). HUD is plain DOM.
- The server uses `@colyseus/core` + `@colyseus/ws-transport` (the `colyseus` umbrella's uWebSockets transport fails to install in restricted networks) and a plain Node `http` handler for `/health` and static files. Fastify arrives with the REST work (BE-3).
- Stamina regenerates immediately when not sprinting (spec: after 1 s idle).
- NPC respawn is 45 s and champion respawn 300 s (spec: 2-5 min and 30 min) so testing is practical. See `packages/shared/src/constants.ts`.
- Hub NPCs are drawn from tiers 1-10 only (home breed Mutt 45%) so new players are not met by giants. Spec: all breeds roam everywhere, to be restored with tier-appropriate pools.
- The safe zone is a 12 m circle at the hub spawn, not the whole hub.
- Schema classes use `declare` fields plus constructor assignment (required for Colyseus Schema under esbuild/tsx).

Test hooks (server env): `DOG_SHIELD_SECONDS=0` disables the new-player shield, `DOG_NPC_COUNT=0` removes NPC dogs.

Run it: `pnpm install`, `pnpm dev:server`, `pnpm dev:client`, open http://localhost:5173 in two tabs. Controls: W walk, A/D steer, S turn around, mouse steer/pitch (click to capture), Shift sprint, Space jump, left-click bite, E mark hydrant, C switch camera.
Checks: `pnpm test` and `pnpm typecheck`. With a server running as `DOG_SHIELD_SECONDS=0 DOG_NPC_COUNT=0 pnpm dev:server`, `pnpm smoke` (two-bot movement, safe zone, Dominance promotion, mission). With `DOG_SHIELD_SECONDS=0 pnpm dev:server`, `pnpm --filter @dog/tools npc` (NPC dogs).

### Build status update: humans, collisions and more missions
- **Human NPCs** (`apps/server/src/humans.ts`, `packages/shared/src/missionWorld.ts`): 13 pedestrians (neighbors, tourists, a food vendor, a mailman, a "suspicious stranger", a stick owner) walk sidewalk loops around the blocks. They are `kind: 'human'` in state (role in `temperament`), cannot be bitten, and stop and wave when a dog interacts with them.
- **Missions** (`missionSpecs.ts` + `missionEngine.ts`): 12 playable (mark_territory, greet_neighbors, beg_treats, tourist_photo, talk_to_people, mailman_showdown, fountain_tour, park_race, follow_thief, fetch_stick, deliver_message, roll_in_grass, pack_leader_trial). Press **M** for the mission board, **F** to interact (greet, beg, pose, roll, hand over an item), **Q** to bark. Targets show as map markers and world beacons.
- **Collision:** fences now block movement; the jump (apex ~1.17 m) clears the low ones (picket 0.75 m, dog-park 1.1 m) but not walls or cars. Movement is sub-stepped so fast dogs cannot tunnel through thin obstacles.
- **Smoothness:** remote dogs are interpolated ~100 ms behind the server, own-position corrections ease in instead of snapping, and graphics quality drops automatically when the frame rate stays under 35 FPS (setting: auto-lower quality).

### Build status update: 100+ missions, crowds and traffic
- **Mission catalog** (`packages/shared/src/missionCatalog.ts`): 118 generated missions on top of the 13 hand-written playable ones, all different in place, count, role, breed or time limit. Categories: Explore (16 districts), Races (10 timed 3-stop city dashes), Social (18), Tailing (6), Deliveries (20), Combat (19: by size, temperament, breed), Hydrants (8), Fitness (14: distance, sprint, jumps, bites), Nature (8). Press **M**; the board has category tabs, search and ✓ for missions completed this session (not persisted across sessions yet).
- **Crowds:** about 200 people around each player, spawned and removed dynamically (see "Crowd around the player" at the end).
- **Traffic:** 24 cars loop along the four outer roads (cap `MAX_VEHICLES_PER_AREA = 30`). A car hit costs 10% HP and knocks the dog out of the lane; the safe zone, jumping and 1.5 s per-car cooldown protect players. Plaza roads stay car-free.
- **Trash cans and food:** ~28 trash cans (sidewalks plus four by the plaza), each with 2-3 food scraps around it (burger, bone, pizza, fish; green dots on the minimap). Press **F** within 2.2 m of a scrap to eat it: +12% max HP and +30% of the stamina pool. It is refused when you are already full. Each scrap respawns after 90 s. Car hits now cost 10% max HP.

### Build status update: controls and the wider world
- **Controls:** keyboard only. Arrow keys (or WASD): Up walks, Left/Right turn, Down backs up. **J** bites, **K** interacts with people, **Q** barks, **E** marks hydrants, **M** missions, **C** camera, **Esc** settings. No mouse steering or pointer lock. Food is eaten automatically by walking over it when hurt or tired (respawns after 5 min).
- **World:** 900 x 900 m (`WORLD_BOUNDS`, `packages/shared/src/outskirts.ts`). Around the 300 m city: **Barkley Suburbs** to the south (12 blocks of houses, picket fences, cross streets), **Whistling Woods** to the east (about 1,500 collidable pines, a campsite with a fire and tents, Whistle Pond, trails), **farmland and countryside** north, west and south (5 farms with barns, silos and hay bales, 70+ crop fields, a windmill, Bone Lake). **Rivers:** Paw Creek (between city and forest), Whisker River (south of the suburbs), Meadow Brook (north-west, with a wadeable ford) and the lake/pond. Water blocks movement; cross only at the 14 bridges or the ford. City roads continue out as asphalt (suburbs) and dirt roads. Distant mountains ring the horizon; a banner announces each area.
- **Collision at scale:** `buildObstacleGrid` indexes ~3,000 colliders into 12 m cells (`WORLD_GRID`), used by both server and client prediction. NPC dogs now roam the whole world (60% start in or near the city).
- **Missions:** 13 new "Journey to ..." Explore missions (farms, campsite, bridges, windmill, lake).

## People outside the city

People are capped per player (about 200 within 150 m) and globally (`MAX_DYNAMIC_HUMANS`), not per area.
New roles `camper`, `trekker`, `farmer` have their own outfits and appear in greeting/bark missions (Campfire Buddies, Trail Friend, Farm Visit, etc.). Routes live in `missionWorld.ts` (`HUMAN_ROUTES`, `ROUTE_ZONE`).

## Sài Gòn makeover (city = Ho Chi Minh City, District 1)

- The 4x4 grid city now reads as Saigon: shop/diner/apartment/alley blocks use the `tube` style (nhà ống, narrow colourful strips with balconies, shutters and overhead cables) with Vietnamese shop signs (PHỞ 24, CÀ PHÊ SỮA, BÁNH MÌ ...).
- Landmarks (`HUB_LANDMARKS`, one collider each, built in `apps/client/src/world/landmarks.ts`): Bến Thành Market (clock tower), Notre-Dame Cathedral (twin spires), Bitexco Tower (helipad), Landmark 81, Independence Palace (lattice screen, flag) and the Saigon Central Post Office. Each has a "Visit …" Explore mission. The plaza with the fountain is the Nguyễn Huệ walking street, with Vietnamese flags.
- Motorbikes everywhere: parked rows along kerbs (`layout.bikes`) and 16 moving bikes (+8 cars) in traffic, with helmeted riders, sometimes two up. Same damage rule as cars.
- Paw Creek is now the Saigon River (bridge: Thủ Thiêm Bridge); the city zone banner is "Sài Gòn · District 1".

## Real Ho Chi Minh City map (OpenStreetMap) — superseded by the city model below

The grid worlds above were replaced by the real street network of central Ho Chi Minh City: Districts 1 and 3, Bình Thạnh, Thủ Thiêm (District 2) and slices of Phú Nhuận, 4 and 10. Map data © OpenStreetMap contributors, ODbL (credit shown bottom-right in game).

- **Pipeline** (`tools/mapgen/build_hcm.py`, python3 stdlib): turns raw Overpass extracts into `packages/shared/src/data/hcm.json`: roads (class, width, name, bridge, one-way), water polygons, canals, parks, district polygons (Nominatim) and ~29 curated landmarks. 1 game metre = **3 real metres** (`SCALE`); road widths are game metres (trunk 18, primary 15, secondary 12, tertiary 9.5, residential 7, Nguyễn Huệ 26).
- **Origin**: (0, 0) is the Nguyễn Huệ walking street, so spawn, plaza, fountain and safe zone (r 12) are there. Map bounds are asymmetric (`MAP_BOUNDS`, about x -710..1275, z -1297..534).
- `geo.ts`: loads the JSON, spatial road index (`nearestRoad`, `roadEdge`), 2 m water raster (`isWater`, `WATER_RECTS`; bridges are roads carved out of the water, so the river can only be crossed on them), park raster, district raster (`districtAt`; D2 = east of the wide river).
- `city.ts` (`generateCity`, deterministic): landmarks nudged onto free ground with a lane kept clear to the nearest street; six hydrants in 60-degree sectors ~70 m out; rough boxy buildings (axis-aligned, ~6,000, tube/shop/house/glass/warehouse by district) that slide up to the kerb and never stand on a road; park trees, statue and agility course in the nearest park with room; street trees, lamps, hydrants, parked bikes and cars; plaza benches and fountain; Bến Thành stalls; trash cans with food around the centre.
- `hubLayout.ts` / `outskirts.ts` are now thin adapters (`HUB_LAYOUT`, `WORLD_LAYOUT`, `WORLD_OBSTACLES`, `WORLD_GRID`, `zoneAt`), so old imports still work.
- People (`missionWorld.ts`): kerb walks along real streets, cut to one district; caps unchanged (50 per district). Specials: mailman, thief, vendors by Bến Thành, tourists near the plaza, stick owner by the park; monks, students and tourists loop round pagodas, museums, markets.
- Traffic: `VehicleSpec` follows the right-hand lane of a real street (`path`, `len`) and wraps; two-way streets get a lane each way; cap 30 per district. Car hits use an oriented 4.4 x 2 m box.
- Missions: "Explore <street>" uses 16 real named streets; landmark visits use `clearPoint`; hydrant-pair missions are named by compass direction. Befriend missions (below) are new.
- Client: `world/outskirts.ts` `buildCityGround` draws streets as merged ribbons per class, parks as shapes, water as merged quads, buildings merged; shop details only within 300 m of spawn. The sky, sun and clouds follow the player. The minimap is a 1.25 px/m pre-render of roads, parks, water, buildings.
- Server: `Encoder.BUFFER_SIZE` raised to 512 KB (about 300 synced entities no longer fit in the 8 KB default).
- Known limits: buildings are axis-aligned so diagonal blocks look gappy; building heights and shapes are invented; the Vĩnh Nghiêm Pagoda position is approximate; no interest management; nothing here has been checked by eye in a browser (only top-down plots of the generated data).

## Friends (talk to people)

Pressing K near a person always counts as a talk, whatever mission is active. The third talk to the same person makes them a friend: +10 XP (`FRIEND_XP`), a notice and a name in `p.friends` (per session). `befriend` missions (12 of them, "Make a Friend" ... "Everybody Knows Your Name", plus role-specific ones) count new friends made while they are active and pay the mission XP on top.

## Performance notes (load and play)

- Loading screen (`#loading`) paints first; `main.ts` is imported after a frame, shaders are precompiled, and the screen lifts once the room is joined.
- The server compresses text assets (brotli/gzip, cached in memory): the game bundle is ~178 KB over the wire instead of 750 KB.
- Remote people, cars and dogs only get meshes within 130 m of the player (dropped beyond 160 m); everything else is just a position. Human meshes share geometry, materials and label textures.
- Static city detail (doors, awnings, signs) and all building walls are merged per material; outskirts ground, roads and junctions are merged too.
- The minimap only draws dots within 120 m.
- Still missing: server-side interest management (every client receives every entity). People are now only created near players, which keeps the entity count down.

## Crowd around the player

- People are no longer pre-placed in every district. A handful of persistent characters (mailman, thief, stick owner, vendors, plaza tourists, landmark crowds of monks, tourists, students and drivers) are spawned at start. Everyone else is a passer-by created around each player.
- `RegionRoom.manageCrowd` runs twice a second. For each player it counts people within `HUMAN_SPAWN_MAX_M` (150 m); below `HUMANS_NEAR_PLAYER` (200, with a 10% margin) it spawns walkers on pavement 25-150 m away (`pavementSpot` in `missionWorld.ts`, over `WALK_PATHS`, the pavement walk along every street). Mix: neighbors 55%, tourists 12%, students 12%, drivers 11%, vendors 10%.
- Passers-by further than `HUMAN_DESPAWN_M` (210 m) from every player are removed, so far districts hold no people and the entity count follows the number of players. Global cap `MAX_DYNAMIC_HUMANS` (800). `DOG_CROWD` overrides the per-player target; `DOG_HUMANS=0` turns people off.

## City model (HCM_Map_Full.glb)

The world is now the city model `apps/client/public/map/hcm.glb` (about 20 MB, 1 unit = 1 metre, 6.7 x 5.2 km): terrain, the Saigon River, a canal, main roads, a grid of side streets, parks, about 17,000 buildings, Landmark 81, Bitexco, Notre-Dame, Bến Thành, the Independence Palace, the D1 landmarks and three bridges. It replaces the OpenStreetMap map, the procedural buildings and the hand-built landmark models. The world is 3 times bigger per side than before.

- **Gameplay data:** `tools/mapgen/build_glb.py` (python3 with numpy and Pillow) reads the GLB and writes `packages/shared/src/data/hcm.json`: road centre lines and widths (rebuilt from the road quads; names are generated: "Đại lộ số N" for main roads, "Đường số N" for side streets), water triangles, the canal, parks, rough district polygons, the landmarks and one oriented box per building (from the connected pieces of the facade meshes). Server and client read the same file, so colliders match what is drawn.
- **Spawn:** the nearest clear 26 m square to Notre-Dame (the plaza with the fountain and the safe zone). `geo.ts` shifts everything so that the spawn is (0, 0); the client places the model at `-MODEL_ORIGIN`.
- **Client:** `world/cityModel.ts` loads the GLB while the connection is made (the loading screen shows its progress). It lays the street meshes 0.06-0.08 m above the ground (the model has them 1 m up), lowers the river surface, and squashes the bridge arches flat so the flat road is the deck. Props, people, cars, trees and stalls are still drawn by the game. The minimap draws 256 m tiles on demand.
- **Server:** `static.ts` compresses the model once (brotli quality 5) and caches it for an hour.
- **People and traffic:** passers-by are spawned on every street (`WALK_PATHS` has about 1,600 stretches). Persistent characters are the mailman, thief, stick owner, vendors, plaza tourists and a few tourists, students and drivers at the landmarks.
- **Known limits:** no monks (no pagodas in the model), no hydrants or parks beyond what the model has (the nearest park with room for the agility course is about 1.1 km from the spawn), bridge decks are flat, district borders are rough rectangles, and none of it has been checked by eye in a browser.

### Street plan from OpenStreetMap, fitted onto the model

The model's own streets are a stylised grid (22 avenues plus a 230 m grid of side streets), so the streets now come from OpenStreetMap (`tools/mapgen/osm_streets.json`, 3,635 streets with class, width, name, bridge and oneway; (c) OpenStreetMap contributors, ODbL).

- **Sources:** main roads (motorway, trunk, primary, secondary; 2,065 named streets) come from a Leaflet/GeoJSON export of OpenStreetMap supplied by the user (`tools/mapgen/merge_osm_major.py` merges it into `osm_streets.json`); the smaller streets (tertiary, residential, pedestrian) come from the earlier extract of the centre. Both are in true metres from lat 10.78485 / lon 106.71125, so they join up.
- **Fit:** `build_glb.py` fits the OSM points onto the model by 7 landmark positions (an affine fit, then each landmark's leftover error is spread over about 700 m around it). The model matches real coordinates to within about 37 m at the landmarks before the spread-out correction. Streets are clipped to the model's built-up area. The streets follow the model's river and bridges closely (checked by plotting).
- **Bridges:** a street whose centre line crosses the model's river is a bridge (203 streets, which also include river-bank slivers and tunnels).
- **Buildings (generated from the street plan):** `gen_buildings` in `build_glb.py` lays lots along both sides of every street, behind the pavement. Each lot is turned so that its local x runs along the street and local +z faces it (so a curved street gives curved rows). Lot width 6-24 m, depth 10-26 m (deeper on main roads). Height and density come from the model's own buildings nearby (so the skyline and the empty areas stay where the model has them). Footprints vary: plain lots, L-shapes (front block plus a back wing at one end), and tall buildings (over 45 m) on a low base the size of the lot with a narrower tower. Lots are skipped where they would overlap a street plus pavement, water (with a 6 m margin), a canal, a park or another lot. A pass then fills the space behind the frontage with the model's remaining boxes, turned to the nearest street. The plaza at the spawn (38 m square) and the landmark parts stay clear. About 27,000 boxes, about 247,000 collider slices (the server loads the layout in about 0.6 s).
- **Landmarks:** each landmark (its box colliders and the model's own mesh) is turned about its centre so that its local x runs along the nearest street and its front looks at it (`turn` in `hcm.json`; the turns range from about 45 to 135 degrees because the model's landmarks are square to its own axes, not to the real streets). The client applies the same turn to the landmark's node in the model (`cityModel.ts`). The Independence Palace's nearest street is 150 m away, so its facing is a guess. Each landmark's whole footprint (with a margin) and a forecourt 20 m deep in front of it are kept clear of generated buildings.
- **Client:** the model's own street meshes and facade meshes are hidden (`cityModel.ts` HIDDEN). Streets, pavements and buildings are drawn from the data (`world/outskirts.ts`), the buildings as merged facade meshes per 320 m cell. The model still draws the terrain, river, parks, landmarks and bridge decks.
- **Names:** real OSM names; streets without one are "Hẻm" (alleys) or "Đường".
