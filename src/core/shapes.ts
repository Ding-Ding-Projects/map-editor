// The shape of a block, worked out from the block state and model files of a Minecraft client: stairs,
// slabs, fences, plants and every other block that is not a plain cube.
import { entityModel, unfolded, type EntityModel } from './entity-models.js';

export interface Quad {
  /** Four corners (x, y, z) in blocks, in the order of the picture's top left, bottom left, bottom right, top right. */
  p: number[];
  /** The picture position of each corner (u, v), 0 to 1. */
  uv: number[];
  texture: string;
  /** Coloured by biome. */
  tinted: boolean;
  /** How brightly the face is lit. */
  light: number;
  /** Direction number (+x, -x, +y, -y, +z, -z) whose solid neighbour hides this face, or -1. */
  cull: number;
  /** A fixed colour over the picture, such as the dye of a banner. */
  color?: [number, number, number];
}
/** A full cube is drawn the quick way; anything else as its own faces. */
export type Shape = { cube: true } | { cube: false; quads: Quad[] };
export type ShapeOf = (name: string, properties?: Record<string, string>) => Shape | undefined;

type Json = any;
type Vec = [number, number, number];
const FACES = ['east', 'west', 'up', 'down', 'south', 'north'] as const;
type Face = typeof FACES[number];
const NORMALS: Record<Face, Vec> = { east: [1, 0, 0], west: [-1, 0, 0], up: [0, 1, 0], down: [0, -1, 0], south: [0, 0, 1], north: [0, 0, -1] };
const LIGHT = [0.66, 0.66, 1, 0.5, 0.82, 0.82];

/** The corners of one side of a box, seen from outside: top left, bottom left, bottom right, top right. */
function corners(face: Face, [x1, y1, z1]: number[], [x2, y2, z2]: number[]): Vec[] {
  switch (face) {
    case 'north': return [[x2, y2, z1], [x2, y1, z1], [x1, y1, z1], [x1, y2, z1]];
    case 'south': return [[x1, y2, z2], [x1, y1, z2], [x2, y1, z2], [x2, y2, z2]];
    case 'west': return [[x1, y2, z1], [x1, y1, z1], [x1, y1, z2], [x1, y2, z2]];
    case 'east': return [[x2, y2, z2], [x2, y1, z2], [x2, y1, z1], [x2, y2, z1]];
    case 'up': return [[x1, y2, z1], [x1, y2, z2], [x2, y2, z2], [x2, y2, z1]];
    default: return [[x1, y1, z2], [x1, y1, z1], [x2, y1, z1], [x2, y1, z2]];
  }
}
/** The picture position a corner has when the model gives none: the block seen straight on. */
function plainUv(face: Face, [x, y, z]: Vec): [number, number] {
  switch (face) {
    case 'north': return [16 - x, 16 - y];
    case 'south': return [x, 16 - y];
    case 'west': return [z, 16 - y];
    case 'east': return [16 - z, 16 - y];
    case 'up': return [x, z];
    default: return [x, 16 - z];
  }
}
const turnX = ([x, y, z]: Vec): Vec => [x, z, 16 - y];
const turnY = ([x, y, z]: Vec): Vec => [16 - z, y, x];
function turned(p: Vec, x: number, y: number): Vec {
  let out = p;
  for (let i = 0; i < ((x / 90) & 3); i++) out = turnX(out);
  for (let i = 0; i < ((y / 90) & 3); i++) out = turnY(out);
  return out;
}
/** Which face a direction points at after the same turns. */
function turnedFace(face: Face, x: number, y: number): Face {
  const n = NORMALS[face];
  const tip = turned([8 + n[0] * 8, 8 + n[1] * 8, 8 + n[2] * 8], x, y).map((v) => Math.round((v - 8) / 8));
  return FACES.find((f) => NORMALS[f].every((v, i) => v === tip[i]))!;
}
/** An element's own tilt (the crossed planes of a flower, a lever's handle). */
function tilt(p: Vec, r: Json): Vec {
  if (!r || typeof r.angle !== 'number' || !['x', 'y', 'z'].includes(r.axis)) return p;
  const o: number[] = r.origin ?? [8, 8, 8], a = (r.angle * Math.PI) / 180, k = r.rescale ? 1 / Math.cos(a) : 1;
  const d = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const [i, j] = r.axis === 'x' ? [1, 2] : r.axis === 'y' ? [2, 0] : [0, 1];
  const out = [...d];
  out[i] = (d[i] * Math.cos(a) - d[j] * Math.sin(a)) * k;
  out[j] = (d[i] * Math.sin(a) + d[j] * Math.cos(a)) * k;
  return [out[0] + o[0], out[1] + o[1], out[2] + o[2]];
}

