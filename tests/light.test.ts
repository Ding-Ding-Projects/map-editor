import { describe, it, expect } from 'vitest';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import yazl from 'yazl';
import { meshChunk, packMesh, unpackMesh, FACE_BYTES, type MeshChunk } from '../src/core/mesh.js';
import { Chunk } from '../src/core/chunk.js';
import { nbt, TagType, getList, getNumber, type CompoundTag } from '../src/core/nbt.js';
import { shapeResolver } from '../src/core/shapes.js';
import { Textures } from '../src/server/textures.js';
import { instances, INSTANCE_BYTES } from '../src/ui/atlas.js';
import { biomeColours } from '../src/ui/biomes.js';

const flat = (blocks: Record<string, string>, extra: Partial<MeshChunk> = {}): MeshChunk => ({
  getBlock: (x, y, z) => ({ name: blocks[`${x},${y},${z}`] ?? 'minecraft:air' }),
  top: (x, z) => { const ys = Object.keys(blocks).map((k) => k.split(',').map(Number)).filter((p) => p[0] === x && p[2] === z).map((p) => p[1]); return ys.length ? { y: Math.max(...ys) } : undefined; },
  ...extra,
});
const faceList = (data: Uint8Array) => Array.from({ length: data.length / FACE_BYTES }, (_, i) => data.subarray(i * FACE_BYTES, (i + 1) * FACE_BYTES));

describe('light in the fly view', () => {
  it('dims what has a solid block above it where no light is saved', () => {
    const faces = faceList(meshChunk(flat({ '3,60,3': 'minecraft:stone', '3,63,3': 'minecraft:stone' })).faces);
    const topOf = (y: number) => faces.find((f) => f[2] + f[3] * 256 - 64 === y && f[4] === 2)![7];
    expect(topOf(63)).toBe(255);
    expect(topOf(60)).toBeLessThan(200);
  });

  it('uses saved light, and ignores it once the chunk has been edited', () => {
    const lit = meshChunk(flat({ '3,60,3': 'minecraft:stone' }, { getLight: () => 0 }));
    expect(faceList(lit.faces)[0][7]).toBe(Math.round(255 * 0.3));
    const written = Chunk.createEmpty(0, 0).toNbt();
    const root = written.tag as CompoundTag;
    const section = getList(root, 'sections')!.find((t) => getNumber(t, 'Y') === 0) as CompoundTag;
    // Two blocks to a byte, the first in the low half: 15, then 4.
    const light = new Int8Array(2048); light[0] = 0x4f;
    section.value.set('SkyLight', { type: TagType.ByteArray, value: light });
    root.value.set('isLightOn', nbt.byte(1));
    const read = Chunk.fromNbt(0, 0, written);
    expect(read.getLight(0, 0, 0)).toBe(15);
    expect(read.getLight(1, 0, 0)).toBe(4);
    root.value.set('isLightOn', nbt.byte(0));
    expect(read.getLight(0, 0, 0)).toBeUndefined();
  });

  it('colours grass by its biome and keeps water apart for the see-through pass', () => {
    const mesh = unpackMesh(packMesh(meshChunk(flat({ '0,70,0': 'minecraft:grass_block', '5,70,0': 'minecraft:water' }, { getBiome: () => 'minecraft:swamp' }))));
    const atlas = { image: null as never, columns: 4, blocks: new Map<string, [number, number, number]>([['grass_block', [1, 2, 3]], ['water', [4, 4, 4]]]) };
    const solid = instances(mesh, atlas, 'solid'), water = instances(mesh, atlas, 'water');
    expect(solid.length).toBe(6 * INSTANCE_BYTES);
    expect(water.length).toBe(6 * INSTANCE_BYTES);
    expect(instances(mesh, atlas).length).toBe(12 * INSTANCE_BYTES);
    const top = Array.from({ length: 6 }, (_, i) => solid.subarray(i * INSTANCE_BYTES, (i + 1) * INSTANCE_BYTES)).find((f) => f[4] === 2)!;
    expect([...top.subarray(5, 8)]).toEqual(biomeColours('minecraft:swamp').grass);
    expect(biomeColours('minecraft:snowy_taiga')).not.toEqual(biomeColours('minecraft:taiga'));
    expect(biomeColours('modded:unheard_of')).toEqual(biomeColours());
  });
});

describe('stand-ins and resource packs', () => {
  it('gives chests, signs and beds a shape of their own', () => {
    const shapeOf = shapeResolver(new Map(['chest', 'oak_wall_sign', 'red_bed'].map((n) => [`state:${n}`, { variants: { '': { model: 'block/none' } } }])), new Set(['block/oak_planks', 'block/red_wool']));
    for (const [name, props] of [['chest', { facing: 'east' }], ['oak_wall_sign', { facing: 'south' }], ['red_bed', { facing: 'north' }]] as const) {
      const s = shapeOf(`minecraft:${name}`, props);
      expect(s && !s.cube && s.quads.length, name).toBe(6);
    }
  });

  it('lays a resource pack over the client files and takes it away again', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'me-pack-'));
    const zipUp = async (file: string, files: Record<string, string>) => {
      const zip = new yazl.ZipFile();
      for (const [n, v] of Object.entries(files)) zip.addBuffer(Buffer.from(v), n);
      zip.end();
      await new Promise((resolve, reject) => zip.outputStream.pipe(createWriteStream(file)).on('close', () => resolve(undefined)).on('error', reject));
    };
    try {
      const jar = path.join(dir, 'c.jar');
      await zipUp(jar, { 'assets/minecraft/blockstates/stone.json': '{"variants":{"":{"model":"block/stone"}}}', 'assets/minecraft/models/block/stone.json': '{"textures":{"all":"block/stone"}}', 'assets/minecraft/textures/block/stone.png': 'plain' });
      const textures = new Textures(path.join(dir, 'data'), [jar]);
      const picture = async () => Buffer.from((await textures.get()).textures!['block/stone'], 'base64').toString();
      expect(await picture()).toBe('plain');
      await zipUp(path.join(dir, 'bad.zip'), { 'readme.txt': 'no' });
      await expect(textures.usePack(path.join(dir, 'bad.zip'))).rejects.toThrow(/resource pack/);
      const data = path.join(dir, 'data'); await import('node:fs/promises').then((f) => f.mkdir(data, { recursive: true }));
      await zipUp(path.join(dir, 'pack.zip'), { 'assets/minecraft/textures/block/stone.png': 'fancy' });
      await textures.usePack(path.join(dir, 'pack.zip'));
      expect(await picture()).toBe('fancy');
      expect((await textures.get()).pack).toBe(true);
      expect(await readdir(data)).toContain('resourcepack.zip');
      await textures.removePack();
      expect(await picture()).toBe('plain');
    } finally { await rm(dir, { recursive: true, force: true }); }
  });
});
