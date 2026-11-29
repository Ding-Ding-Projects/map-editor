import { describe, it, expect } from 'vitest';
import { entityModel, unfolded } from '../src/core/entity-models.js';
import { shapeResolver, type Quad, type Shape } from '../src/core/shapes.js';
import { packPictures, spanOf } from '../src/ui/atlas.js';

const states = ['skeleton_wall_skull', 'chest', 'waxed_exposed_copper_chest', 'red_shulker_box', 'blue_banner', 'white_wall_banner', 'skeleton_skull', 'bell', 'decorated_pot', 'conduit'];
const json = new Map<string, unknown>(states.map((n) => [`state:${n}`, { variants: { '': { model: n === 'bell' ? 'block/bell' : 'block/none' } } }]));
json.set('block/bell', { textures: { t: 'block/stone' }, elements: [{ from: [0, 13, 7], to: [16, 15, 9], faces: { up: { texture: '#t' } } }] });
const pictures = new Set(['block/stone', 'block/oak_planks', 'block/blue_wool', 'entity/chest/normal', 'entity/chest/normal_left', 'entity/chest/normal_right', 'entity/chest/copper_exposed', 'entity/shulker/shulker_red', 'entity/banner/banner_base', 'entity/skeleton/skeleton', 'entity/bell/bell_body', 'entity/decorated_pot/decorated_pot_side', 'entity/decorated_pot/decorated_pot_base', 'entity/conduit/base']);
const shapeOf = shapeResolver(json, pictures);
const quads = (s: Shape | undefined): Quad[] => (s && !s.cube ? s.quads : []);
const extent = (q: Quad[], axis: number) => { const v = q.flatMap((f) => [0, 1, 2, 3].map((i) => f.p[i * 3 + axis])); return [Math.min(...v), Math.max(...v)]; };

describe('blocks the game draws without a model', () => {
  it('draws every one of them from its own picture, with every picture position on the sheet', () => {
    for (const name of states) {
      const q = quads(shapeOf(`minecraft:${name}`, { facing: 'north' }));
      expect(q.length, name).toBeGreaterThanOrEqual(6);
      expect(q.every((f) => f.uv.every((v) => v >= 0 && v <= 1)), name).toBe(true);
      expect(q.some((f) => f.texture.startsWith('entity/')), name).toBe(true);
    }
  });

  it('turns a chest to face the right way and widens it into a double chest', () => {
    const south = quads(shapeOf('minecraft:chest', { facing: 'south', type: 'single' }));
    expect(extent(south, 2)[1]).toBe(1); // the latch sticks out to the south
    expect(extent(quads(shapeOf('minecraft:chest', { facing: 'north', type: 'single' })), 2)[0]).toBe(0);
    expect(extent(south, 0)).toEqual([1 / 16, 15 / 16]);
    const left = quads(shapeOf('minecraft:chest', { facing: 'south', type: 'left' }));
    expect(extent(left, 0)).toEqual([0, 15 / 16]);
    expect(left[0].texture).toBe('entity/chest/normal_left');
    expect(extent(quads(shapeOf('minecraft:chest', { facing: 'south', type: 'right' })), 0)).toEqual([1 / 16, 1]);
    expect(quads(shapeOf('minecraft:waxed_exposed_copper_chest', {}))[0].texture).toBe('entity/chest/copper_exposed');
  });

  it('dyes banners, turns heads clockwise and keeps the frame of a bell', () => {
    const banner = quads(shapeOf('minecraft:blue_banner', { rotation: '0' }));
    expect(banner.filter((f) => f.color)).toHaveLength(6);
    expect(extent(banner, 1)[1]).toBeGreaterThan(1.7);
    // The face looks south at rotation 0 and west a quarter turn later.
    const front = (rotation: string) => quads(shapeOf('minecraft:skeleton_skull', { rotation }))[5]; // the square that carries the face
    expect(extent([front('0')], 2)).toEqual([0.75, 0.75]);
    expect(extent([front('4')], 0).map((v) => Math.round(v * 100) / 100)).toEqual([0.25, 0.25]);
    const hung = quads(shapeOf('minecraft:skeleton_wall_skull', { facing: 'south' }))[5];
    expect(extent([hung], 2)).toEqual([0.5, 0.5]); // on the wall to the north, looking south
    expect(quads(shapeOf('minecraft:bell', {}))).toHaveLength(13);
  });

  it('falls back to a stand-in where an older client has no such picture', () => {
    const older = shapeResolver(json, new Set(['block/oak_planks']));
    const s = quads(older('minecraft:chest', { facing: 'east' }));
    expect(s).toHaveLength(6);
    expect(s[0].texture).toBe('block/oak_planks');
  });

  it('unfolds a box the way the pictures are laid out', () => {
    const m = unfolded([0, 19], [14, 10, 14]);
    expect(m.south).toEqual([42, 33, 56, 43]);
    expect(m.west).toEqual([0, 33, 14, 43]);
    expect(m.down).toEqual([14, 19, 28, 33]);
    expect(entityModel('stone', {})).toBeUndefined();
  });

  it('packs large pictures on their own multiples without overlap, keeping the first place white', () => {
    const spans = [1, 4, 1, 2, 4, 1, 2, ...new Array(40).fill(1)];
    const { columns, places } = packPictures(spans);
    const taken = new Set([0]);
    spans.forEach((s, i) => {
      const x = places[i] % columns, y = Math.floor(places[i] / columns);
      expect([x % s, y % s, x + s <= columns, y + s <= columns]).toEqual([0, 0, true, true]);
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) { const cell = (y + dy) * columns + x + dx; expect(taken.has(cell)).toBe(false); taken.add(cell); }
    });
    expect(spanOf('entity/chest/normal', 64)).toBe(4);
    expect(spanOf('block/stone', 64)).toBe(1);
  });
});
