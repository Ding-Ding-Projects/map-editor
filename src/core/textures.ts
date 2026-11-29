// Block textures, read from a Minecraft Java client file (or resource pack) that is already on this
// computer. Nothing of Mojang's is stored in this project.
import yauzl from 'yauzl';
import { shapeResolver, type ShapeOf } from './shapes.js';

/** True when a zip file holds anything a resource pack could change here. */
export async function isResourcePack(file: string): Promise<boolean> {
  return (await entries(file, (n) => BLOCKSTATE.test(n) || MODEL.test(n) || TEXTURE.test(n))).size > 0;
}

export interface BlockTextures {
  /** Block name without "minecraft:" to the textures of its top, sides and bottom. */
  blocks: Record<string, [string, string, string]>;
  /** Texture name to PNG as base64. */
  textures: Record<string, string>;
}

const BLOCKSTATE = /^assets\/minecraft\/blockstates\/([a-z0-9_]+)\.json$/;
const MODEL = /^assets\/minecraft\/models\/(block\/[a-z0-9_/]+)\.json$/;
// Block pictures, and just the entity pictures of the blocks the game draws without a model.
const TEXTURE = /^assets\/minecraft\/textures\/(block\/[a-z0-9_/]+|entity\/(?:chest\/[a-z_]+|shulker\/shulker[a-z_]*|banner\/banner_base|skeleton\/(?:wither_)?skeleton|zombie\/zombie|creeper\/creeper|player\/wide\/steve|bell\/bell_body|conduit\/base|decorated_pot\/decorated_pot_(?:base|side)))\.png$/;
const MAX_ENTRY = 2 * 1024 * 1024;

function entries(file: string, wanted: (name: string) => boolean): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error('Cannot open the file.'));
      const out = new Map<string, Buffer>();
      zip.on('error', reject);
      zip.on('end', () => resolve(out));
      zip.on('entry', (e: yauzl.Entry) => {
        if (!wanted(e.fileName) || e.uncompressedSize > MAX_ENTRY) return zip.readEntry();
        zip.openReadStream(e, (error, stream) => {
          if (error || !stream) return reject(error ?? new Error('Cannot read the file.'));
          const parts: Buffer[] = [];
          stream.on('data', (d: Buffer) => parts.push(d));
          stream.on('error', reject);
          stream.on('end', () => { out.set(e.fileName, Buffer.concat(parts)); zip.readEntry(); });
        });
      });
      zip.readEntry();
    });
  });
}

const bare = (id: string) => id.replace(/^minecraft:/, '');

/** `pack` is a resource pack whose files take the place of the same files in the client. */
export async function readTextures(file: string, pack?: string): Promise<BlockTextures & { shapeOf: ShapeOf }> {
  const wanted = (n: string) => BLOCKSTATE.test(n) || MODEL.test(n) || TEXTURE.test(n);
  const files = await entries(file, wanted);
  if (pack) for (const [name, data] of await entries(pack, wanted)) files.set(name, data);
  const json = new Map<string, any>(), pictures = new Map<string, Buffer>(), states: string[] = [];
  for (const [name, data] of files) {
    const t = TEXTURE.exec(name);
    if (t) { pictures.set(t[1], data); continue; }
    try {
      const m = MODEL.exec(name), s = BLOCKSTATE.exec(name);
      json.set(m ? m[1] : `state:${s![1]}`, JSON.parse(data.toString('utf8')));
      if (s) states.push(s[1]);
    } catch { /* a broken entry leaves that block on its flat colour */ }
  }

  /** The texture slots of a model, its parents filled in underneath it. */
  const slots = (model: string) => {
    const merged: Record<string, string> = {};
    for (let id: string | undefined = model, depth = 0; id && depth < 16; depth++) {
      const m = json.get(bare(id));
      if (!m) break;
      for (const [k, v] of Object.entries(m.textures ?? {})) {
        const value = typeof v === 'string' ? v : (v as { sprite?: unknown })?.sprite;
        if (!(k in merged) && typeof value === 'string') merged[k] = value;
      }
      id = m.parent;
    }
    return merged;
  };
  const pick = (s: Record<string, string>, keys: string[]) => {
    for (const k of [...keys, 'all', 'texture', 'cross', 'plant', 'crop', 'particle']) {
      let v: string | undefined = s[k];
      for (let i = 0; v?.startsWith('#') && i < 16; i++) v = s[v.slice(1)];
      if (v && !v.startsWith('#') && pictures.has(bare(v))) return bare(v);
    }
    return undefined;
  };
  const first = (v: any): string | undefined => (Array.isArray(v) ? v[0]?.model : v?.model);

  // Every block picture is handed on: shaped blocks use more of them than the three of a cube.
  const out: BlockTextures & { shapeOf: ShapeOf } = { blocks: {}, textures: {}, shapeOf: shapeResolver(json, new Set(pictures.keys())) };
  for (const [name, data] of pictures) out.textures[name] = data.toString('base64');
  const use = (block: string, three: Array<string | undefined>) => {
    const any = three.find(Boolean);
    if (!any) return;
    const full = three.map((t) => t ?? any) as [string, string, string];
    out.blocks[block] = full;
  };
  for (const block of states) {
    const state = json.get(`state:${block}`);
    const variants: Array<[string, unknown]> = Object.entries(state?.variants ?? {});
    // The upright, snow-free, unlit form is the one people picture.
    const plain = variants.find(([k]) => k === '' || /(^|,)(axis=y|snowy=false)(,|$)/.test(k)) ?? variants[0];
    const model = plain ? first(plain[1]) : first(state?.multipart?.[0]?.apply);
    if (!model) continue;
    const s = slots(model);
    use(block, [pick(s, ['up', 'top', 'end']), pick(s, ['side', 'north', 'front', 'east']), pick(s, ['down', 'bottom', 'end'])]);
  }
  // Liquids have no models of their own.
  for (const liquid of ['water', 'lava']) { const t = `block/${liquid}_still`; if (pictures.has(t)) use(liquid, [t, t, t]); }
  return out;
}
