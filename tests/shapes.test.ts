import { describe, it, expect } from 'vitest';
import { shapeResolver, type Quad, type Shape } from '../src/core/shapes.js';
import { meshChunk, packMesh, unpackMesh, FACE_BYTES, type MeshChunk } from '../src/core/mesh.js';
import { shapedCorners, CORNER_FLOATS } from '../src/ui/atlas.js';

const all = (names: string[], extra: Record<string, unknown> = {}) => Object.fromEntries(names.map((n) => [n, { texture: '#t', cullface: n, ...extra }]));
const SIDES = ['down', 'up', 'north', 'south', 'west', 'east'];
const box = (from: number[], to: number[]) => ({ from, to, faces: all(SIDES) });
const json = new Map<string, unknown>([
  ['state:stone', { variants: { '': [{ model: 'minecraft:block/cube' }] } }],
  ['block/cube', { textures: { t: 'block/stone' }, elements: [box([0, 0, 0], [16, 16, 16])] }],
  ['state:step', { variants: { 'facing=east': { model: 'block/step' }, 'facing=south': { model: 'block/step', y: 90 }, 'facing=up': { model: 'block/step', x: 270 } } }],
  ['block/step', { textures: { t: 'block/stone' }, elements: [box([8, 0, 0], [16, 8, 16])] }],
  ['state:fence', { multipart: [{ apply: { model: 'block/post' } }, { when: { north: 'true' }, apply: { model: 'block/arm' } }, { when: { OR: [{ east: 'low|tall' }] }, apply: { model: 'block/arm', y: 90 } }] }],
  ['block/post', { textures: { t: 'block/stone' }, elements: [box([6, 0, 6], [10, 16, 10])] }],
  ['block/arm', { parent: 'block/post', elements: [box([7, 6, 0], [9, 9, 9])] }],
  ['state:flower', { variants: { '': { model: 'block/flower' } } }],
  ['block/flower', { textures: { t: 'block/flower' }, elements: [{ from: [0.8, 0, 8], to: [15.2, 16, 8], shade_direction_override: 'up', rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, faces: { north: { texture: '#t' }, south: { texture: '#t' } } }] }],
]);
const shapeOf = shapeResolver(json, new Set(['block/stone', 'block/flower']));
const quadsOf = (s: Shape | undefined): Quad[] => (s && !s.cube ? s.quads : []);
const extent = (quads: Quad[], axis: number) => { const v = quads.flatMap((q) => [0, 1, 2, 3].map((i) => q.p[i * 3 + axis])); return [Math.min(...v), Math.max(...v)]; };

describe('block shapes', () => {
  it('keeps full boxes as quick cubes and gives nothing for unknown blocks', () => {
    expect(shapeOf('minecraft:stone')).toEqual({ cube: true });
    expect(shapeOf('minecraft:unknown')).toBeUndefined();
  });

  it('turns a model the way the block state says, culling sides along with it', () => {
    const east = quadsOf(shapeOf('minecraft:step', { facing: 'east' }));
    expect(extent(east, 0)).toEqual([0.5, 1]);
    expect(extent(east, 1)).toEqual([0, 0.5]);
    const south = quadsOf(shapeOf('minecraft:step', { facing: 'south' }));
    expect(extent(south, 2)).toEqual([0.5, 1]);
    expect(extent(south, 0)).toEqual([0, 1]);
    // The side that faced east, and is hidden by an eastern neighbour, now faces south.
    expect(south[SIDES.indexOf('east')].cull).toBe(4);
    // x 270 stands a model on its back, as for a block facing up: the underside turns to look north.
    const up = quadsOf(shapeOf('minecraft:step', { facing: 'up' }));
    expect(up[SIDES.indexOf('down')].cull).toBe(5);
  });

  it('adds the parts of a multipart block whose conditions hold', () => {
    expect(quadsOf(shapeOf('minecraft:fence', { north: 'false', east: 'false' }))).toHaveLength(6);
    expect(quadsOf(shapeOf('minecraft:fence', { north: 'true', east: 'false' }))).toHaveLength(12);
    const both = quadsOf(shapeOf('minecraft:fence', { north: 'true', east: 'tall' }));
    expect(both).toHaveLength(18);
    expect(extent(both.slice(12), 0)[1]).toBe(1);
  });

  it('crosses the planes of a flower and lights them fully', () => {
    const q = quadsOf(shapeOf('minecraft:flower'));
    expect(q).toHaveLength(2);
    const [lowX, highX] = extent(q, 0), [lowZ, highZ] = extent(q, 2);
    expect(lowX).toBeCloseTo(0.05); expect(highX).toBeCloseTo(0.95);
    expect(lowZ).toBeCloseTo(0.05); expect(highZ).toBeCloseTo(0.95);
    expect(q.every((f) => f.light === 1 && f.cull === -1)).toBe(true);
  });

  it('shows the cube under a shaped block and hides shaped sides pressed against cubes', () => {
    const blocks: Record<string, { name: string; properties?: Record<string, string> }> = {
      '3,70,5': { name: 'minecraft:stone' }, '3,71,5': { name: 'minecraft:step', properties: { facing: 'east' } },
    };
    const chunk: MeshChunk = { getBlock: (x, y, z) => blocks[`${x},${y},${z}`] ?? { name: 'minecraft:air' }, top: (x, z) => (x === 3 && z === 5 ? { y: 71 } : undefined) };
    const mesh = meshChunk(chunk, [], shapeOf);
    expect(mesh.faces.length / FACE_BYTES).toBe(6); // the stone keeps its top: the step above does not cover it
    expect(mesh.placed!.length / FACE_BYTES).toBe(1);
    expect(mesh.placed![4]).toBe(1 << 3);
    expect(meshChunk(chunk).faces.length / FACE_BYTES).toBe(10); // without shapes both are cubes
    const back = unpackMesh(packMesh(mesh));
    expect(back.placed).toEqual(mesh.placed);
    expect(back.faces).toEqual(mesh.faces);
    const corners = shapedCorners(back, { image: null as never, columns: 2, blocks: new Map(), numbers: new Map([['block/stone', 1]]) });
    expect(corners.length / CORNER_FLOATS).toBe(5 * 6); // the underside rests on stone and is left out
    expect(corners[1]).toBeGreaterThanOrEqual(71);
  });
});
