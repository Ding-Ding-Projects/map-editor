// The tool row of Amulet Map Editor: Select, Paste, Operation, Import, Export and Chunk. Each tool shows
// its own part of the side panel; the selection coordinates stay on show for all of them.

export const AMULET_TOOLS = ['select', 'paste', 'operation', 'import', 'export', 'chunk'] as const;
export type AmuletTool = typeof AMULET_TOOLS[number];
type Box = { x1: number; y1: number; z1: number; x2: number; y2: number; z2: number };

export interface ToolPanels {
  tool: HTMLElement;
  tx: (key: string, values?: Record<string, string | number>) => string;
  esc: (text: string) => string;
  box: () => Box;
  dimension: () => string;
  /** Structure files and chunk deletion work on Java Edition worlds only. */
  java: boolean;
  /** True, after saying so, when editing is locked. */
  locked: () => boolean;
  confirm: (text: string, ok: string, title: string) => Promise<boolean>;
  paste: (from: Box, dest: { x: number; y: number; z: number }) => Promise<void>;
  deleteChunks: (box: Box) => Promise<void>;
  say: (text: string) => void;
}

/** What was copied, kept while the app is open. */
let clipboard: { box: Box; dimension: string } | undefined;
export const forgetCopy = () => { clipboard = undefined; };

const low = (b: Box) => ({ x: Math.min(b.x1, b.x2), y: Math.min(b.y1, b.y2), z: Math.min(b.z1, b.z2) });
export function chunksTouched(b: Box): number {
  const span = (a: number, c: number) => Math.floor(Math.max(a, c) / 16) - Math.floor(Math.min(a, c) / 16) + 1;
  return span(b.x1, b.x2) * span(b.z1, b.z2);
}

export function mountToolPanels(o: ToolPanels) {
  const { tool, tx, esc } = o;
  const mark = (selector: string, tools: AmuletTool[]) => tool.querySelectorAll<HTMLElement>(selector).forEach((el) => { el.dataset.forTool = tools.join(' '); });
  mark('#ops, #op-fields, #run', ['operation']);
  mark('.structures', ['import', 'export']);
  mark('#st-place', ['import']);
  mark('#st-export', ['export']);
  const extra = document.createElement('div');
  extra.className = 'stack';
  extra.innerHTML = `<div data-for-tool="select" class="stack"><p class="muted">${esc(tx('selectNote'))}</p></div>
    <div data-for-tool="paste" class="stack"><p class="muted">${esc(tx('pasteNote'))}</p><p id="paste-state" aria-live="polite"></p><md-outlined-button id="paste-copy">${esc(tx('copySelection'))}</md-outlined-button><md-filled-button id="paste-run">${esc(tx('pasteHere'))}</md-filled-button></div>
    <div data-for-tool="chunk" class="stack"><p class="muted" id="chunk-note"></p><md-filled-button id="chunk-delete">${esc(tx('chunkDelete'))}</md-filled-button></div>
    ${o.java ? '' : `<p class="muted" data-for-tool="import export">${esc(tx('bedrockEditorNote'))}</p>`}`;
  tool.append(extra);
  const state = extra.querySelector<HTMLElement>('#paste-state')!, run = extra.querySelector<HTMLElement & { disabled: boolean }>('#paste-run')!;
  const remove = extra.querySelector<HTMLElement & { disabled: boolean }>('#chunk-delete')!;
  const refresh = () => {
    const c = clipboard?.box;
    state.textContent = c ? tx('copiedBox', { w: Math.abs(c.x2 - c.x1) + 1, h: Math.abs(c.y2 - c.y1) + 1, d: Math.abs(c.z2 - c.z1) + 1, ...low(c) }) : tx('nothingCopied');
    run.disabled = !clipboard || clipboard.dimension !== o.dimension();
    extra.querySelector('#chunk-note')!.textContent = tx('chunkNote', { n: chunksTouched(o.box()) });
    remove.disabled = !o.java;
  };
  extra.querySelector('#paste-copy')!.addEventListener('click', () => { clipboard = { box: { ...o.box() }, dimension: o.dimension() }; refresh(); o.say(state.textContent ?? ''); });
  run.addEventListener('click', async () => { if (!clipboard || o.locked()) return; await o.paste(clipboard.box, low(o.box())); });
  remove.addEventListener('click', async () => {
    if (o.locked()) return;
    const box = { ...o.box() }, n = chunksTouched(box);
    if (await o.confirm(tx('chunkNote', { n }), tx('chunkDelete'), tx('chunkDeleteAsk', { n }))) await o.deleteChunks(box);
  });
  tool.addEventListener('input', refresh);
  return {
    refresh,
    show(current: AmuletTool) {
      tool.querySelectorAll<HTMLElement>('[data-for-tool]').forEach((el) => { el.hidden = !el.dataset.forTool!.split(' ').includes(current); });
      refresh();
    },
  };
}
