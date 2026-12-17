import data from '../../../data/breeds.json';

export type SizeClass = 'small' | 'medium' | 'large' | 'giant';
export const SIZE_ORDER: SizeClass[] = ['small', 'medium', 'large', 'giant'];

export interface BreedStats {
  spd: number;
  sta: number;
  hp: number;
  bite: number;
  nose: number;
  stl: number;
}

export interface Breed {
  id: string;
  name: string;
  tier: number;
  xpRequired: number;
  dominanceWinsRequired: number;
  sizeClass: SizeClass;
  stats: BreedStats;
  ability: { id: string; name: string; cooldownSec: number; effect: string };
  territory: {
    id: string;
    regionId: string;
    centerXZ: [number, number];
    sizeM: [number, number];
    theme: string;
  };
}

export const BREEDS: readonly Breed[] = (data.breeds as unknown as Breed[])
  .slice()
  .sort((a, b) => a.tier - b.tier);

export const SIZE_CLASSES = data.sizeClasses as Record<
  SizeClass,
  { shoulderHeightM: number; modelScale: number }
>;

const byId = new Map(BREEDS.map((b) => [b.id, b]));

export const STARTER_BREED_ID = 'mutt';

export function getBreed(id: string): Breed {
  const b = byId.get(id);
  if (!b) throw new Error(`Unknown breed: ${id}`);
  return b;
}

export function nextBreed(id: string): Breed | undefined {
  const cur = getBreed(id);
  return BREEDS.find((b) => b.tier === cur.tier + 1);
}

export function sizeRank(c: SizeClass): number {
  return SIZE_ORDER.indexOf(c);
}
