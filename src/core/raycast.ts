// Which block a line of sight meets first, walking the world one block boundary at a time.

export interface Hit { x: number; y: number; z: number; block: string }
type Vec = [number, number, number];

const AIR = /(^|:)(air|cave_air|void_air|structure_void)$/;

export async function raycast(blockAt: (x: number, y: number, z: number) => Promise<string | undefined>, origin: Vec, direction: Vec, reach: number): Promise<Hit | undefined> {
  const length = Math.hypot(...direction);
  if (!(length > 0)) return undefined;
  const d = direction.map((v) => v / length) as Vec;
  const cell = origin.map(Math.floor) as Vec;
  const step = d.map((v) => (v < 0 ? -1 : 1)) as Vec;
  // How far along the line the next boundary is on each axis, and the distance between boundaries.
  const gap = d.map((v) => (v === 0 ? Infinity : Math.abs(1 / v))) as Vec;
  const next = d.map((v, i) => (v === 0 ? Infinity : (v > 0 ? cell[i] + 1 - origin[i] : origin[i] - cell[i]) * gap[i])) as Vec;
  for (let far = 0; far <= reach;) {
    const block = await blockAt(cell[0], cell[1], cell[2]);
    if (block && !AIR.test(block)) return { x: cell[0], y: cell[1], z: cell[2], block };
    const axis = next[0] < next[1] ? (next[0] < next[2] ? 0 : 2) : next[1] < next[2] ? 1 : 2;
    far = next[axis];
    next[axis] += gap[axis];
    cell[axis] += step[axis];
  }
  return undefined;
}
