import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, rm, readFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import yazl from 'yazl';
import { readTextures } from '../src/core/textures.js';
import { Textures } from '../src/server/textures.js';
import { createServer } from '../src/server/server.js';
import { meshChunk, packMesh, unpackMesh } from '../src/core/mesh.js';
import { instances, tint, INSTANCE_BYTES } from '../src/ui/atlas.js';

// A stand-in client file with the same layout as the game's; the pictures are placeholder bytes.
async function client(file: string) {
  const zip = new yazl.ZipFile();
  const add = (name: string, value: unknown) => zip.addBuffer(Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)), `assets/minecraft/${name}`);
  add('blockstates/grass_block.json', { variants: { 'snowy=true': { model: 'minecraft:block/snowy' }, 'snowy=false': [{ model: 'minecraft:block/grass_block' }] } });
  add('blockstates/stone.json', { variants: { '': { model: 'block/stone' } } });
  add('blockstates/broken.json', '{ not json');
  add('models/block/cube_all.json', { textures: { particle: '#all' } });
  add('models/block/stone.json', { parent: 'minecraft:block/cube_all', textures: { all: 'minecraft:block/stone' } });
  add('models/block/grass_block.json', { textures: { bottom: 'block/dirt', top: 'block/grass_block_top', side: 'block/grass_block_side' } });
  for (const t of ['stone', 'dirt', 'grass_block_top', 'grass_block_side', 'water_still']) add(`textures/block/${t}.png`, `png:${t}`);
  zip.end();
  await new Promise((resolve, reject) => zip.outputStream.pipe(createWriteStream(file)).on('close', () => resolve(undefined)).on('error', reject));
}
const temp = () => mkdtemp(path.join(os.tmpdir(), 'me-tex-'));

describe('block textures', () => {
  it('reads the top, side and bottom of each block through its model and parents', async () => {
    const dir = await temp();
    try {
      await client(path.join(dir, 'c.jar'));
      const t = await readTextures(path.join(dir, 'c.jar'));
      expect(t.blocks.grass_block).toEqual(['block/grass_block_top', 'block/grass_block_side', 'block/dirt']);
      expect(t.blocks.stone).toEqual(['block/stone', 'block/stone', 'block/stone']);
      expect(t.blocks.water).toEqual(['block/water_still', 'block/water_still', 'block/water_still']);
      expect(t.blocks.broken).toBeUndefined();
      expect(Buffer.from(t.textures['block/dirt'], 'base64').toString()).toBe('png:dirt');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('finds an installed version, and says so when there is none', async () => {
    const dir = await temp();
    try {
      const versions = path.join(dir, 'versions');
      await mkdir(path.join(versions, '1.0'), { recursive: true });
      expect(await new Textures(path.join(dir, 'data'), [versions]).get()).toEqual({ available: false });
      await client(path.join(versions, '1.0', '1.0.jar'));
      expect(await new Textures(path.join(dir, 'data'), [versions]).get()).toMatchObject({ available: true, source: '1.0.jar' });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('downloads only after acceptance, only from Mojang, and keeps only a file that matches its checksum', async () => {
    const dir = await temp();
    await client(path.join(dir, 'c.jar'));
    const jar = await readFile(path.join(dir, 'c.jar'));
    let sha1 = 'wrong', host = 'piston-data.mojang.com';
    const asked: string[] = [];
    const fake = (async (url: string) => {
      asked.push(url);
      if (url.endsWith('version_manifest_v2.json')) return Response.json({ latest: { release: '9.9' }, versions: [{ id: '9.9', url: 'https://piston-meta.mojang.com/9.9.json' }] });
      if (url.endsWith('9.9.json')) return Response.json({ downloads: { client: { url: `https://${host}/client.jar`, sha1, size: jar.length } } });
      return new Response(new Uint8Array(jar));
    }) as typeof fetch;
    const key = 'k'.repeat(43);
    const server = await createServer({ host: '127.0.0.1', port: 0, dataDir: path.join(dir, 'data'), worldRoots: [dir], localOwner: { key }, textureSources: [], fetchImpl: fake });
    const call = (p: string, body?: unknown) => fetch(`http://127.0.0.1:${server.port}${p}`, { method: body ? 'POST' : 'GET', headers: { cookie: `me_session=${key}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    try {
      expect((await (await call('/api/textures')).json()).available).toBe(false);
      expect((await call('/api/textures/download', {})).status).toBe(400);
      expect((await call('/api/textures/download', { acceptEula: 'yes' })).status).toBe(400);
      expect(asked).toEqual([]);
      expect((await call('/api/textures/download', { acceptEula: true })).status).toBe(502);
      expect((await (await call('/api/textures')).json()).available).toBe(false);
      sha1 = createHash('sha1').update(jar).digest('hex'); host = 'example.com';
      expect((await call('/api/textures/download', { acceptEula: true })).status).toBe(502);
      expect(asked.some((u) => u.includes('example.com'))).toBe(false);
      host = 'piston-data.mojang.com';
      expect((await call('/api/textures/download', { acceptEula: true })).status).toBe(200);
      expect(await (await call('/api/textures')).json()).toMatchObject({ available: true, source: '9.9.jar' });
    } finally { await server.close(); await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } // the activity record may still be writing
  });

  it('picks the picture of each face and colours grass, with the flat colour where there is no picture', () => {
    const at = (x: number, y: number, z: number) => (y === 70 && z === 0 && x === 0 ? 'minecraft:grass_block' : y === 70 && z === 0 && x === 5 ? 'minecraft:stone' : 'minecraft:air');
    const mesh = meshChunk({ getBlock: (x, y, z) => ({ name: at(x, y, z) }), top: (x, z) => (z === 0 && (x === 0 || x === 5) ? { y: 70 } : undefined) });
    expect(unpackMesh(packMesh(mesh))).toMatchObject({ names: mesh.names, faces: mesh.faces });
    const out = instances(mesh, { image: null as never, columns: 4, blocks: new Map([['grass_block', [1, 2, 3]]]) });
    expect(out.length).toBe(12 * INSTANCE_BYTES);
    const faces = Array.from({ length: 12 }, (_, i) => out.subarray(i * INSTANCE_BYTES, (i + 1) * INSTANCE_BYTES));
    const grass = faces.filter((f) => f[0] === 0), stone = faces.filter((f) => f[0] === 5);
    expect(grass.map((f) => f[8])).toEqual([2, 2, 1, 3, 2, 2]);
    expect([...grass[2].subarray(5, 8)]).toEqual(tint('grass_block', 2));
    expect([...grass[0].subarray(5, 8)]).toEqual([255, 255, 255]);
    expect(stone.every((f) => f[8] === 0 && f[5] < 255)).toBe(true);
  });
});
