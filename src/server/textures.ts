// Where the block textures come from: a file the owner points at, a Minecraft version already installed,
// or the official client downloaded from Mojang after the person accepts the Minecraft EULA.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readTextures, isResourcePack, type BlockTextures } from '../core/textures.js';
import type { ShapeOf } from '../core/shapes.js';

export const EULA_URL = 'https://www.minecraft.net/en-us/eula';
const MANIFEST = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const HOSTS = new Set(['piston-meta.mojang.com', 'piston-data.mojang.com', 'launchermeta.mojang.com', 'launcher.mojang.com']);
const MAX_CLIENT = 200 * 1024 * 1024;

export interface TextureAnswer extends Partial<BlockTextures> { available: boolean; source?: string; pack?: boolean }

export class Textures {
  private cached?: { key: string; answer: TextureAnswer; shapeOf?: ShapeOf };
  constructor(private dataDir: string, private installed: string[], private fetchImpl: typeof fetch = fetch) {}

  private dir() { return path.join(this.dataDir, 'textures'); }

  /** The newest client file in a folder laid out like .minecraft/versions, or the file itself. */
  private async find(): Promise<string | undefined> {
    const found: Array<{ file: string; when: number }> = [];
    const add = async (file: string) => { const st = await fs.stat(file).catch(() => undefined); if (st?.isFile()) found.push({ file, when: st.mtimeMs }); };
    for (const root of [this.dir(), ...this.installed]) {
      if (/\.(jar|zip)$/i.test(root)) await add(root);
      else for (const e of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
        if (e.isDirectory()) await add(path.join(root, e.name, `${e.name}.jar`));
        else if (/\.(jar|zip)$/i.test(e.name)) await add(path.join(root, e.name));
      }
      // The first place that has anything wins: downloaded, then the owner's own, in order.
      if (found.length) return found.sort((a, b) => b.when - a.when)[0].file;
    }
    return undefined;
  }

  private async read() {
    const file = await this.find();
    if (!file) return undefined;
    const packed = await fs.stat(this.packFile()).catch(() => undefined);
    const key = `${file}|${packed?.mtimeMs ?? ''}|${packed?.size ?? ''}`;
    if (this.cached?.key !== key) {
      const { shapeOf, ...t } = await readTextures(file, packed ? this.packFile() : undefined);
      this.cached = Object.keys(t.blocks).length ? { key, answer: { available: true, source: path.basename(file), pack: Boolean(packed), ...t }, shapeOf } : { key, answer: { available: false } };
    }
    return this.cached;
  }

  /** Kept beside the textures folder, so it is never mistaken for a client file. */
  private packFile() { return path.join(this.dataDir, 'resourcepack.zip'); }

  /** Use a resource pack from now on; the file is moved into the app's data folder. */
  async usePack(upload: string): Promise<void> {
    if (!await isResourcePack(upload).catch(() => false)) throw new Error('That is not a Java Edition resource pack with block textures or models.');
    await fs.rename(upload, this.packFile());
  }

  async removePack(): Promise<void> { await fs.rm(this.packFile(), { force: true }); }

  async get(): Promise<TextureAnswer> { return (await this.read())?.answer ?? { available: false }; }

  /** How each block is shaped; undefined until there is a client file to read it from. */
  async shapes(): Promise<ShapeOf | undefined> { return (await this.read())?.shapeOf; }

  private async official(url: string) {
    const u = new URL(url);
    if (u.protocol !== 'https:' || !HOSTS.has(u.hostname)) throw new Error('The download address is not one of Mojang’s.');
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`Mojang’s server answered ${res.status}.`);
    return res;
  }

  /** Fetch the newest release client and keep it only if its size and checksum match what Mojang lists. */
  async download(): Promise<{ version: string; bytes: number }> {
    const manifest = await (await this.official(MANIFEST)).json() as { latest: { release: string }; versions: Array<{ id: string; url: string }> };
    const version = manifest.latest.release;
    const entry = manifest.versions.find((v) => v.id === version);
    if (!entry || !/^[0-9A-Za-z._-]{1,40}$/.test(version)) throw new Error('Mojang’s version list could not be read.');
    const info = await (await this.official(entry.url)).json() as { downloads: { client: { url: string; sha1: string; size: number } } };
    const { url, sha1, size } = info.downloads.client;
    if (!(size > 0 && size <= MAX_CLIENT)) throw new Error('The client file has an unexpected size.');
    const data = Buffer.from(await (await this.official(url)).arrayBuffer());
    if (data.length !== size || createHash('sha1').update(data).digest('hex') !== sha1) throw new Error('The download did not match its checksum; nothing was kept.');
    await fs.mkdir(this.dir(), { recursive: true });
    const part = path.join(this.dir(), `${version}.part`);
    await fs.writeFile(part, data);
    await fs.rename(part, path.join(this.dir(), `${version}.jar`));
    return { version, bytes: size };
  }
}