const bare = (id: string) => id.replace(/^minecraft:/, '');

/** Does a "when" clause of a multipart block state hold for these properties? */
function holds(when: Json, props: Record<string, string>): boolean {
  if (!when) return true;
  if (Array.isArray(when.OR)) return when.OR.some((w: Json) => holds(w, props));
  if (Array.isArray(when.AND)) return when.AND.every((w: Json) => holds(w, props));
  return Object.entries(when).every(([k, v]) => String(v).split('|').includes(props[k] ?? 'false'));
}
const fits = (key: string, props: Record<string, string>) => key === '' || key.split(',').every((pair) => { const [k, v] = pair.split('='); return props[k] === v; });
const one = (v: Json) => (Array.isArray(v) ? v[0] : v);

/** The faces of a block drawn from entity pictures, or undefined when the pictures are not there. */
function entityQuads(m: EntityModel, pictures: ReadonlySet<string>): Quad[] | undefined {
  if (!m.parts.every((p) => pictures.has(p.texture))) return undefined;
  const quads: Quad[] = [];
  for (const part of m.parts) {
    const to = part.from.map((v, i) => v + part.size[i]);
    const map = unfolded(part.at, part.unfold ?? (part.size.map(Math.round) as Vec), part.topFirst);
    for (const side of FACES) {
      let [u1, v1, u2, v2] = part.face ?? map[side];
      if (part.flipped && side !== 'up' && side !== 'down') [v1, v2] = [v2, v1];
      // A spin turns clockwise seen from above, the way the game counts a block's rotation.
      const points = corners(side, part.from, to).map((c) => turned(tilt(c, m.spin ? { axis: 'y', angle: -m.spin, origin: [8, 8, 8] } : undefined), m.x ?? 0, m.y ?? 0));
      const uv = [[u1, v1], [u1, v2], [u2, v2], [u2, v1]].flatMap(([u, v]) => [u / part.sheet[0], v / part.sheet[1]]);
      quads.push({ p: points.flatMap((p) => p.map((v) => v / 16)), uv, texture: part.texture, tinted: false, light: LIGHT[FACES.indexOf(turnedFace(side, m.x ?? 0, m.y ?? 0))], cull: -1, color: part.color });
    }
  }
  return quads;
}

/**
 * Where the entity pictures are missing (an older client, or signs and beds that have no model there),
 * these blocks get a plain stand-in of about the right size, wearing the planks or wool they go with.
 */
function standIn(name: string, props: Record<string, string>): Json | undefined {
  const slab = (from: number[], to: number[], texture: string, y = 0) => ({ y, model: { textures: { t: texture }, elements: [{ from, to, faces: Object.fromEntries(FACES.map((f) => [f, { texture: '#t' }])) }] } });
  const quarter: Record<string, number> = { north: 0, east: 90, south: 180, west: 270 };
  const turn = quarter[props.facing] ?? Math.round(Number(props.rotation ?? 0) / 4) * 90;
  if (/^(trapped_)?chest$|copper_chest$/.test(name)) return slab([1, 0, 1], [15, 14, 15], 'block/oak_planks', turn);
  if (name === 'ender_chest') return slab([1, 0, 1], [15, 14, 15], 'block/obsidian', turn);
  const wall = /^(\w+?)_wall_(hanging_)?sign$/.exec(name);
  if (wall) return slab([0, 4, 14], [16, 12, 16], `block/${wall[1]}_planks`, turn);
  const sign = /^(\w+?)_(hanging_)?sign$/.exec(name);
  if (sign) return slab([0, 7, 7], [16, 16, 9], `block/${sign[1]}_planks`, turn);
  const bed = /^(\w+)_bed$/.exec(name);
  if (bed) return slab([0, 0, 0], [16, 9, 16], `block/${bed[1]}_wool`, turn);
  const banner = /^(\w+?)_(wall_)?banner$/.exec(name);
  if (banner) return slab(banner[2] ? [1, 0, 14] : [1, 0, 7], banner[2] ? [15, 16, 16] : [15, 16, 9], `block/${banner[1]}_wool`, turn);
  return undefined;
}

