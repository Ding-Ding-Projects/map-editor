// The blocks the game draws itself rather than from a model file: chests, shulker boxes, banners, heads,
// bells, conduits and decorated pots. Each is a few boxes wearing parts of an entity picture.

type Vec = [number, number, number];

/** One box. Sizes are in sixteenths of a block; picture positions in pixels of the picture. */
export interface Part {
  from: Vec;
  size: Vec;
  texture: string;
  /** Size of the picture the positions below are measured in. */
  sheet: [number, number];
  /** Top left of the box's unfolded faces on the picture. */
  at: [number, number];
  /** Pictures drawn upside down on their sides, as the chest pictures are. */
  flipped?: boolean;
  /** Pictures whose first top-or-bottom square is the top of the box. */
  topFirst?: boolean;
  /** Size to unfold with, where the box is drawn at another size than its picture. */
  unfold?: Vec;
  /** One picture rectangle for every side, in place of an unfolded box. */
  face?: [number, number, number, number];
  color?: [number, number, number];
}
export interface EntityModel {
  parts: Part[];
  /** Quarter turns that stand the model the way the block faces. */
  x?: number;
  y?: number;
  /** A free turn about the upright through the middle, in degrees, for heads and standing banners. */
  spin?: number;
  /** Keep the block's own model parts too (a bell hangs in a frame that has a model). */
  addToModel?: boolean;
}

/** The picture rectangle (left, top, right, bottom) of each side of an unfolded box. */
export function unfolded([u, v]: [number, number], [w, h, d]: Vec, topFirst = false) {
  const first: [number, number, number, number] = [u + d, v, u + d + w, v + d], second: [number, number, number, number] = [u + d + w, v, u + d + w + w, v + d];
  return {
    up: topFirst ? first : second,
    down: topFirst ? second : first,
    west: [u, v + d, u + d, v + d + h] as [number, number, number, number],
    north: [u + d, v + d, u + d + w, v + d + h] as [number, number, number, number],
    east: [u + d + w, v + d, u + d + w + d, v + d + h] as [number, number, number, number],
    south: [u + d + w + d, v + d, u + d + w + d + w, v + d + h] as [number, number, number, number],
  };
}

const DYES: Record<string, [number, number, number]> = {
  white: [249, 255, 254], orange: [249, 128, 29], magenta: [199, 78, 189], light_blue: [58, 179, 218], yellow: [254, 216, 61], lime: [128, 199, 31],
  pink: [243, 139, 170], gray: [71, 79, 82], light_gray: [157, 157, 151], cyan: [22, 156, 156], purple: [137, 50, 184], blue: [60, 68, 170],
  brown: [131, 84, 50], green: [94, 124, 22], red: [176, 46, 38], black: [29, 29, 33],
};
/** The turn that brings a model made facing south round to another direction. */
const FROM_SOUTH: Record<string, number> = { south: 0, west: 90, north: 180, east: 270 };

const HEADS: Record<string, [string, [number, number]]> = {
  skeleton: ['entity/skeleton/skeleton', [64, 32]], wither_skeleton: ['entity/skeleton/wither_skeleton', [64, 32]],
  zombie: ['entity/zombie/zombie', [64, 64]], creeper: ['entity/creeper/creeper', [64, 32]], player: ['entity/player/wide/steve', [64, 64]],
};

