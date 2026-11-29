// The faces of one chunk that can be seen, for the 3D fly view. Faces buried against solid blocks are
// left out, including across the borders with the four neighbouring chunks.
export const MIN_Y = -64;
export const MAX_Y = 319;
/** Bytes per face: x, z, y + 64 (two bytes, low first), direction, block number (two bytes), brightness. */
export const FACE_BYTES = 8;
/** Directions in face order: +x, -x, +y, -y, +z, -z. */
export const DIRECTIONS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

import type { Quad, ShapeOf } from './shapes.js';

export interface MeshChunk {
  getBlock(x: number, y: number, z: number): { name: string; properties?: Record<string, string> } | undefined;
  top(x: number, z: number): { y: number } | undefined;
  getBiome?(x: number, y: number, z: number): string | undefined;
  getLight?(x: number, y: number, z: number): number | undefined;
}

/** Blocks the game colours by the biome they stand in. */
const BIOME_COLOURED = /(^|:)(grass_block|grass|short_grass|tall_grass|fern|large_fern|vine|water|sugar_cane|lily_pad|\w+_leaves)$/;
/** The darkest a face is drawn, so that caves stay readable in an editor. */
const DARKEST = 0.3;

// Air, and the blocks the game never shows.
const AIR = /(^|:)(air|cave_air|void_air|barrier|light|structure_void)$/;
const SEE_THROUGH = /(water|glass|glass_pane|ice|leaves)$/;

export interface Mesh {
  names: string[];
  /** Sides of full cubes, FACE_BYTES each. */
  faces: Uint8Array;
  /** Where shaped blocks stand, FACE_BYTES each: as a face, but the direction byte holds the hidden sides. */
  placed?: Uint8Array;
  /** Block number to the faces that block is made of. */
  shapes?: Record<number, Quad[]>;
  /** Block number to the biome it stands in, for blocks the biome colours. */
  biomes?: Record<number, string>;
}

/** One answer on the wire: the length of a JSON header (4 bytes), the header, the faces, then the placed blocks. */
export function packMesh(m: Mesh): Uint8Array {
  const placed = m.placed ?? new Uint8Array(0);
  const header = new TextEncoder().encode(JSON.stringify({ names: m.names, shapes: m.shapes ?? {}, biomes: m.biomes ?? {}, faces: m.faces.length }));
  const out = new Uint8Array(4 + header.length + m.faces.length + placed.length);
  new DataView(out.buffer).setUint32(0, header.length, true);
  out.set(header, 4); out.set(m.faces, 4 + header.length); out.set(placed, 4 + header.length + m.faces.length);
  return out;
}
export function unpackMesh(data: Uint8Array): Mesh {
  if (data.length < 4) return { names: [], faces: new Uint8Array(0), placed: new Uint8Array(0), shapes: {}, biomes: {} };
  const length = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length))) as { names: string[]; shapes: Record<number, Quad[]>; biomes: Record<number, string>; faces: number };
  const body = data.subarray(4 + length);
  return { names: h.names, faces: body.subarray(0, h.faces), placed: body.subarray(h.faces), shapes: h.shapes, biomes: h.biomes };
}

/**
 * `around` holds the neighbours at -x, +x, -z and +z; a missing one counts as open air. Without `shapeOf`
 * every block is a cube.
 */
