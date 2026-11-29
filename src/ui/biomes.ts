// The colours the game gives grass, leaves and water in each biome.
type Colour = [number, number, number];
export interface BiomeColours { grass: Colour; foliage: Colour; water: Colour }

const hex = (n: number): Colour => [n >> 16, (n >> 8) & 255, n & 255];
const WATER = 0x3f76e4;
const set = (grass: number, foliage: number, water = WATER): BiomeColours => ({ grass: hex(grass), foliage: hex(foliage), water: hex(water) });

const PLAINS = set(0x91bd59, 0x77ab2f);
const FOREST = set(0x79c05a, 0x59ae30);
const DRY = set(0xbfb755, 0xaea42a);
const TAIGA = set(0x86b783, 0x68a464);
const SNOWY = set(0x80b497, 0x60a17b);
const JUNGLE = set(0x59c93c, 0x30bb0b);

/** First match wins, so the more particular names come before the families they belong to. */
const BIOMES: Array<[RegExp, BiomeColours]> = [
  [/mangrove_swamp$/, set(0x6a7039, 0x8db127, 0x3a7a6a)],
  [/swamp$/, set(0x6a7039, 0x6a7039, 0x617b64)],
  [/cherry_grove$/, set(0xb6db61, 0xb6db61, 0x5db7ef)],
  [/meadow$/, set(0x83bb6d, 0x63a948, 0x0e4ecf)],
  [/badlands$/, set(0x90814d, 0x9e814d)],
  [/desert$|savanna/, DRY],
  [/mushroom/, set(0x55c93f, 0x2bbb0f)],
  [/dark_forest$/, set(0x507a32, 0x59ae30)],
  [/birch/, set(0x88bb67, 0x6ba941)],
  [/jungle/, JUNGLE],
  [/warm_ocean$/, set(0x8eb971, 0x71a74d, 0x43d5ee)],
  [/lukewarm_ocean$/, set(0x8eb971, 0x71a74d, 0x45adf2)],
  [/frozen_(ocean|river)$/, set(0x80b497, 0x60a17b, 0x3938c9)],
  [/cold_ocean$/, set(0x8eb971, 0x71a74d, 0x3d57d6)],
  [/snowy|frozen|ice_spikes|grove$/, SNOWY],
  [/taiga|windswept|old_growth/, TAIGA],
  [/forest|wood/, FOREST],
];

export function biomeColours(biome?: string): BiomeColours {
  return (biome && BIOMES.find(([pattern]) => pattern.test(biome))?.[1]) || PLAINS;
}