export function entityModel(name: string, props: Record<string, string>): EntityModel | undefined {
  const facing = FROM_SOUTH[props.facing] ?? 0;
  const chest = /^(?:waxed_)?(?:(exposed|weathered|oxidized)_)?(trapped_|ender_|copper_)?chest$/.exec(name);
  if (chest) {
    const [, age, kind] = chest;
    const base = kind === 'ender_' ? 'ender' : kind === 'trapped_' ? 'trapped' : kind === 'copper_' ? `copper${age ? `_${age}` : ''}` : 'normal';
    const half = kind === 'ender_' ? undefined : props.type === 'left' || props.type === 'right' ? props.type : undefined;
    const texture = `entity/chest/${base}${half ? `_${half}` : ''}`;
    const width = half ? 15 : 14, x = half === 'left' ? 0 : 1;
    const common = { texture, sheet: [64, 64] as [number, number], flipped: true };
    return {
      y: facing,
      parts: [
        { ...common, from: [x, 0, 1], size: [width, 10, 14], at: [0, 19] },
        { ...common, from: [x, 9, 1], size: [width, 5, 14], at: [0, 0] },
        { ...common, from: [half === 'left' ? 0 : half === 'right' ? 15 : 7, 7, 15], size: [half ? 1 : 2, 4, 1], at: [0, 0] },
      ],
    };
  }
  const shulker = /^(?:(\w+)_)?shulker_box$/.exec(name);
  if (shulker) {
    const texture = `entity/shulker/shulker${shulker[1] ? `_${shulker[1]}` : ''}`;
    const turn: Record<string, [number, number]> = { up: [0, 0], down: [180, 0], north: [90, 0], east: [90, 90], south: [90, 180], west: [90, 270] };
    const [x, y] = turn[props.facing] ?? [0, 0];
    return {
      x, y,
      parts: [
        // The base sits just inside the lid, and shows through the notch in the lid's sides.
        { texture, sheet: [64, 64], from: [0.05, 0, 0.05], size: [15.9, 8, 15.9], at: [0, 28], unfold: [16, 8, 16], topFirst: true },
        { texture, sheet: [64, 64], from: [0, 4, 0], size: [16, 12, 16], at: [0, 0], topFirst: true },
      ],
    };
  }
  const banner = /^(\w+?)_(wall_)?banner$/.exec(name);
  if (banner && DYES[banner[1]]) {
    const wall = Boolean(banner[2]), texture = 'entity/banner/banner_base', sheet: [number, number] = [64, 64];
    const flag: Part = { texture, sheet, from: wall ? [1.33, -13.5, 1.4] : [1.33, 1.6, 9], size: [13.34, 26.66, 0.67], at: [0, 0], unfold: [20, 40, 1], color: DYES[banner[1]] };
    const bar: Part = { texture, sheet, from: wall ? [1.33, 12.5, 0] : [1.33, 28.27, 7.33], size: [13.34, 1.33, 1.33], at: [0, 42], unfold: [20, 2, 2] };
    const pole: Part = { texture, sheet, from: [7.33, 0, 7.33], size: [1.33, 28.27, 1.33], at: [44, 0], unfold: [2, 42, 2] };
    return wall ? { y: facing, parts: [flag, bar] } : { spin: Number(props.rotation ?? 0) * 22.5, parts: [pole, bar, flag] };
  }
  const head = /^(\w+?)_(wall_)?(?:skull|head)$/.exec(name);
  if (head && HEADS[head[1]]) {
    const [texture, sheet] = HEADS[head[1]], wall = Boolean(head[2]);
    // The face is on the north square of the unfolded picture, so heads are turned half way round to look south.
    const part: Part = { texture, sheet, from: wall ? [4, 4, 8] : [4, 0, 4], size: [8, 8, 8], at: [0, 0], topFirst: true };
    return wall ? { y: (facing + 180) % 360, parts: [part] } : { spin: 180 + Number(props.rotation ?? 0) * 22.5, parts: [part] };
  }
  if (name === 'bell') {
    const texture = 'entity/bell/bell_body', sheet: [number, number] = [32, 32];
    return { addToModel: true, parts: [{ texture, sheet, from: [5, 6, 5], size: [6, 7, 6], at: [0, 0], topFirst: true }, { texture, sheet, from: [4, 4, 4], size: [8, 2, 8], at: [0, 13], topFirst: true }] };
  }
  if (name === 'conduit') return { parts: [{ texture: 'entity/conduit/base', sheet: [32, 16], from: [5, 5, 5], size: [6, 6, 6], at: [0, 0], topFirst: true }] };
  if (name === 'decorated_pot') {
    const side = 'entity/decorated_pot/decorated_pot_side', base = 'entity/decorated_pot/decorated_pot_base';
    return { y: facing, parts: [{ texture: side, sheet: [16, 16], from: [1, 0, 1], size: [14, 16, 14], at: [0, 0], face: [1, 0, 15, 16] }, { texture: base, sheet: [32, 32], from: [5, 16, 5], size: [6, 3, 6], at: [0, 0], topFirst: true }] };
  }
  return undefined;
}
