// The faces of one chunk that can be seen, for the 3D fly view. Faces buried against solid blocks are
// left out, including across the borders with the four neighbouring chunks.
import { blockColor } from './colors.js';

export const MIN_Y = -64;
export const MAX_Y = 319;
/** Bytes per face: x, z, y + 64 (two bytes, low first), direction, red, green, blue. */
export const FACE_BYTES = 8;
/** Directions in face order: +x, -x, +y, -y, +z, -z. */
export const DIRECTIONS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export interface MeshChunk {
  getBlock(x: number, y: number, z: number): { name: string } | undefined;
  top(x: number, z: number): { y: number } | undefined;
}

const AIR = /(^|:)(air|cave_air|void_air)$/;
const SEE_THROUGH = /(water|glass|glass_pane|ice)$/;

/** `around` holds the neighbours at -x, +x, -z and +z; a missing one counts as open air. */
export function meshChunk(chunk: MeshChunk, around: ReadonlyArray<MeshChunk | undefined> = []): Uint8Array {
  let high = MIN_Y - 1;
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) high = Math.max(high, chunk.top(x, z)?.y ?? MIN_Y - 1);
  if (high < MIN_Y) return new Uint8Array(0);
  high = Math.min(high, MAX_Y);
  const height = high - MIN_Y + 1;

  // 0 is air. Every other number names a block: its colour and whether faces show through it.
  const kinds: Array<{ name: string; color: [number, number, number]; clear: boolean }> = [{ name: '', color: [0, 0, 0], clear: true }];
  const ids = new Map<string, number>();
  const idOf = (name: string | undefined) => {
    if (!name || AIR.test(name)) return 0;
    let id = ids.get(name);
    if (id === undefined) { id = kinds.length; kinds.push({ name, color: blockColor(name), clear: SEE_THROUGH.test(name) }); ids.set(name, id); }
    return id;
  };
  const grid = new Uint16Array(18 * 18 * height);
  const at = (x: number, y: number, z: number) => ((y - MIN_Y) * 18 + (z + 1)) * 18 + (x + 1);
  const copy = (from: MeshChunk | undefined, x: number, z: number, fx: number, fz: number) => {
    if (from) for (let y = MIN_Y; y <= high; y++) grid[at(x, y, z)] = idOf(from.getBlock(fx, y, fz)?.name);
  };
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) copy(chunk, x, z, x, z);
  for (let i = 0; i < 16; i++) {
    copy(around[0], -1, i, 15, i); copy(around[1], 16, i, 0, i);
    copy(around[2], i, -1, i, 15); copy(around[3], i, 16, i, 0);
  }

  const out: number[] = [];
  for (let y = MIN_Y; y <= high; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const id = grid[at(x, y, z)];
    if (!id) continue;
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = DIRECTIONS[d];
      const ny = y + dy;
      // The underside of the world is never looked at.
      if (ny < MIN_Y) continue;
      const next = ny > high ? 0 : grid[at(x + dx, ny, z + dz)];
      if (next && (!kinds[next].clear || next === id)) continue;
      const [r, g, b] = kinds[id].color, h = y - MIN_Y;
      out.push(x, z, h & 255, h >> 8, d, r, g, b);
    }
  }
  return Uint8Array.from(out);
}
