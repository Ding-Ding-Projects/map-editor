// The faces of one chunk that can be seen, for the 3D fly view. Faces buried against solid blocks are
// left out, including across the borders with the four neighbouring chunks.
export const MIN_Y = -64;
export const MAX_Y = 319;
/** Bytes per face: x, z, y + 64 (two bytes, low first), direction, block number (two bytes), unused. */
export const FACE_BYTES = 8;
/** Directions in face order: +x, -x, +y, -y, +z, -z. */
export const DIRECTIONS: ReadonlyArray<readonly [number, number, number]> = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];

export interface MeshChunk {
  getBlock(x: number, y: number, z: number): { name: string } | undefined;
  top(x: number, z: number): { y: number } | undefined;
}

const AIR = /(^|:)(air|cave_air|void_air)$/;
const SEE_THROUGH = /(water|glass|glass_pane|ice|leaves)$/;

export interface Mesh { names: string[]; faces: Uint8Array }

/** One answer on the wire: the length of the name list (4 bytes), the names as JSON, then the faces. */
export function packMesh(m: Mesh): Uint8Array {
  const names = new TextEncoder().encode(JSON.stringify(m.names));
  const out = new Uint8Array(4 + names.length + m.faces.length);
  new DataView(out.buffer).setUint32(0, names.length, true);
  out.set(names, 4); out.set(m.faces, 4 + names.length);
  return out;
}
export function unpackMesh(data: Uint8Array): Mesh {
  if (data.length < 4) return { names: [], faces: new Uint8Array(0) };
  const length = new DataView(data.buffer, data.byteOffset).getUint32(0, true);
  return { names: JSON.parse(new TextDecoder().decode(data.subarray(4, 4 + length))), faces: data.subarray(4 + length) };
}

/** `around` holds the neighbours at -x, +x, -z and +z; a missing one counts as open air. */
export function meshChunk(chunk: MeshChunk, around: ReadonlyArray<MeshChunk | undefined> = []): Mesh {
  const none: Mesh = { names: [], faces: new Uint8Array(0) };
  let high = MIN_Y - 1;
  for (let x = 0; x < 16; x++) for (let z = 0; z < 16; z++) high = Math.max(high, chunk.top(x, z)?.y ?? MIN_Y - 1);
  if (high < MIN_Y) return none;
  high = Math.min(high, MAX_Y);
  const height = high - MIN_Y + 1;

  // 0 is air. Every other number names a block, and whether faces show through it.
  const kinds: Array<{ name: string; clear: boolean }> = [{ name: '', clear: true }];
  const ids = new Map<string, number>();
  const idOf = (name: string | undefined) => {
    if (!name || AIR.test(name)) return 0;
    let id = ids.get(name);
    if (id === undefined) { id = kinds.length; kinds.push({ name, clear: SEE_THROUGH.test(name) }); ids.set(name, id); }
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
      const h = y - MIN_Y;
      out.push(x, z, h & 255, h >> 8, d, id & 255, id >> 8, 0);
    }
  }
  return { names: kinds.map((k) => k.name), faces: Uint8Array.from(out) };
}
