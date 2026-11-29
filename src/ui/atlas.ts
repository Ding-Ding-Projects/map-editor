// One picture holding every block texture, and the per-face data that points into it.
import { FACE_BYTES, type Mesh } from '../core/mesh.js';
import { blockColor } from '../core/colors.js';
import { biomeColours } from './biomes.js';

/** Bytes per drawn face: x, z, y (two), direction, tint red, green, blue, picture number (two). */
export const INSTANCE_BYTES = 10;
const SIZE = 16;

type Colour = [number, number, number];
export interface Atlas {
  image: ImageData | HTMLCanvasElement;
  /** Pictures along one side. Picture 0 is plain white, for blocks drawn in a flat colour. */
  columns: number;
  /** Block name without "minecraft:" to the picture numbers of its top, sides and bottom. */
  blocks: Map<string, [number, number, number]>;
  /** Texture name to picture number, for shaped blocks. */
  numbers?: Map<string, number>;
  /** Larger pictures: how many places a side they take, and their height against their width. */
  sheets?: Map<string, { span: number; tall: number }>;
}
export interface TextureAnswer { available: boolean; pack?: boolean; blocks?: Record<string, [string, string, string]>; textures?: Record<string, string> }

export function flatAtlas(): Atlas {
  return { image: new ImageData(new Uint8ClampedArray(SIZE * SIZE * 4).fill(255), SIZE, SIZE), columns: 1, blocks: new Map() };
}

export async function textureAtlas(t: TextureAnswer): Promise<Atlas> {
  const names = Object.keys(t.textures ?? {});
  const loaded = (await Promise.all(names.map(async (name) => {
    const bytes = Uint8Array.from(atob(t.textures![name]), (ch) => ch.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' })).catch(() => undefined);
    return bmp ? { name, bmp, span: spanOf(name, bmp.width) } : undefined;
  }))).filter((x) => x !== undefined);
  const { columns, places } = packPictures(loaded.map((l) => l.span));
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = columns * SIZE;
  const c = canvas.getContext('2d')!;
  c.imageSmoothingEnabled = false;
  c.fillStyle = '#fff'; c.fillRect(0, 0, SIZE, SIZE);
  const numbers = new Map<string, number>(), sheets = new Map<string, { span: number; tall: number }>();
  loaded.forEach(({ name, bmp, span }, i) => {
    const n = places[i], x = (n % columns) * SIZE, y = Math.floor(n / columns) * SIZE;
    if (name.startsWith('entity/')) {
      const tall = Math.min(1, bmp.height / bmp.width);
      c.drawImage(bmp, x, y, span * SIZE, span * SIZE * tall);
      sheets.set(name, { span, tall });
    } else {
      // Animated textures stack their frames downwards; the first frame is drawn.
      c.drawImage(bmp, 0, 0, bmp.width, Math.min(bmp.width, bmp.height), x, y, SIZE, SIZE);
    }
    numbers.set(name, n);
    bmp.close();
  });
  const blocks = new Map<string, [number, number, number]>();
  for (const [block, three] of Object.entries(t.blocks ?? {})) {
    const found = three.map((n) => numbers.get(n));
    if (found.every((n) => n !== undefined)) blocks.set(block, found as [number, number, number]);
  }
  return { image: canvas, columns, blocks, numbers, sheets };
}

/** Block pictures take one place; entity pictures keep their detail on a square of places. */
export const spanOf = (name: string, width: number) => (name.startsWith('entity/') ? (width > 32 ? 4 : width > 16 ? 2 : 1) : 1);

/**
 * Place squares of 1, 2 or 4 places in a square sheet, each on a multiple of its own size so that the
 * smaller copies used for distant surfaces never mix two pictures. Place 0 is kept for plain white.
 */
export function packPictures(spans: number[]): { columns: number; places: number[] } {
  const need = spans.reduce((n, s) => n + s * s, 1);
  for (let columns = 4; ; columns *= 2) {
    if (columns * columns < need) continue;
    const used = new Uint8Array(columns * columns); used[0] = 1;
    const places = new Array<number>(spans.length), next: Record<number, number> = {};
    const order = spans.map((_, i) => i).sort((a, b) => spans[b] - spans[a]);
    const fits = order.every((i) => {
      const s = spans[i];
      for (let y = next[s] ?? 0; y + s <= columns; y += s) for (let x = 0; x + s <= columns; x += s) {
        let free = true;
        for (let dy = 0; free && dy < s; dy++) for (let dx = 0; dx < s; dx++) if (used[(y + dy) * columns + x + dx]) { free = false; break; }
        if (!free) continue;
        for (let dy = 0; dy < s; dy++) used.fill(1, (y + dy) * columns + x, (y + dy) * columns + x + s);
        places[i] = y * columns + x; next[s] = y;
        return true;
      }
      return false;
    });
    if (fits) return { columns, places };
  }
}

const WHITE: Colour = [255, 255, 255];
/** Numbers per corner of a shaped block: position (3), picture position (2), colour (3). */
export const CORNER_FLOATS = 8;
/** The colour of a face the model marks as coloured by biome. */
function biomeColour(block: string, biome?: string): Colour {
  if (block === 'redstone_wire') return [190, 20, 10];
  if (block === 'water_cauldron') return biomeColours(biome).water;
  const named = tint(block, 2, biome);
  return named === WHITE ? biomeColours(biome).grass : named;
}

/** The triangles of a chunk's shaped blocks, with positions measured from the chunk's corner. */
export function shapedCorners(mesh: Mesh, atlas: Atlas): Float32Array {
  const placed = mesh.placed ?? new Uint8Array(0), out: number[] = [];
  for (let from = 0; from < placed.length; from += FACE_BYTES) {
    const [x, z, low, high, hidden, a, b] = placed.subarray(from, from + 7);
    const id = a + b * 256, y = low + high * 256 - 64, name = mesh.names[id].replace(/^minecraft:/, '');
    for (const q of mesh.shapes?.[id] ?? []) {
      if (q.cull >= 0 && hidden & (1 << q.cull)) continue;
      const n = atlas.numbers?.get(q.texture);
      if (n === undefined) continue;
      const colour = q.color ?? (q.tinted ? biomeColour(name, mesh.biomes?.[id]) : WHITE), bright = placed[from + 7] / 255;
      const sheet = atlas.sheets?.get(q.texture) ?? { span: 1, tall: 1 };
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const u = Math.min(0.998, Math.max(0.002, q.uv[i * 2])), v = Math.min(0.998, Math.max(0.002, q.uv[i * 2 + 1]));
        out.push(x + q.p[i * 3], y + q.p[i * 3 + 1], z + q.p[i * 3 + 2], ((n % atlas.columns) + u * sheet.span) / atlas.columns, (Math.floor(n / atlas.columns) + v * sheet.span * sheet.tall) / atlas.columns,
          (colour[0] / 255) * q.light * bright, (colour[1] / 255) * q.light * bright, (colour[2] / 255) * q.light * bright);
      }
    }
  }
  return new Float32Array(out);
}
/** Minecraft stores these textures grey and colours them by biome; the plains colours are used. */
export function tint(block: string, direction: number, biome?: string): Colour {
  const c = biomeColours(biome);
  if (block === 'water') return c.water;
  if (block === 'grass_block') return direction === 2 ? c.grass : WHITE;
  if (/^(short_grass|grass|tall_grass|fern|large_fern|sugar_cane)$/.test(block)) return c.grass;
  // Spruce and birch keep their colour in every biome.
  if (block === 'spruce_leaves') return [97, 153, 97];
  if (block === 'birch_leaves') return [128, 167, 85];
  if (/^(oak|jungle|acacia|dark_oak|mangrove)_leaves$|^vine$/.test(block)) return c.foliage;
  return WHITE;
}