export function meshChunk(chunk: MeshChunk, around: ReadonlyArray<MeshChunk | undefined> = [], shapeOf?: ShapeOf): Mesh {
  const none: Mesh = { names: [], faces: new Uint8Array(0) };
  let high = MIN_Y - 1;
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) high = Math.max(high, chunk.top(x, z)?.y ?? MIN_Y - 1);
  if (high < MIN_Y) return none;
  high = Math.min(high, MAX_Y);
  const height = high - MIN_Y + 1;

  // 0 is air. Every other number names a block, and whether faces show through it.
  const kinds: Array<{ name: string; clear: boolean; quads?: Quad[]; biome?: string }> = [{ name: '', clear: true }];
  const ids = new Map<string, number>();
  const idOf = (block: ReturnType<MeshChunk['getBlock']>, biomeAt?: () => string | undefined) => {
    const name = block?.name;
    if (!name || AIR.test(name)) return 0;
    const shape = shapeOf?.(name, block.properties);
    const quads = shape && !shape.cube ? shape.quads : undefined;
    // Cubes are told apart by name; shaped blocks by their whole state, which decides how they stand.
    const biome = biomeAt && BIOME_COLOURED.test(name) ? biomeAt() : undefined;
    const key = `${quads ? `${name} ${JSON.stringify(block.properties ?? {})}` : name}${biome ? ` @${biome}` : ''}`;
    let id = ids.get(key);
    if (id === undefined) { id = kinds.length; kinds.push({ name, clear: Boolean(quads) || SEE_THROUGH.test(name), quads, biome }); ids.set(key, id); }
    return id;
  };
  const grid = new Uint16Array(18 * 18 * height);
  const at = (x: number, y: number, z: number) => ((y - MIN_Y) * 18 + (z + 1)) * 18 + (x + 1);
  const copy = (from: MeshChunk | undefined, x: number, z: number, fx: number, fz: number) => {
    if (from) for (let y = MIN_Y; y <= high; y++) grid[at(x, y, z)] = idOf(from.getBlock(fx, y, fz), from.getBiome && (() => from.getBiome!(fx, y, fz)));
  };
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) copy(chunk, x, z, x, z);
  for (let i = 0; i < 16; i++) {
    copy(around[0], -1, i, 15, i); copy(around[1], 16, i, 0, i);
    copy(around[2], i, -1, i, 15); copy(around[3], i, 16, i, 0);
  }

  const out: number[] = [], placed: number[] = [], shapes: Record<number, Quad[]> = {};
  // Where the game saved no light, open sky is bright and anything with a solid block above it is dim.
  const roof = new Int16Array(18 * 18).fill(MIN_Y - 1);
  for (let z = -1; z <= 16; z++) for (let x = -1; x <= 16; x++) for (let y = high; y >= MIN_Y; y--) {
    const id = grid[at(x, y, z)];
    if (id && !kinds[id].clear) { roof[(z + 1) * 18 + x + 1] = y; break; }
  }
  const holder = (x: number, z: number) => (x < 0 ? around[0] : x > 15 ? around[1] : z < 0 ? around[2] : z > 15 ? around[3] : chunk);
  const brightness = (x: number, y: number, z: number) => {
    const saved = holder(x, z)?.getLight?.((x + 16) % 16, y, (z + 16) % 16);
    const level = saved ?? (y > roof[(z + 1) * 18 + x + 1] ? 15 : 7);
    return Math.round(255 * (DARKEST + (1 - DARKEST) * (level / 15)));
  };
  for (let y = MIN_Y; y <= high; y++) for (let z = 0; z < 16; z++) for (let x = 0; x < 16; x++) {
    const id = grid[at(x, y, z)];
    if (!id) continue;
    const quads = kinds[id].quads, h = y - MIN_Y;
    let hidden = 0;
    for (let d = 0; d < 6; d++) {
      const [dx, dy, dz] = DIRECTIONS[d];
      const ny = y + dy;
      // The underside of the world is never looked at.
      if (ny < MIN_Y) { hidden |= 1 << d; continue; }
      const next = ny > high ? 0 : grid[at(x + dx, ny, z + dz)];
      if (quads) { if (next && !kinds[next].clear) hidden |= 1 << d; continue; }
      if (next && (!kinds[next].clear || next === id)) continue;
      out.push(x, z, h & 255, h >> 8, d, id & 255, id >> 8, brightness(x + dx, ny, z + dz));
    }
    // A shaped block buried on every side cannot be seen.
    if (quads && hidden !== 63) { shapes[id] = quads; placed.push(x, z, h & 255, h >> 8, hidden, id & 255, id >> 8, Math.max(brightness(x, y, z), brightness(x, y + 1, z))); }
  }
  const biomes: Record<number, string> = {};
  kinds.forEach((k, i) => { if (k.biome) biomes[i] = k.biome; });
  return { names: kinds.map((k) => k.name), faces: Uint8Array.from(out), placed: Uint8Array.from(placed), shapes, biomes };
}
