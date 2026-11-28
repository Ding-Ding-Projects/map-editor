import { describe, expect, it } from 'vitest';
import { meshChunk, FACE_BYTES, type MeshChunk } from '../src/core/mesh.js';
import { forward, moved, turned, viewProjection, type Camera } from '../src/ui/fly3d.js';

/** A chunk holding just the listed blocks, as "x,y,z" -> name. */
function chunkOf(blocks: Record<string, string>): MeshChunk {
  return {
    getBlock: (x, y, z) => ({ name: blocks[`${x},${y},${z}`] ?? 'minecraft:air' }),
    top: (x, z) => {
      const ys = Object.keys(blocks).map((k) => k.split(',').map(Number)).filter((p) => p[0] === x && p[2] === z).map((p) => p[1]);
      return ys.length ? { y: Math.max(...ys) } : undefined;
    },
  };
}
const faces = ({ faces: data }: { faces: Uint8Array }) => Array.from({ length: data.length / FACE_BYTES }, (_, i) => {
  const [x, z, low, high, dir] = data.subarray(i * FACE_BYTES, i * FACE_BYTES + 5);
  return { x, y: low + high * 256 - 64, z, dir };
});

describe('chunk faces for the fly view', () => {
  it('shows all six sides of a lone block, at its place', () => {
    const f = faces(meshChunk(chunkOf({ '3,200,5': 'minecraft:stone' })));
    expect(f.map((x) => x.dir)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(f[0]).toMatchObject({ x: 3, y: 200, z: 5 });
  });

  it('leaves out the sides two solid blocks press together', () => {
    const f = faces(meshChunk(chunkOf({ '3,70,5': 'minecraft:stone', '4,70,5': 'minecraft:dirt' })));
    expect(f).toHaveLength(10);
  });

  it('keeps the side of a solid block seen through water, but not water against water', () => {
    const f = faces(meshChunk(chunkOf({ '3,70,5': 'minecraft:stone', '4,70,5': 'minecraft:water', '5,70,5': 'minecraft:water' })));
    expect(f.filter((x) => x.x === 3 && x.dir === 0)).toHaveLength(1);
    expect(f.filter((x) => x.x === 4 && x.dir === 0)).toHaveLength(0);
    expect(f.filter((x) => x.x === 4 && x.dir === 1)).toHaveLength(0);
  });

  it('hides a side buried against the neighbouring chunk', () => {
    const here = chunkOf({ '15,70,5': 'minecraft:stone' });
    const east = chunkOf({ '0,70,5': 'minecraft:stone' });
    expect(faces(meshChunk(here, [undefined, east])).map((x) => x.dir)).toEqual([1, 2, 3, 4, 5]);
    expect(faces(meshChunk(here))).toHaveLength(6);
  });

  it('never draws the underside of the world, and gives nothing for empty chunks', () => {
    expect(faces(meshChunk(chunkOf({ '0,-64,0': 'minecraft:bedrock' }))).map((x) => x.dir)).not.toContain(3);
    expect(meshChunk(chunkOf({})).faces).toHaveLength(0);
  });
});

describe('fly camera', () => {
  const at: Camera = { x: 0, y: 80, z: 0, yaw: 0, pitch: -0.5, speed: 10 };

  it('moves level with the ground whatever the pitch, and straight up and down', () => {
    expect(moved(at, new Set(['KeyW']), 1)).toMatchObject({ x: expect.closeTo(0), y: 80, z: expect.closeTo(10) });
    expect(moved(at, new Set(['KeyD']), 1).x).toBeCloseTo(-10); // facing south, right is west
    expect(moved(at, new Set(['Space']), 1).y).toBe(90);
    expect(moved(at, new Set(['ShiftLeft']), 1).y).toBe(70);
    const both = moved(at, new Set(['KeyW', 'KeyA']), 1);
    expect(Math.hypot(both.x, both.z)).toBeCloseTo(10);
  });

  it('turns towards the drag and stops short of straight up or down', () => {
    expect(forward(turned(at, 100, 0).yaw, 0)[0]).toBeLessThan(0);
    expect(turned(at, 0, -10_000).pitch).toBeLessThan(Math.PI / 2);
  });

  it('puts a point straight ahead in the middle of the screen', () => {
    const m = viewProjection(0.7, -0.3, 1.5), f = forward(0.7, -0.3), p = f.map((v) => v * 20);
    const clip = [0, 1, 3].map((row) => m[row] * p[0] + m[row + 4] * p[1] + m[row + 8] * p[2] + m[row + 12]);
    expect(clip[0] / clip[2]).toBeCloseTo(0);
    expect(clip[1] / clip[2]).toBeCloseTo(0);
    expect(clip[2]).toBeCloseTo(20);
  });
});