/** A chunk's faces as the graphics card reads them, with each face's picture or flat colour chosen. */
export function instances(mesh: Mesh, atlas: Atlas, only: 'all' | 'solid' | 'water' = 'all'): Uint8Array {
  const kinds = mesh.names.map((full, i) => {
    const name = full.replace(/^minecraft:/, '');
    return { name, pictures: atlas.blocks.get(name), flat: blockColor(full) as Colour, biome: mesh.biomes?.[i], wanted: only === 'all' || (name === 'water') === (only === 'water') };
  });
  const count = mesh.faces.length / FACE_BYTES, out = new Uint8Array(count * INSTANCE_BYTES);
  let used = 0;
  for (let i = 0; i < count; i++) {
    const from = i * FACE_BYTES, d = mesh.faces[from + 4];
    const kind = kinds[mesh.faces[from + 5] + mesh.faces[from + 6] * 256];
    if (!kind.wanted) continue;
    const picture = kind.pictures ? kind.pictures[d === 2 ? 0 : d === 3 ? 2 : 1] : 0;
    const bright = mesh.faces[from + 7] / 255;
    const [r, g, b] = (kind.pictures ? tint(kind.name, d, kind.biome) : kind.flat).map((v) => Math.round(v * bright));
    out.set(mesh.faces.subarray(from, from + 5), used);
    out.set([r, g, b, picture & 255, picture >> 8], used + 5);
    used += INSTANCE_BYTES;
  }
  return out.subarray(0, used);
}