export function shapeResolver(json: ReadonlyMap<string, Json>, pictures: ReadonlySet<string>): ShapeOf {
  /** A model's elements and texture slots, its parents filled in underneath it. */
  const model = (id: string) => {
    const textures: Record<string, string> = {};
    let elements: Json[] | undefined;
    for (let at: string | undefined = id, depth = 0; at && depth < 16; depth++) {
      const m = json.get(bare(at));
      if (!m) break;
      for (const [k, v] of Object.entries(m.textures ?? {})) {
        const value = typeof v === 'string' ? v : (v as { sprite?: unknown })?.sprite;
        if (!(k in textures) && typeof value === 'string') textures[k] = value;
      }
      elements ??= m.elements;
      at = m.parent;
    }
    return { textures, elements };
  };
  const picture = (slots: Record<string, string>, ref: unknown) => {
    let v = typeof ref === 'string' ? ref : undefined;
    for (let i = 0; v?.startsWith('#') && i < 16; i++) v = slots[v.slice(1)];
    return v && pictures.has(bare(v)) ? bare(v) : undefined;
  };
  const fullBox = (e: Json) => !e.rotation && e.from?.every((v: number) => v === 0) && e.to?.every((v: number) => v === 16);

  const work = (name: string, props: Record<string, string>): Shape | undefined => {
    const state = json.get(`state:${bare(name)}`);
    if (!state) return undefined;
    const entity = entityModel(bare(name), props);
    const drawn = entity && entityQuads(entity, pictures);
    if (drawn && !entity!.addToModel) return { cube: false, quads: drawn };
    let applied: Json[] = [];
    if (state.variants) {
      const found = Object.entries(state.variants).find(([k]) => fits(k, props));
      if (found) applied = [one(found[1])];
    } else if (Array.isArray(state.multipart)) {
      applied = state.multipart.filter((part: Json) => holds(part.when, props)).map((part: Json) => one(part.apply));
    }
    let parts = applied.filter((a) => a?.model).map((a) => ({ a, ...model(a.model) })).filter((m) => m.elements?.length);
    if (!parts.length) {
      const made = standIn(bare(name), props);
      if (!made) return undefined;
      parts = [{ a: { y: made.y }, textures: made.model.textures, elements: made.model.elements }];
    }
    // A single unturned model made only of full boxes (grass has two) is a cube.
    if (parts.length === 1 && !parts[0].a.x && !parts[0].a.y && parts[0].elements!.every(fullBox) && Object.keys(parts[0].elements![0].faces ?? {}).length === 6) return { cube: true };
    const quads: Quad[] = [];
    for (const { a, textures, elements } of parts) {
      const rx = Number(a.x) || 0, ry = Number(a.y) || 0;
      for (const e of elements!) {
        if (!Array.isArray(e.from) || !Array.isArray(e.to)) continue;
        for (const [side, f] of Object.entries(e.faces ?? {}) as Array<[Face, Json]>) {
          if (!FACES.includes(side)) continue;
          const texture = picture(textures, f.texture);
          if (!texture) continue;
          const points = corners(side, e.from, e.to).map((c) => turned(tilt(c, e.rotation), rx, ry));
          const out = turnedFace(side, rx, ry);
          const [u1, v1, u2, v2] = Array.isArray(f.uv) ? f.uv : (() => { const c = corners(side, e.from, e.to); const a0 = plainUv(side, c[0]), a2 = plainUv(side, c[2]); return [a0[0], a0[1], a2[0], a2[1]]; })();
          const given: Array<[number, number]> = [[u1, v1], [u1, v2], [u2, v2], [u2, v1]];
          const quarter = ((Number(f.rotation) || 0) / 90) & 3;
          // With uvlock the picture stays square to the world however the block is turned.
          const uv = points.flatMap((p, i) => (a.uvlock ? plainUv(out, p) : given[(i + quarter) % 4]).map((v) => v / 16));
          const cull = typeof f.cullface === 'string' && FACES.includes(f.cullface as Face) ? FACES.indexOf(turnedFace(f.cullface as Face, rx, ry)) : -1;
          const lit = e.shade === false || e.shade_direction_override === 'up' ? 1 : LIGHT[FACES.indexOf(out)];
          quads.push({ p: points.flatMap((p) => p.map((v) => v / 16)), uv, texture, tinted: typeof f.tintindex === 'number', light: lit, cull });
        }
      }
    }
    if (drawn) quads.push(...drawn);
    return quads.length ? { cube: false, quads } : undefined;
  };

  const known = new Map<string, Shape | undefined>();
  return (name, properties = {}) => {
    const key = `${name}|${Object.entries(properties).sort().map((p) => p.join('=')).join(',')}`;
    if (!known.has(key)) known.set(key, work(name, properties));
    return known.get(key);
  };
}
