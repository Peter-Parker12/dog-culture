import { GENERATED_SPECS } from './missionCatalog';
import { FAR_DISTRICT, MUD_PATCHES, NOTE_SPOT, RACE_CHECKPOINTS, STICK_SPOT, WATER_BOWLS, type HumanRole, type Pt } from './missionWorld';

/**
 * Runtime rules for each playable mission (the JSON in data/missions.json holds the design-level
 * description and rewards). A mission is playable when its JSON says implemented: true AND it has a spec here.
 */
export type Who = HumanRole | 'any';

export type MissionSpec = { text: string; timeLimitSec?: number } & (
  | { kind: 'pee'; target: number; poles?: string[] }
  | { kind: 'interact'; who: Who; target: number; distinct: boolean; replies: string[] }
  | { kind: 'befriend'; who: Who; target: number }
  | { kind: 'bark'; who: Who; target: number; distinct: boolean; replies: string[] }
  | { kind: 'visit'; points: Pt[]; ordered: boolean; radius: number }
  | { kind: 'tail'; who: HumanRole; min: number; max: number; target: number }
  | { kind: 'fetch'; item: Pt; deliver: { role: HumanRole } | { point: Pt }; radius: number }
  | { kind: 'interactPoint'; points: Pt[]; target: number; reply: string }
  | { kind: 'defeat_champion' }
  | { kind: 'defeat'; target: number; filter: { size?: string; temperament?: string; breedId?: string } }
  | { kind: 'counter'; metric: 'travel' | 'sprint' | 'jumps' | 'bites'; target: number }
);

export const HAND_SPECS: Record<string, MissionSpec> = {
  mark_territory: { kind: 'pee', target: 5, text: 'Stand by a red hydrant (yellow ring) and press E.' },
  greet_neighbors: {
    kind: 'interact', who: 'neighbor', target: 3, distinct: true,
    text: 'Walk up to a neighbor and press K to wag hello. (3 different people)',
    replies: ['"Aww, who\'s a good dog?"', '"Hello, little one!"', '"Look at that tail go!"'],
  },
  beg_treats: {
    kind: 'interact', who: 'vendor', target: 1, distinct: true,
    text: 'Find the food vendor and press K to beg.',
    replies: ['"Fine, fine. Have a sausage!"'],
  },
  tourist_photo: {
    kind: 'interact', who: 'tourist', target: 1, distinct: true,
    text: 'Find a tourist and press K to pose.',
    replies: ['"Perfect! Hold still... snap!"'],
  },
  talk_to_people: {
    kind: 'bark', who: 'any', target: 5, distinct: true,
    text: 'Get within 8 m of 5 different people and press Q to bark.',
    replies: ['"Whoa! Loud one!"', '"Yes yes, I see you!"', '"Okay okay, hi!"', '"Someone wants attention."', '"Woof to you too!"'],
  },
  mailman_showdown: {
    kind: 'bark', who: 'mailman', target: 3, distinct: false,
    text: 'Chase down the mailman and bark (Q) at him 3 times.',
    replies: ['"Not again!"', '"Down, boy!"', '"I have a route to finish!"'],
  },
  fountain_tour: {
    kind: 'visit', points: WATER_BOWLS, ordered: false, radius: 2.5,
    text: 'Drink from all 3 water bowls (blue markers). Any order.',
  },
  park_race: {
    kind: 'visit', points: RACE_CHECKPOINTS, ordered: true, radius: 5, timeLimitSec: 90,
    text: 'Hit the checkpoints in order within 90 seconds. Sprint with Shift!',
  },
  follow_thief: {
    kind: 'tail', who: 'thief', min: 8, max: 25, target: 40,
    text: 'Keep the Suspicious Stranger 8-25 m away for 40 seconds. Get too close and he notices you.',
  },
  fetch_stick: {
    kind: 'fetch', item: STICK_SPOT, deliver: { role: 'owner' }, radius: 1.8,
    text: 'Grab the stick (marker), then bring it to its owner.',
  },
  deliver_message: {
    kind: 'fetch', item: NOTE_SPOT, deliver: { point: FAR_DISTRICT }, radius: 2.5, timeLimitSec: 180,
    text: 'Pick up the note and carry it to the far district (marker) in 3 minutes.',
  },
  roll_in_grass: {
    kind: 'interactPoint', points: MUD_PATCHES, target: 1,
    text: 'Find the muddy patch in the park and press K to roll in it.',
    reply: 'You rolled in the mud. Gloriously filthy!',
  },
  pack_leader_trial: { kind: 'defeat_champion', text: 'Defeat Captain Crumb, the hub Champion (counts as 2 Dominance wins).' },
};

export const MISSION_SPECS: Record<string, MissionSpec> = { ...HAND_SPECS, ...GENERATED_SPECS };
