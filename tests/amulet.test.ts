import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { raycast } from '../src/core/raycast.js';
import { createWorld, World } from '../src/core/world.js';
import { createServer } from '../src/server/server.js';
import { rayThrough, orthographic, type Camera } from '../src/ui/fly3d.js';
import { chunksTouched } from '../src/ui/amulet.js';

const only = (...at: number[][]) => async (x: number, y: number, z: number) => (at.some((p) => p[0] === x && p[1] === y && p[2] === z) ? 'minecraft:stone' : 'minecraft:air');

describe('line of sight', () => {
  it('finds the nearest block, in any direction, within reach', async () => {
    expect(await raycast(only([5, 0, 0], [8, 0, 0]), [0.5, 0.5, 0.5], [1, 0, 0], 20)).toMatchObject({ x: 5, y: 0, z: 0, block: 'minecraft:stone' });
    expect(await raycast(only([-4, 10, -4]), [0.5, 10.5, 0.5], [-1, 0, -1], 20)).toMatchObject({ x: -4, z: -4 });
    expect(await raycast(only([0, -7, 0]), [0.5, 0.5, 0.5], [0, -1, 0], 20)).toMatchObject({ y: -7 });
    expect(await raycast(only([5, 0, 0]), [0.5, 0.5, 0.5], [1, 0, 0], 3)).toBeUndefined();
    expect(await raycast(only([0, 0, 0]), [0.5, 0.5, 0.5], [0, 0, 0], 3)).toBeUndefined();
  });

  const camera: Camera = { x: 0, y: 80, z: 0, yaw: 0, pitch: -0.5, speed: 10, zoom: 40 };
  it('goes straight ahead through the middle of the view and leans toward the pointer', () => {
    const middle = rayThrough(camera, 400, 300, 800, 600, 'perspective');
    expect(middle.origin).toEqual([0, 80, 0]);
    expect(middle.direction[0]).toBeCloseTo(0); expect(middle.direction[2]).toBeCloseTo(Math.cos(-0.5));
    expect(rayThrough(camera, 800, 300, 800, 600, 'perspective').direction[0]).toBeLessThan(0); // facing south, right is west
  });

  it('keeps every line parallel without perspective, matching the picture', () => {
    const edge = rayThrough(camera, 800, 300, 800, 600, 'orthographic'), middle = rayThrough(camera, 400, 300, 800, 600, 'orthographic');
    expect(edge.direction).toEqual(middle.direction);
    const m = orthographic(camera.yaw, camera.pitch, 800 / 600, 40);
    const p = edge.origin.map((v, i) => v - [camera.x, camera.y, camera.z][i] + edge.direction[i] * 200);
    expect(m[0] * p[0] + m[4] * p[1] + m[8] * p[2]).toBeCloseTo(1); // the right edge of the screen
  });

  it('counts the chunks a box touches', () => {
    expect(chunksTouched({ x1: 0, y1: 0, z1: 0, x2: 15, y2: 1, z2: 15 })).toBe(1);
    expect(chunksTouched({ x1: 16, y1: 0, z1: -1, x2: -1, y2: 1, z2: 0 })).toBe(6);
  });
});

describe('picking and chunk deletion on a server', () => {
  it('names the block pointed at, deletes whole chunks, and can undo it', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'me-amulet-'));
    const worldDir = path.join(dir, 'w'); await mkdir(worldDir); await createWorld(worldDir, 'Pick');
    const w = await World.open(worldDir);
    for (const cx of [0, 1]) { const c = (await w.chunk('overworld', cx, 0, true))!; c.setBlock(2, 60, 2, { name: 'minecraft:gold_block' }); await w.setBlock('overworld', cx * 16 + 2, 60, 2, { name: 'minecraft:gold_block' }); }
    await w.save();
    const key = 'k'.repeat(43);
    const server = await createServer({ host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), worldRoots: [dir], localOwner: { key } });
    const call = (p: string, body?: unknown) => fetch(`http://127.0.0.1:${server.port}${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `me_session=${key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const look = async (x: number) => (await (await call(`/api/raycast?dim=overworld&x=${x}&y=80.5&z=2.5&dx=0&dy=-1&dz=0&reach=64`)).json()).hit;
    try {
      expect((await call('/api/worlds/open', { path: worldDir })).status).toBe(200);
      expect(await look(2.5)).toMatchObject({ x: 2, y: 60, z: 2, block: 'minecraft:gold_block' });
      expect((await call('/api/raycast?dim=overworld&x=a&y=0&z=0&dx=0&dy=1&dz=0&reach=5')).status).toBe(400);
      const box = { x1: 0, y1: 0, z1: 0, x2: 3, y2: 70, z2: 3 };
      expect(await (await call('/api/chunks/delete', { dimension: 'overworld', box })).json()).toMatchObject({ deleted: 1 });
      expect(await look(2.5)).toBeNull();
      expect(await look(18.5)).toMatchObject({ x: 18 });
      expect(await (await call('/api/chunks/delete', { dimension: 'overworld', box })).json()).toMatchObject({ deleted: 0 });
      expect((await call('/api/chunks/delete', { dimension: 'overworld', box: { ...box, x2: 20000, z2: 20000 } })).status).toBe(400);
      expect((await call('/api/history/undo', {})).status).toBe(200);
      expect(await look(2.5)).toMatchObject({ block: 'minecraft:gold_block' });
    } finally { await server.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
  });
});
