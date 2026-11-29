// Map Editor web UI, shared by the desktop app, the Docker web app and the appliance.
import '@material/web/all.js';
import { styles as typescaleStyles } from '@material/web/typography/md-typescale-styles.js';
import { t as tr, englishOf, setVocabulary, setWords, parseVocabulary, STRINGS, ALL_KEYS, type I18nState, type Key, type Lang } from './i18n.js';
import { mountWorkspace, PHONE, resetLayout } from './workspace.js';
import { searchBox, type RegexText } from './regex.js';
import { enableClearControls } from './clearable.js';
import { configureSounds, play, CUE_ORDER, cueNotes, type Cue } from './sounds.js';
import { spokenFor } from './narration.js';
import { startTour, type TourStep } from './tour.js';
import { worldsView } from './worlds.js';
import { openPalette, type Command } from './palette.js';
import { showTabSearch } from './tabsearch.js';
import { toolsView } from './tools.js';
import { drawVolume, type Volume } from './view3d.js';
import { downloadRows, exportButton, type ExportFormat } from './exporter.js';
import { browserSupportsWebAuthn, startAuthentication, startRegistration } from '@simplewebauthn/browser';
import { onboarding } from './onboarding.js';

/** Present only inside the desktop app (see src/desktop/preload.ts). */
type UpdState = { state: 'disabled'; reason: string } | { state: 'idle' | 'checking' | 'none' | 'downloading'; at?: string } | { state: 'ready'; version: string; notes: string } | { state: 'error'; message: string };
interface DesktopBridge {
  titleBarColors?: (color: string, symbolColor: string) => Promise<void>;
  pickFolder: () => Promise<string | undefined>;
  openDataFolder?: (p: string) => Promise<string>;
  editors?: () => Promise<Array<{ id: string; name: string }>>;
  dataFolder?: () => Promise<{ path: string; bytes: number; files: number; worlds: string; worldsFolders?: string[]; isDefault?: boolean; defaultPath?: string }>;
  worldsFolder?: (remove?: string) => Promise<{ folders: string[]; error?: string }>;
  moveDataFolder?: (toDefault: boolean) => Promise<{ ok: boolean; message: string; files?: number }>;
  onDataMove?: (fn: (done: number, total: number) => void) => void;
  relaunch?: () => Promise<void>;
  rememberName?: (name: string) => Promise<string>;
  openDataRoot?: () => Promise<string>;
  openInEditor?: (id: string, folder: string) => Promise<string>;
  updates?: { state: () => Promise<UpdState>; check: () => Promise<UpdState>; restart: () => Promise<boolean>; onState: (fn: (s: UpdState) => void) => void };
}
const desktopBridge = (window as unknown as { mapEditorDesktop?: DesktopBridge }).mapEditorDesktop;
let upd: UpdState | undefined;
let updLater = false;
let updSoonHidden = false;
let busy = 0; // edits in progress; a restart waits until they finish
import { colorPicker, applyRainbowSpeed } from './colorpicker.js';
import { RAINBOW } from './color.js';
import { blockColor } from '../core/colors.js';
import { MapTiles, visibleTiles, tileRect, TILE_CHUNKS, TILE_BLOCKS } from './maptiles.js';
import { startFly, type Camera, type Projection, type Ray } from './fly3d.js';
import { AMULET_TOOLS, mountToolPanels, type AmuletTool } from './amulet.js';
import { flatAtlas, textureAtlas, type Atlas, type TextureAnswer } from './atlas.js';
import { argbFromHex, themeFromSourceColor, applyTheme as applyM3Theme } from '@material/material-color-utilities';
import { notesPanel as notesPanelImpl } from './notes.js';
import { contextMenu, initMenus, type MenuItem } from './menu.js';
import { TOOL_KEYS, MAP_MODE_KEYS, UNDO_KEY, PALETTE_KEY, hitKey, shownKey, ariaKey, keysInText } from './shortcuts.js';
import { iconSvg, initButtonIcons } from './icons.js';
import { renderMarkdown } from './markdown.js';
import { openSupportDesk } from './tickets.js';
import { pickItem } from './select.js';
import { ARTICLES, docsView, docTitle, openDoc } from './docs.js';
import { levelUp, otpauthParts, qrSvg, superConfirm } from './moments.js';
import { readVocabFile, readWordsCache, VocabError, VOCAB_LIMITS, type VocabProblem } from './vocabfile.js';

if (typescaleStyles.styleSheet) document.adoptedStyleSheets.push(typescaleStyles.styleSheet);

// ---------- state ----------
interface Prefs extends I18nState { editorTool: AmuletTool; projection: Projection; editorView: 'fly' | 'map'; appName: string; emojiDialogs: boolean; filtersCollapsed: boolean; tones: Record<string, string>; focusMode: boolean; schoolMode: boolean; dark: boolean; reduceMotion: boolean; largeText: boolean; dimSum: boolean; takeovers: boolean; lockedSettings: string[]; layoutLocked: boolean; tabsLocked: boolean; settingsLocked: boolean; quietHours: boolean; quietFrom: string; quietTo: string; narrate: boolean; narrateRate: number; darkSchedule: boolean; darkFrom: string; darkTo: string; editLock: boolean; tourOffered: boolean; tourResume: { name: string; step: number } | null; sounds: boolean; soundVolume: number; settingsSection: string; closedTabs: string[]; tab: string; seed: string; rainbowSpeed: number; onboarded: boolean; onboardStep: number }
const PREFS_KEY = 'map-editor.prefs.v1';
const DEFAULT_SEED = '#4c8c4a';
const defaults: Prefs = { editorTool: 'operation', projection: 'perspective', editorView: 'fly', appName: '', emojiDialogs: false, filtersCollapsed: false, tones: {}, focusMode: false, schoolMode: false, lang: 'en', funnyEn: 5, funnyYue: 5, dark: matchMedia('(prefers-color-scheme: dark)').matches, reduceMotion: matchMedia('(prefers-reduced-motion: reduce)').matches, largeText: false, dimSum: true, takeovers: true, lockedSettings: [], layoutLocked: false, tabsLocked: false, settingsLocked: false, quietHours: false, quietFrom: '22:00', quietTo: '07:00', narrate: false, narrateRate: 10, darkSchedule: false, darkFrom: '19:00', darkTo: '07:00', editLock: false, tourOffered: false, tourResume: null, sounds: true, soundVolume: 40, settingsSection: 'language', closedTabs: [], tab: 'worlds', seed: DEFAULT_SEED, rainbowSpeed: 3, onboarded: false, onboardStep: 0 };
/** Settings switch id → the preference it turns on and off. */
const SWITCH_PREF: Record<string, keyof Prefs> = { dark: 'dark', ds: 'dimSum', dsched: 'darkSchedule', elock: 'editLock', emoji: 'emojiDialogs', focus: 'focusMode', llock: 'layoutLocked', lt: 'largeText', nar: 'narrate', quiet: 'quietHours', rm: 'reduceMotion', school: 'schoolMode', slock: 'settingsLocked', snd: 'sounds', tko: 'takeovers', tlock: 'tabsLocked' };
/** Preferences whose built-in value is read from the device. */
const DEVICE_DEFAULT = new Set<keyof Prefs>(['dark', 'reduceMotion']);
function loadPrefs(): Prefs { try { return { ...defaults, ...JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') }; } catch { return { ...defaults }; } }
let prefs = loadPrefs();
// Settings history: every saved change to a user-facing setting keeps the previous values,
// newest first, so any change can be restored (and the restore is recorded too).
const HISTORY_KEY = 'map-editor.settings-history.v1';
const TRACKED = ['appName', 'tones', 'focusMode', 'schoolMode', 'lang', 'funnyEn', 'funnyYue', 'dark', 'reduceMotion', 'largeText', 'takeovers', 'lockedSettings', 'layoutLocked', 'tabsLocked', 'settingsLocked', 'quietHours', 'quietFrom', 'quietTo', 'dimSum', 'narrate', 'narrateRate', 'darkSchedule', 'darkFrom', 'darkTo', 'editLock', 'sounds', 'soundVolume', 'seed', 'rainbowSpeed'] as const;
type Tracked = typeof TRACKED[number];
interface SettingsChange { at: string; keys: Tracked[]; before: Partial<Prefs>; after: Partial<Prefs> }
let lastSaved: Partial<Prefs> = pick(prefs);
function pick(p: Prefs): Partial<Prefs> { const o: Record<string, unknown> = {}; for (const k of TRACKED) o[k] = p[k]; return o as Partial<Prefs>; }
function loadSettingsHistory(): SettingsChange[] { try { const v = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
// Settings changes go to the server's activity record too, gathered for a moment so a slider drag is one entry.
let settingsPending: string[] = [];
let settingsTimer: ReturnType<typeof setTimeout> | undefined;
function reportSettings(changes: string[]) {
  if (!user) return;
  settingsPending.push(...changes);
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    const byKey = new Map<string, string>(); for (const c of settingsPending) byKey.set(c.split(':')[0], c);
    settingsPending = [];
    api('/api/activity', { method: 'POST', body: { kind: 'settings', message: `Changed ${[...byKey.values()].join('; ')}`.slice(0, 300) } }).catch(() => undefined);
  }, 1500);
}

function savePrefs() {
  const now = pick(prefs);
  const keys = TRACKED.filter((k) => JSON.stringify(now[k]) !== JSON.stringify(lastSaved[k]));
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    if (keys.length) {
      const h = loadSettingsHistory();
      h.unshift({ at: new Date().toISOString(), keys, before: Object.fromEntries(keys.map((k) => [k, lastSaved[k]])), after: Object.fromEntries(keys.map((k) => [k, now[k]])) });
      localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, 200)));
    }
  } catch { /* storage blocked: keep in memory */ }
  if (keys.length) reportSettings(keys.map((k) => `${k}: ${JSON.stringify(lastSaved[k])} → ${JSON.stringify(now[k])}`));
  lastSaved = now;
}
/** Accepts only known settings with the right types; returns how many were applied. */
function importSettings(raw: unknown): number {
  if (!raw || typeof raw !== 'object') return 0;
  const src = ((raw as { settings?: unknown }).settings ?? raw) as Record<string, unknown>;
  let n = 0;
  const p = prefs as unknown as Record<string, unknown>;
  for (const k of TRACKED) {
    const v = src[k];
    if (v === undefined) continue;
    const ok = k === 'lang' ? v === 'en' || v === 'yue' || v === 'both'
      : k === 'seed' ? typeof v === 'string' && (/^#[0-9a-f]{6}$/i.test(v) || v === RAINBOW)
      : k === 'narrateRate' ? typeof v === 'number' && Number.isInteger(v) && v >= 5 && v <= 20
      : k === 'tones' ? !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(v as Record<string, unknown>).every(([e, t]) => TONE_ELEMENTS.some(([x]) => x === e) && typeof t === 'string' && TONES.includes(t))
      : k === 'lockedSettings' ? Array.isArray(v) && v.every((x) => typeof x === 'string' && /^[a-z-]{1,20}$/.test(x))
      : k === 'darkFrom' || k === 'darkTo' || k === 'quietFrom' || k === 'quietTo' ? typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v)
      : k === 'soundVolume' ? typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100
      : typeof defaults[k] === 'number' ? typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 5
      : typeof v === typeof defaults[k];
    if (ok) { p[k] = v; n++; }
  }
  return n;
}

const TABS = ['worlds', 'editor', 'history', 'tools', 'docs', 'settings', 'about'] as const;
type Tab = typeof TABS[number];

interface Health { version: string; commit: string; builtAt: string | null; codeName?: { id: string; en: string; yue: string; jyutping: string } | null }
let health: Health | undefined;
let user: { name: string } | null = null;
let hasOwner = true;
let hasPasskeys = false;
/** The desktop app has no accounts: nothing to sign in to, sign out of or secure. */
let localOwner = false;
/** Passkeys need a secure page (https or localhost) and a browser that supports them. */
const passkeysUsable = () => window.isSecureContext && browserSupportsWebAuthn();
let world: { name: string; versionName?: string; edition?: 'java' | 'bedrock'; path: string; dimensions?: string[]; spawn?: { x: number; y: number; z: number } } | undefined;
let fitPending = false; // centre the map on the world's chunks the next time the editor draws
// Where the map was looking, kept while a world is open so leaving the Editor tab and coming back does not lose the view.
let mapView: { x: number; z: number; s: number; moved: boolean } | undefined;

// A name the owner gave this app replaces the built-in one wherever a message says it. The legal line
// names the upstream project and keeps its wording; the built-in name itself is left as the fallback.
const NAME_KEPT = new Set<Key>(['appName', 'aboutLegal', 'appNameSet', 'appNameNote' as Key]);
const tx = (k: Key, v: Record<string, string | number> = {}) => {
  const out = keysInText(tr(prefs, k, v));
  const own = (prefs.appName ?? '').trim().slice(0, 40);
  return own && !NAME_KEPT.has(k) ? out.replace(/(?<!Amulet )Map Editor(?! Deploy)/g, own).replace(/地圖編輯器/g, own) : out;
};
/** A sentence with other translated words inside it. In bilingual mode each language is put together on its own, so the result reads "English · 粵語" once instead of nesting both inside both. */
const txWith = (k: Key, inner: Record<string, Key>, v: Record<string, string | number> = {}) => {
  const one = (lang: Lang) => { const st = { ...prefs, lang }; return tr(st, k, { ...v, ...Object.fromEntries(Object.entries(inner).map(([name, key]) => [name, tr(st, key)])) }); };
  return prefs.lang === 'both' ? `${one('en')} · ${one('yue')}` : one(prefs.lang);
};
// Personal vocabulary, kept in this browser.
const VOCAB_KEY = 'map-editor.vocabulary.v1';
const TONE_ELEMENTS = [['header', 'toneHeader'], ['tabs', 'toneTabs'], ['toolbar', 'toneToolbar'], ['cards', 'toneCards']] as const;
const TONES = ['primary', 'secondary', 'tertiary', 'surface'];
// Custom logo: a small picture kept in this browser, shown in the header instead of the built-in mark.
const LOGO_KEY = 'map-editor.logo.v1';
const customLogo = () => { try { const v = localStorage.getItem(LOGO_KEY); return v && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) ? v : undefined; } catch { return undefined; } };
function loadVocab(): Record<string, { en?: string; yue?: string }> { try { return parseVocabulary(JSON.parse(localStorage.getItem(VOCAB_KEY) ?? '{}')).ok; } catch { return {}; } }
function saveVocab(v: Record<string, { en?: string; yue?: string }>) { try { localStorage.setItem(VOCAB_KEY, JSON.stringify(v)); } catch { /* storage blocked */ } applyWording(); }
// The portable kind: wording to replacement. A damaged cache gives the built-in wording.
const WORDS_KEY = 'map-editor.words.v1';
const loadWords = (): Record<string, string> => { try { return readWordsCache(localStorage.getItem(WORDS_KEY)); } catch { return {}; } };
function saveWords(entries: Record<string, string>) {
  try { if (Object.keys(entries).length) localStorage.setItem(WORDS_KEY, JSON.stringify({ schemaVersion: 1, entries })); else localStorage.removeItem(WORDS_KEY); } catch { /* storage blocked */ }
  applyWording();
}
/** School mode shows the built-in wording; the saved words are kept and come back when it is switched off. */
let wordingOff: boolean | undefined;
function applyWording() { const off = prefs.schoolMode; wordingOff = off; setVocabulary(off ? {} : loadVocab()); setWords(off ? {} : loadWords()); }
applyWording();
const vocabCount = () => Object.keys(loadVocab()).length + Object.keys(loadWords()).length;
let vocabRefused = false;
const VOCAB_ERR: Record<VocabProblem, Key> = { size: 'vocabErrSize', json: 'vocabErrJson', duplicate: 'vocabErrDuplicate', depth: 'vocabErrDepth', shape: 'vocabErrShape', version: 'vocabErrVersion', key: 'vocabErrKey', value: 'vocabErrValue', count: 'vocabErrCount', unknown: 'vocabErrUnknown', empty: 'vocabErrEmpty' };
/** Check a chosen file whole, then use it or change nothing. Returns how many entries are now in use. */
async function useVocabFile(f: File): Promise<number> {
  try {
    if (f.size > VOCAB_LIMITS.bytes) throw new VocabError('size');
    const got = readVocabFile(await f.text(), new Set<string>(ALL_KEYS));
    if (got.kind === 'words') { saveVocab({}); saveWords(got.entries); } else { saveWords({}); saveVocab(got.ids); }
    vocabRefused = false;
    return vocabCount();
  } catch (err) {
    vocabRefused = true;
    throw new Error(tx(VOCAB_ERR[err instanceof VocabError ? err.problem : 'json'])); // a category only, never the file's contents
  }
}
const rx: RegexText = (k, v) => tx(k, v);
initMenus({ rx, search: () => tx('searchMenu'), none: () => tx('menuNone') });
initButtonIcons(englishOf);
// A personal-vocabulary JSON dropped anywhere on the window is checked with the same rules as the Settings upload.
window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; document.documentElement.classList.add('vocab-dropping'); } });
window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.documentElement.classList.remove('vocab-dropping'); });
window.addEventListener('drop', (e) => {
  document.documentElement.classList.remove('vocab-dropping');
  const f = e.dataTransfer?.files?.[0];
  if (!f || (e.target as HTMLElement | null)?.closest?.('input[type=file], .tool-card, #upload-label')) return; // other drop targets keep their own files
  if (!/\.json$/i.test(f.name) && f.type !== 'application/json') { e.preventDefault(); play('invalid'); notify(tx('dropNotVocab', { name: f.name.slice(0, 60) }), true); return; }
  e.preventDefault();
  void (async () => {
    try {
      if (prefs.schoolMode) throw new Error(tx('vocabStateSchool'));
      await useVocabFile(f); play('tada'); render();
      levelUp(tx('vocabApplied'), tx('vocabDropSub'));
    } catch (err) { play('invalid'); render(); notify(tx('vocabBad', { e: (err as Error).message }), true); }
  })();
});
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

// ---------- api ----------
async function api<T = any>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, { method: init?.method ?? 'GET', headers: init?.body !== undefined ? { 'content-type': 'application/json' } : undefined, body: init?.body !== undefined ? JSON.stringify(init.body) : undefined, credentials: 'same-origin' });
  const ct = res.headers.get('content-type') ?? '';
  const data = ct.includes('json') ? await res.json() : await res.arrayBuffer();
  if (!res.ok) throw Object.assign(new Error((data as { error?: string }).error ?? `HTTP ${res.status}`), { data });
  return data as T;
}

// ---------- notifications (non-blocking; errors stay until dismissed) ----------
const NOTES_KEY = 'map-editor.notes.v1';
const notes: Array<{ id: number; text: string; error: boolean; at: string }> = (() => { try { const v = JSON.parse(localStorage.getItem(NOTES_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((n) => n && typeof n.text === 'string' && typeof n.at === 'string').slice(0, 50).map((n, i) => ({ id: i + 1, text: String(n.text).slice(0, 500), error: Boolean(n.error), at: String(n.at).slice(0, 20) })) : []; } catch { return []; } })();
let noteId = notes.length;
const keepNotes = () => { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes.slice(0, 50))); } catch { /* storage full or blocked */ } };
// Narration: reads every message aloud with the device's own speech voices (nothing is sent anywhere).
function narrate(text: string, force = false) {
  if ((!prefs.narrate && !force) || (!force && quiet()) || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const say = spokenFor(text, prefs.lang, prefs.narrateRate);
    const u = new SpeechSynthesisUtterance(say.text);
    u.lang = say.lang;
    u.rate = say.rate;
    speechSynthesis.speak(u);
  } catch { /* no speech on this device: the message is still on screen */ }
}
// Scheduled dark theme: dark between darkFrom and darkTo (the range may cross midnight).
function inWindow(from: string, to: string, now = new Date()): boolean {
  const m = (t: string) => { const [h, mi] = t.split(':').map(Number); return h * 60 + mi; };
  const cur = now.getHours() * 60 + now.getMinutes(), a = m(from), b = m(to);
  return a <= b ? cur >= a && cur < b : cur >= a || cur < b;
}
function scheduledDark(now = new Date()): boolean | undefined { return prefs.darkSchedule ? inWindow(prefs.darkFrom, prefs.darkTo, now) : undefined; }
// Quiet hours: sounds and reading aloud stay silent between the two times.
const quiet = () => prefs.quietHours && inWindow(prefs.quietFrom, prefs.quietTo);
setInterval(() => { const d = scheduledDark(); if ((d !== undefined && d !== (document.documentElement.dataset.theme === 'dark')) || prefs.quietHours) applyTheme(); }, 60_000);

function notify(text: string, error = false, action?: { label: string; run: () => void }) {
  const at = new Date().toLocaleTimeString('en-GB');
  notes.unshift({ id: ++noteId, text, error, at }); keepNotes();
  if (error) play('error');
  narrate(text);
  const host = document.getElementById('toasts')!;
  // Focus mode: routine messages wait quietly in the bell; only problems and messages with an action pop up.
  if (prefs.focusMode && !error && !action) { const bell = document.querySelector('.bell-wrap'); if (bell) { bell.querySelector('.badge')?.remove(); bell.insertAdjacentHTML('beforeend', `<span class="badge">${notes.length}</span>`); } return; }
  const el = document.createElement('div');
  el.className = `toast${error ? ' error' : ''}`;
  el.setAttribute('role', error ? 'alert' : 'status');
  el.innerHTML = `<span>${esc(text)}</span>`;
  if (action) { const b = document.createElement('md-text-button'); b.textContent = action.label; b.addEventListener('click', () => { action.run(); el.remove(); }); el.append(b); }
  const x = document.createElement('md-text-button'); x.textContent = tx('close'); x.addEventListener('click', () => el.remove()); el.append(x);
  // The same message again replaces the one already showing instead of stacking under it.
  for (const old of Array.from(host.querySelectorAll<HTMLElement>('.toast'))) if (old.querySelector('span')?.textContent === text && old.classList.contains('error') === error) old.remove();
  host.prepend(el);
  if (!error) setTimeout(() => el.remove(), 6000);
  const bell = document.querySelector('.bell-wrap');
  if (bell) { bell.querySelector('.badge')?.remove(); bell.insertAdjacentHTML('beforeend', `<span class="badge">${notes.length}</span>`); }
  if (document.querySelector('.note-centre')) { toggleNoteCentre(); toggleNoteCentre(); }
}

function toggleNoteCentre() {
  const existing = document.querySelector('.note-centre');
  if (existing) { existing.remove(); return; }
  const panel = document.createElement('section');
  panel.className = 'note-centre';
  panel.setAttribute('aria-label', tx('notifications'));
  panel.innerHTML = `<header><h2>${esc(tx('notifications'))}</h2><md-text-button id="nc-clear">${esc(tx('dismissAll'))}</md-text-button><md-text-button id="nc-close">${esc(tx('close'))}</md-text-button></header>
    ${notes.length ? `<ol>${notes.map((n) => `<li class="${n.error ? 'error' : ''}"><input type="checkbox" class="nc-pick" aria-label="${esc(tx('selectWorld', { name: n.text.slice(0, 60) }))}"><span class="dot" aria-hidden="true"></span><span class="nc-text">${esc(n.text)}</span><time>${esc(n.at)}</time></li>`).join('')}</ol>` : `<p class="muted">${esc(tx('noNotifications'))}</p>`}`;
  document.body.append(panel);
  const list = panel.querySelector('ol');
  if (list) {
    const box = searchBox('notification-search', tx('searchNotifications'), rx, { compact: true });
    list.before(box.el);
    box.el.after(exportButton(tx('export'), exportNames(), (f) => downloadRows(
      notes.filter((_n, i) => !items[i]?.hidden).map((n) => ({ time: n.at, kind: n.error ? 'problem' : 'message', text: n.text })), ['time', 'kind', 'text'], f, tx('notifications'), 'map-editor-notifications')));
    const items = Array.from(list.querySelectorAll<HTMLElement>('li'));
    const none = document.createElement('p'); none.className = 'muted'; none.hidden = true; none.setAttribute('role', 'status'); list.after(none);
    let run = 0;
    box.onChange(async () => {
      const my = ++run;
      const hits = await box.filter(notes.map((n) => `${n.text} ${n.at}`)) ?? notes.map(() => false);
      if (my !== run) return;
      items.forEach((li, i) => { li.hidden = !hits[i]; });
      const shown = hits.filter(Boolean).length;
      none.hidden = shown > 0; none.textContent = tx('noMatches');
    });
    // Selection: tick, Shift+click for a range; the bar acts on what is ticked and still shown.
    const picked = new Set<number>(); let anchor: number | undefined;
    const bar = document.createElement('div'); bar.className = 'nc-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', tx('selectMode'));
    bar.innerHTML = `<b id="nc-count" role="status"></b><md-text-button id="nc-all">${esc(tx('selectAll'))}</md-text-button><md-text-button id="nc-inv">${esc(tx('selectInvert'))}</md-text-button><md-filled-tonal-button id="nc-drop">${esc(tx('dismissSelected'))}</md-filled-tonal-button>`;
    list.before(bar);
    const shownIdx = () => items.map((li, i) => li.hidden ? -1 : i).filter((i) => i >= 0);
    const paint = () => {
      items.forEach((li, i) => { li.querySelector<HTMLInputElement>('.nc-pick')!.checked = picked.has(i); li.classList.toggle('picked', picked.has(i)); });
      bar.querySelector('#nc-count')!.textContent = tx('selectedN', { n: picked.size, total: notes.length });
      bar.querySelector('#nc-drop')!.toggleAttribute('disabled', !picked.size);
    };
    list.addEventListener('click', (e) => {
      const li = (e.target as HTMLElement).closest('li'); if (!li || !(e.target as HTMLElement).matches('.nc-pick')) return;
      anchor = pickItem(picked, items.indexOf(li), anchor, (e as MouseEvent).shiftKey); paint();
    });
    bar.querySelector('#nc-all')!.addEventListener('click', () => { const vis = shownIdx(); const all = vis.every((i) => picked.has(i)); vis.forEach((i) => { if (all) picked.delete(i); else picked.add(i); }); paint(); });
    bar.querySelector('#nc-inv')!.addEventListener('click', () => { shownIdx().forEach((i) => { if (picked.has(i)) picked.delete(i); else picked.add(i); }); paint(); });
    bar.querySelector('#nc-drop')!.addEventListener('click', () => {
      const gone = notes.filter((_n, i) => picked.has(i)); if (!gone.length) return;
      const left = notes.filter((_n, i) => !picked.has(i)); notes.length = 0; notes.push(...left); keepNotes();
      const badge = document.querySelector('.bell-wrap .badge'); if (badge) { if (notes.length) badge.textContent = String(notes.length); else badge.remove(); }
      panel.remove(); if (notes.length) toggleNoteCentre();
      narrate(tx('dismissedN', { n: gone.length }));
    });
    paint();
  }
  panel.querySelector('#nc-clear')!.addEventListener('click', () => { notes.length = 0; keepNotes(); panel.remove(); document.querySelector('.bell-wrap .badge')?.remove(); });
  panel.querySelector('#nc-close')!.addEventListener('click', () => panel.remove());
}

/** Material text prompt in place of the browser's prompt(), which the desktop app does not have. */
function askText(title: string, label: string, value = ''): Promise<string | undefined> {
  return new Promise((resolve) => {
    const dlg = document.createElement('md-dialog') as HTMLElement & { show: () => void; returnValue: string };
    dlg.innerHTML = `<div slot="headline">${esc(title)}</div><form slot="content" id="ask-text" method="dialog"><md-outlined-text-field name="v" label="${esc(label)}" value="${esc(value)}" maxlength="60"></md-outlined-text-field></form>
      <div slot="actions"><md-text-button form="ask-text" value="cancel">${esc(tx('cancel'))}</md-text-button><md-filled-button form="ask-text" value="ok">${esc(tx('ok'))}</md-filled-button></div>`;
    document.body.append(dlg);
    dlg.addEventListener('closed', () => { const v = (dlg.querySelector('[name=v]') as HTMLInputElement).value.trim(); resolve(dlg.returnValue === 'ok' && v ? v : undefined); dlg.remove(); });
    dlg.show();
  });
}

/**
 * Unlock ladder: each unlock within ten minutes asks a little more, so locks hold against quick
 * clicking. First a confirmation, then typing the name of what is unlocked, then a 15-second wait.
 */
const LADDER_KEY = 'map-editor.unlocks.v1';
function askUnlock(what: string): Promise<boolean> {
  const now = Date.now();
  let recent: number[] = [];
  try { recent = (JSON.parse(sessionStorage.getItem(LADDER_KEY) ?? '[]') as number[]).filter((t) => now - t < 10 * 60_000); } catch { /* storage blocked */ }
  const rung = Math.min(recent.length, 2);
  const done = (ok: boolean) => { if (ok) { try { sessionStorage.setItem(LADDER_KEY, JSON.stringify([...recent, now])); } catch { /* ignore */ } } return ok; };
  if (rung === 0) return askConfirm(tx('unlockAsk'), tx('unlockOk')).then(done);
  return new Promise((resolve) => {
    const dlg = document.createElement('md-dialog') as HTMLElement & { show: () => void; returnValue: string };
    dlg.innerHTML = `<div slot="headline">${esc(tx('unlockLadderTitle'))}</div><form slot="content" id="ul-form" method="dialog" class="stack">
      <p>${esc(tx(rung === 1 ? 'unlockType' : 'unlockWait', { what }))}</p>
      ${rung === 1 ? `<md-outlined-text-field name="typed" label="${esc(what)}" autocomplete="off"></md-outlined-text-field>` : '<p class="ul-count" aria-live="polite"></p>'}</form>
      <div slot="actions"><md-text-button form="ul-form" value="cancel">${esc(tx('cancel'))}</md-text-button><md-filled-button form="ul-form" value="ok" disabled>${esc(tx('unlockOk'))}</md-filled-button></div>`;
    document.body.append(dlg);
    const okBtn = dlg.querySelector<HTMLElement & { disabled: boolean }>('md-filled-button')!;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (rung === 1) {
      const f = dlg.querySelector<HTMLInputElement>('[name=typed]')!;
      f.addEventListener('input', () => { okBtn.disabled = f.value.trim().toLowerCase() !== what.trim().toLowerCase(); });
    } else {
      let left = 15; const c = dlg.querySelector<HTMLElement>('.ul-count')!;
      c.textContent = tx('unlockSeconds', { n: left });
      timer = setInterval(() => { left--; c.textContent = left > 0 ? tx('unlockSeconds', { n: left }) : tx('unlockReady'); if (left <= 0) { clearInterval(timer); okBtn.disabled = false; } }, 1000);
    }
    dlg.addEventListener('closed', () => { clearInterval(timer); resolve(done(dlg.returnValue === 'ok' && !okBtn.disabled)); dlg.remove(); });
    dlg.show();
  });
}

/** Material confirm dialog in place of the browser's confirm(): themed, translated and keyboard friendly. */
function askConfirm(text: string, ok = tx('ok'), danger = false, title?: string): Promise<boolean> {
  // Anything destructive needs two keys and a full slide, in every language mode.
  if (danger) return superConfirm(text, { title: emo('⚠️', title ?? tx('superTitle')), key1: tx('superKey1'), key2: tx('superKey2'), keyOn: tx('superKeyOn'), slide: tx('superSlide'), slideLocked: tx('superSlideLocked'), exit: tx('superExit'), hint: tx('superHint'), done: tx('superDone') });
  return new Promise((resolve) => {
    const dlg = document.createElement('md-dialog') as HTMLElement & { show: () => void; returnValue: string };
    dlg.setAttribute('type', 'alert');
    dlg.innerHTML = `<form slot="content" id="ask-form" method="dialog"><p class="ask-text">${esc(emo('❓', text))}</p></form>
      <div slot="actions"><md-text-button form="ask-form" value="cancel">${esc(tx('cancel'))}</md-text-button><md-filled-button form="ask-form" value="ok" class="${danger ? 'danger' : ''}" autofocus>${esc(ok)}</md-filled-button></div>`;
    document.body.append(dlg);
    dlg.addEventListener('closed', () => { resolve(dlg.returnValue === 'ok'); dlg.remove(); });
    dlg.show();
  });
}

/** Every setting a palette row can teleport to: [control selector, settings section, label key]. */
const SETTING_TARGETS: Array<[string, string, Key]> = [
  ['.set-langs', 'language', 'secLanguage'], ['#vocab-up', 'language', 'vocab'], ['#vocab-template', 'language', 'vocabTemplate'], ['#vocab-reset', 'language', 'vocabReset'], ['#fen', 'language', 'funnyEn'], ['#fyue', 'language', 'funnyYue'],
  ['#dark', 'appearance', 'dark'], ['#dsched', 'appearance', 'darkSchedule'], ['#dfrom', 'appearance', 'darkFrom'], ['#ds', 'appearance', 'dimSum'], ['#seed-picker', 'appearance', 'seed'], ['#reset-layouts', 'appearance', 'resetLayouts'],
  ['#rm', 'comfort', 'reduceMotion'], ['#lt', 'comfort', 'largeText'], ['#elock', 'comfort', 'editLock'], ['#tko', 'comfort', 'takeovers'], ['#llock', 'comfort', 'layoutLocked'], ['#tlock', 'comfort', 'tabsLocked'], ['#slock', 'comfort', 'settingsLocked'], ['#focus', 'comfort', 'focusMode'], ['#school', 'comfort', 'schoolMode'],
  ['#snd', 'sounds', 'soundEffects'], ['#vol', 'sounds', 'soundVolume'], ['#quiet', 'sounds', 'quietHours'], ['#qfrom', 'sounds', 'quietFrom'], ['#nar', 'sounds', 'narrate'], ['#nar-rate', 'sounds', 'narrateRate'],
  ['#pk-add', 'account', 'pkAdd'], ['#exp', 'backup', 'exportSettings'], ['#imp', 'backup', 'importSettings'], ['#sh', 'backup', 'settingsHistory'],
];
const exportNames = (): Record<ExportFormat, string> => ({ csv: tx('expCsv'), json: tx('expJson'), md: tx('expMd'), html: tx('expHtml') });

const SECTION_KEY: Record<string, Key> = { language: 'secLanguage', appearance: 'secAppearance', comfort: 'secComfort', sounds: 'secSounds', account: 'secAccount', extensions: 'secExtensions', backup: 'secBackup' };

/** Open Settings at the section holding a control, scroll it into view, focus it and flash a ring round it. */
function showSetting(selector: string, section: string) {
  prefs.closedTabs = prefs.closedTabs.filter((x) => x !== 'settings');
  prefs.tab = 'settings'; prefs.settingsSection = section; savePrefs(); render();
  let tries = 0;
  const find = () => {
    const el = document.querySelector<HTMLElement>(`#view ${selector}`);
    if (!el && ++tries < 20) { requestAnimationFrame(find); return; }
    if (!el) return;
    const ring = el.closest<HTMLElement>('.set-row, .set-slider, .set-times, .row-actions, .set-langs, .seed-row') ?? el;
    ring.scrollIntoView({ block: 'center', behavior: prefs.reduceMotion ? 'auto' : 'smooth' });
    ring.classList.remove('teleport-flash'); void ring.offsetWidth; ring.classList.add('teleport-flash');
    setTimeout(() => ring.classList.remove('teleport-flash'), 1700);
    (el.matches('button, input, md-switch, md-slider, md-outlined-text-field, md-outlined-button, md-filled-button, [tabindex]') ? el : el.querySelector<HTMLElement>('button, input, md-switch, md-slider, md-outlined-text-field, md-outlined-button, [tabindex]') ?? ring).focus?.();
  };
  requestAnimationFrame(find);
}

function tabSearch() {
  showTabSearch({
    tabs: () => TABS.map((x) => ({ id: x, label: tx(x as Key), open: !prefs.closedTabs.includes(x), active: x === prefs.tab, busy: x === 'editor' && busy > 0 })),
    go: (id) => { prefs.closedTabs = prefs.closedTabs.filter((x) => x !== id); prefs.tab = id; savePrefs(); render(); },
    close: (ids) => { if (prefs.tabsLocked) { refuseLocked('tabsLocked'); return; } prefs.closedTabs = [...new Set([...prefs.closedTabs, ...ids])]; savePrefs(); render(); },
    t: (k, v) => tx(k as Key, v), rx, esc,
  });
}

/** Desktop app only: hand the open world's folder to an outside editor or the file manager. The last choice is remembered. */
const EDITOR_KEY = 'map-editor.outside-editor';
async function openOutside(id?: string, anchor?: { x: number; y: number }) {
  if (!desktopBridge?.openInEditor || !world) { notify(tx(world ? 'outsideDesktopOnly' : 'outsideNoWorld'), true); return; }
  const run = async (pick: string, name: string) => {
    try { localStorage.setItem(EDITOR_KEY, pick); } catch { /* not kept */ }
    const err = await desktopBridge!.openInEditor!(pick, world!.path);
    if (err) notify(tx('outsideFailed', { name, e: err }), true); else notify(tx('outsideOpened', { name }));
  };
  const found = await desktopBridge.editors?.().catch(() => []) ?? [];
  const all = [...found, { id: 'files', name: tx('outsideFiles') }];
  const hit = id && all.find((x) => x.id === id);
  if (hit) return run(hit.id, hit.name);
  let last = ''; try { last = localStorage.getItem(EDITOR_KEY) ?? ''; } catch { /* none */ }
  if (!found.length) notify(tx('outsideNone'));
  contextMenu(anchor?.x ?? innerWidth / 2 - 140, anchor?.y ?? 120, tx('outsideTitle'), all.map((x) => [x.name, () => { void run(x.id, x.name); }] as MenuItem), undefined, all.findIndex((x) => x.id === last), true);
}

/** Desktop app only: fills the data folder card in Settings › Backup and history. */
function wireDataFolder(view: HTMLElement) {
  const box = view.querySelector<HTMLElement>('#data-folder'); if (!box || !desktopBridge?.dataFolder) return;
  let where = '';
  void desktopBridge.dataFolder().then((d) => {
    where = d.path; if (!box.isConnected) return;
    box.querySelector('#df-path')!.textContent = d.path; box.querySelector('#df-worlds')!.textContent = d.worlds;
    box.querySelector('#df-size')!.textContent = tx('dataFolderSizeValue', { size: d.bytes < 1e5 ? `${Math.max(1, Math.round(d.bytes / 1e3))} kB` : `${(d.bytes / 1e6).toFixed(1)} MB`, n: d.files });
  }, (e) => { box.querySelector('#df-path')!.textContent = (e as Error).message; });
  box.querySelector('#df-open')!.addEventListener('click', async () => { const err = await desktopBridge!.openDataRoot?.(); if (err) notify(err, true); });
  const wf = box.querySelector<HTMLElement>('#wf-list');
  const drawFolders = (folders: string[]) => {
    if (!wf) return;
    wf.innerHTML = folders.length ? folders.map((f, i) => `<li><code>${esc(f)}</code><md-text-button data-wf="${i}">${esc(tx('worldsFolderRemove'))}</md-text-button></li>`).join('') : `<li class="muted">${esc(tx('worldsFoldersNone'))}</li>`;
    wf.querySelectorAll<HTMLElement>('[data-wf]').forEach((b) => b.addEventListener('click', async () => { const r = await desktopBridge!.worldsFolder!(folders[Number(b.dataset.wf)]); drawFolders(r.folders); notify(tx('worldsFolderRemoved')); }));
  };
  if (wf) void desktopBridge.dataFolder().then((d) => drawFolders(d.worldsFolders ?? []), () => undefined);
  box.querySelector('#wf-add')?.addEventListener('click', async () => { const r = await desktopBridge!.worldsFolder!(); if (r.error) notify(r.error, true); else if (r.error === undefined) notify(tx('worldsFolderAdded')); drawFolders(r.folders); });
  const status = box.querySelector<HTMLElement>('#df-status')!;
  void desktopBridge.dataFolder().then((d) => { const b = box.querySelector<HTMLElement>('#df-default'); if (b && d.isDefault === false) { b.hidden = false; box.querySelector('#df-path')!.insertAdjacentHTML('afterend', ` <small class="muted">${esc(tx('dataFolderDefaultIs', { path: d.defaultPath ?? '' }))}</small>`); } }, () => undefined);
  desktopBridge.onDataMove?.((done, total) => { if (status.isConnected) { status.hidden = false; status.textContent = tx('dataFolderMoving', { done, total }); } });
  const move = async (toDefault: boolean) => {
    if (!await askConfirm(tx(toDefault ? 'dataFolderDefaultAsk' : 'dataFolderMoveAsk'), tx('dataFolderMoveOk'))) return;
    status.hidden = false; status.textContent = tx('dataFolderChoosing');
    const r = await desktopBridge!.moveDataFolder!(toDefault);
    if (!r.message) { status.hidden = true; return; } // the folder dialog was cancelled
    status.textContent = r.message;
    if (!r.ok) { notify(r.message, true); return; }
    notify(tx('dataFolderMoved'), false, { label: tx('dataFolderRestart'), run: () => { void desktopBridge!.relaunch?.(); } });
  };
  box.querySelector('#df-move')?.addEventListener('click', () => { void move(false); });
  box.querySelector('#df-default')?.addEventListener('click', () => { void move(true); });
  box.querySelector('#df-copy')!.addEventListener('click', () => { if (where) void navigator.clipboard?.writeText(where).then(() => notify(tx('copied')), () => notify(tx('copyFailed'), true)); });
}

/** A refusal that points at a setting also carries the fix: one button on the message changes that setting on the spot. */
function refuseLocked(which: 'editLock' | 'tabsLocked') {
  const sid = which === 'editLock' ? 'elock' : 'tlock';
  notify(tx(which === 'editLock' ? 'editLocked' : 'tabsLockedRefuse'), true, { label: tx(which === 'editLock' ? 'unlockEditingNow' : 'unlockTabsNow'), run: () => {
    // A setting that is itself locked stays as it is; the lock in Settings has to be lifted first.
    if (prefs.settingsLocked || prefs.lockedSettings.includes(sid)) { notify(tx('settingLockedMsg'), true); return; }
    prefs[which] = false; savePrefs(); render(); notify(tx(which === 'editLock' ? 'editLockOff' : 'tabsUnlockedNow'));
  } });
}

/** Opens the support desk with the facts about this copy that a ticket carries. */
function supportDesk() {
  openSupportDesk({
    context: () => ({ version: health?.version ?? 'unavailable', commit: health?.commit ?? 'unavailable', codeName: health?.codeName?.en, language: prefs.lang, screen: prefs.tab, window: `${innerWidth} × ${innerHeight}`,
      browser: (navigator.userAgent.match(/(Edg|Chrome|Firefox|Safari)\/[\d.]+/) ?? [navigator.userAgent.slice(0, 60)])[0].replace('/', ' ') + (desktopBridge ? ' (desktop app)' : ''), world: world?.edition ?? (world ? 'java' : undefined) }),
    tx: (k, v) => tx(k as Key, v), esc, notify, confirm: (text, ok) => askConfirm(text, ok),
    openData: desktopBridge?.openDataRoot ? () => { void desktopBridge!.openDataRoot!().then((err) => { if (err) notify(err, true); }); } : undefined,
  });
}

/** The colour picker's fixed phrases in Cantonese; English is what the picker ships with. */
const PICKER_YUE: Record<string, string> = { 'Animated rainbow': '彩虹動畫', 'Rainbow speed': '彩虹速度', 'Recent colours': '最近用過嘅顏色', 'Saturation and brightness': '飽和度同亮度', Hue: '色相', Opacity: '不透明度', Name: '名', Copy: '複製', 'No exact CSS name': '冇完全對應嘅 CSS 色名', 'Any colour: name, HEX, rgb(), hsl(), oklch(), cmyk()…': '任何顏色：色名、HEX、rgb()、hsl()、oklch()、cmyk()…',
  'Contrast against the background': '同背景嘅對比度', '(passes 4.5:1 for text)': '（過到文字要求嘅 4.5:1）', '(passes 3:1 for large text and icons only)': '（只過到大字同圖示要求嘅 3:1）', '(too low for text)': '（對文字嚟講太低）',
  'Animated rainbow: cycles every hue. With reduced motion it stays on one hue.': '彩虹動畫：會轉晒所有色相。開咗減少動態就停喺一隻色。' };
const pickerText = (en: string) => { const y = PICKER_YUE[en]; return !y || prefs.lang === 'en' ? en : prefs.lang === 'yue' ? y : `${en} · ${y}`; };

function paletteCommands(): Command[] {
  const go = (t: string) => () => { prefs.closedTabs = prefs.closedTabs.filter((x) => x !== t); prefs.tab = t; savePrefs(); render(); };
  const cmds: Command[] = [];
  for (const t of TABS) cmds.push({ id: `go-${t}`, label: `${tx('open')}: ${tx(t as Key)}`, where: 'Tabs', run: go(t) });
  for (const a of ARTICLES) cmds.push({ id: `doc-${a.slug}`, label: docTitle(a, prefs.lang), where: tx('docs'), run: () => { openDoc(a.slug); go('docs')(); } });
  if (world) for (const [o, k] of Object.entries(TOOL_KEYS) as [keyof typeof TOOL_KEYS, string][]) cmds.push({ id: `tool-${o}`, label: tx(o), where: `${tx('editor')} › Tools`, keys: k, run: () => { go('editor')(); setTimeout(() => selectTool?.(o), 50); } });
  if (world) for (const m of MAP_MODES) cmds.push({ id: `map-${m}`, label: tx(`mode_${m}` as Key), where: `${tx('editor')} › ${tx('mapTools')}`, keys: MAP_MODE_KEYS[m], run: () => { go('editor')(); setTimeout(() => setMapMode?.(m), 50); } });
  if (world) cmds.push({ id: 'undo', label: tx('undo'), where: tx('history'), keys: shownKey(UNDO_KEY), run: () => undoLast() });
  cmds.push({ id: 'dark', label: tx('dark'), where: `${tx('settings')} › Appearance`, toggle: { get: () => prefs.dark, set: (v) => { prefs.dark = v; savePrefs(); applyTheme(); } } });
  cmds.push({ id: 'large-text', label: tx('largeText'), where: `${tx('settings')} › ${tx('secComfort')}`, toggle: { get: () => prefs.largeText, set: (v) => { prefs.largeText = v; savePrefs(); applyTheme(); } } });
  cmds.push({ id: 'edit-lock', label: tx('editLock'), where: `${tx('settings')} › ${tx('secComfort')}`, toggle: { get: () => prefs.editLock, set: (v) => { prefs.editLock = v; savePrefs(); applyTheme(); } } });
  cmds.push({ id: 'focus-mode', label: tx('focusMode'), where: `${tx('settings')} › ${tx('secComfort')}`, toggle: { get: () => prefs.focusMode, set: (v) => { prefs.focusMode = v; if (v) prefs.reduceMotion = true; savePrefs(); applyTheme(); } } });
  cmds.push({ id: 'narrate', label: tx('narrate'), where: `${tx('settings')} › ${tx('secSounds')}`, toggle: { get: () => prefs.narrate, set: (v) => { prefs.narrate = v; savePrefs(); } } });
  cmds.push({ id: 'sounds', label: tx('soundEffects'), where: `${tx('settings')} › ${tx('secSounds')}`, toggle: { get: () => prefs.sounds, set: (v) => { prefs.sounds = v; savePrefs(); applyTheme(); } } });
  cmds.push({ id: 'tour', label: tx('tourTake'), where: tx('help'), run: () => takeTour('app') });
  cmds.push({ id: 'tour-page', label: tx('tourThisPage'), where: `${tx('help')} › ${tx(prefs.tab as Key)}`, run: () => takeTour(prefs.tab as Tab) });
  cmds.push({ id: 'tab-search', label: tx('tabSearch'), where: 'Tabs', run: () => tabSearch() });
  cmds.push({ id: 'open-every-tab', label: tx('openEveryTab'), where: 'Tabs', run: () => { prefs.closedTabs = []; savePrefs(); render(); } });
  cmds.push({ id: 'reset-layouts', label: tx('resetLayouts'), where: `${tx('settings')} › ${tx('secAppearance')}`, run: () => { resetLayout(); notify(tx('resetLayoutsDone')); render(); } });
  cmds.push({ id: 'check-updates', label: tx('updCheck'), where: `${tx('about')}`, run: () => { void checkForUpdates(); } });
  for (const e of extCache) if (e.enabled) for (const c of e.commands) cmds.push({ id: `ext-${e.id}-${c.id}`, label: c.title, where: `${tx('secExtensions')} › ${e.name}`, run: () => { void runExtension(e.id, c.id); } });
  cmds.push({ id: 'dim-sum', label: tx('dimSumNow'), where: `${tx('settings')} › ${tx('secAppearance')}`, run: () => { void dimSumSurprise(true); } });
  cmds.push({ id: 'dim-sum-toggle', label: tx('dimSum'), where: `${tx('settings')} › ${tx('secAppearance')}`, toggle: { get: () => prefs.dimSum, set: (v) => { prefs.dimSum = v; savePrefs(); } } });
  cmds.push({ id: 'motion', label: tx('reduceMotion'), where: `${tx('settings')} › Appearance`, toggle: { get: () => prefs.reduceMotion, set: (v) => { prefs.reduceMotion = v; savePrefs(); applyTheme(); } } });
  for (const [l, label] of [['en', 'English'], ['yue', '粵語'], ['both', 'EN + 粵']] as const) cmds.push({ id: `lang-${l}`, label: `${tx('language')}: ${label}`, where: `${tx('settings')} › ${tx('language')}`, run: () => { prefs.lang = l; savePrefs(); render(); } });
  cmds.push({ id: 'notes', label: tx('notifications'), where: 'Header', run: () => toggleNoteCentre() });
  cmds.push({ id: 'support', label: tx('aboutReport'), where: tx('help'), run: () => supportDesk() });
  if (desktopBridge?.openInEditor && world) cmds.push({ id: 'outside', label: tx('outsideTitle'), where: world.name, run: () => { void openOutside(); } });
  cmds.push({ id: 'welcome', label: tx('welcome'), where: `${tx('settings')}`, run: () => { prefs.onboarded = false; prefs.onboardStep = 0; savePrefs(); render(); } });
  // Every setting can be teleported to (Shift+Enter or the arrow): toggles get it as a second action,
  // and settings that are not switches get a row of their own that teleports.
  const gotoOf: Record<string, string> = { 'focus-mode': '#focus', dark: '#dark', motion: '#rm', 'large-text': '#lt', sounds: '#snd', 'edit-lock': '#elock', narrate: '#nar', 'dim-sum-toggle': '#ds', 'reset-layouts': '#reset-layouts' };
  for (const c of cmds) { const sel = gotoOf[c.id]; const t = sel && SETTING_TARGETS.find(([x]) => x === sel); if (t) c.goto = () => showSetting(t[0], t[1]); }
  const covered = new Set(Object.values(gotoOf));
  for (const [selector, section, key] of SETTING_TARGETS) {
    if (localOwner && section === 'account') continue;
    if (covered.has(selector)) continue;
    cmds.push({ id: `set-${selector.replace(/\W/g, '')}`, label: tx(key), where: `${tx('settings')} › ${tx(SECTION_KEY[section])}`, run: () => showSetting(selector, section), goto: () => showSetting(selector, section) });
  }
  // A setting locked in Settings is locked here too: its row says so instead of switching.
  const SWITCH_OF: Record<string, string> = { 'focus-mode': 'focus', dark: 'dark', motion: 'rm', 'large-text': 'lt', sounds: 'snd', 'edit-lock': 'elock', narrate: 'nar', 'dim-sum-toggle': 'ds' };
  for (const c of cmds) {
    const sid = SWITCH_OF[c.id];
    if (c.toggle && ((sid && prefs.lockedSettings.includes(sid)) || prefs.settingsLocked)) { c.where = `${c.where} · ${tx('lockedSettings')}`; c.toggle = { get: c.toggle.get, set: () => notify(tx('settingLocked'), true, {
      // The refusal carries the way through: unlock here (with the usual unlock question), then change it.
      label: tx('unlockSetting', { name: '' }).trim() || 'Unlock', run: async () => {
        if (!await askUnlock(c.label)) return;
        if (prefs.settingsLocked) prefs.settingsLocked = false; else if (sid) prefs.lockedSettings = prefs.lockedSettings.filter((x) => x !== sid);
        savePrefs(); render(); notify(tx('settingUnlockedMsg'));
      } }) }; }
  }
  return cmds;
}

function showPalette() {
  if (!user) return;
  openPalette(paletteCommands, { title: tx('palette'), hint: tx('paletteHint'), none: tx('noMatches') }, rx);
}

// ---------- theme ----------
function applySeed() {
  const root = document.documentElement;
  // The hand-tuned default palette lives in the stylesheet; any other seed generates every M3 colour role.
  for (const p of Array.from({ length: root.style.length }, (_, i) => root.style.item(i))) if (p.startsWith('--md-sys-color-')) root.style.removeProperty(p);
  root.classList.toggle('seed-rainbow', prefs.seed === RAINBOW);
  if (prefs.seed !== DEFAULT_SEED && prefs.seed !== RAINBOW && /^#[0-9a-f]{6}$/i.test(prefs.seed)) {
    applyM3Theme(themeFromSourceColor(argbFromHex(prefs.seed)), { target: root, dark: prefs.dark });
  }
  applyRainbowSpeed(prefs.rainbowSpeed);
}

function applyTheme() {
  applySeed();
  document.documentElement.dataset.theme = (scheduledDark() ?? prefs.dark) ? 'dark' : 'light';
  document.documentElement.classList.toggle('edit-locked', prefs.editLock);
  document.documentElement.classList.toggle('reduce-motion', prefs.reduceMotion);
  document.documentElement.classList.toggle('large-text', prefs.largeText);
  document.documentElement.classList.toggle('focus-mode', prefs.focusMode);
  // Per-element appearance: each part can take its own tone of the theme.
  for (const [el] of TONE_ELEMENTS) { const v = prefs.tones?.[el]; if (v && TONES.includes(v)) document.documentElement.dataset[`tone${el[0].toUpperCase()}${el.slice(1)}`] = v; else delete document.documentElement.dataset[`tone${el[0].toUpperCase()}${el.slice(1)}`]; }
  document.documentElement.classList.toggle('school-mode', prefs.schoolMode);
  if (wordingOff !== prefs.schoolMode) applyWording();
  configureSounds(prefs.sounds && !quiet(), prefs.soundVolume / 100);
  document.documentElement.dataset.lang = prefs.lang; document.documentElement.lang = prefs.lang === 'yue' ? 'zh-Hant-HK' : 'en';
  paintTitleBar();
}

/** In the desktop app the header is the title bar: the system's window buttons take the header's colours. */
function paintTitleBar() {
  if (!desktopBridge?.titleBarColors) return;
  const root = document.documentElement;
  root.classList.add('desktop-frame');
  const tone = root.dataset.toneHeader;
  const [back, text] = tone && tone !== 'surface' ? [`${tone}-container`, `on-${tone}-container`] : [tone === 'surface' ? 'surface-container-high' : 'surface', 'on-surface'];
  const colour = (name: string) => getComputedStyle(root).getPropertyValue(`--md-sys-color-${name}`).trim();
  void desktopBridge.titleBarColors(colour(back), colour(text)).catch(() => undefined);
}

function provenance() {
  if (!health || !health.builtAt) return tx('provenanceMissing');
  const d = new Date(health.builtAt);
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const tz = `UTC${off >= 0 ? '+' : '−'}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  const stamp = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${tz}`;
  return tx('version', { v: health.version, t: stamp });
}

// ---------- shell ----------
const ico = (d: string) => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TAB_ICON: Record<Tab, string> = {
  worlds: ico('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'),
  editor: ico('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M9 3v18"/>'),
  history: ico('<path d="M3 12a9 9 0 103-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>'),
  settings: ico('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z"/>'),
  about: ico('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  docs: ico('<path d="M5 4h10a3 3 0 013 3v13H8a3 3 0 01-3-3z"/><path d="M9 9h6M9 13h6"/>'),
  tools: ico('<path d="M14.7 6.3a4 4 0 00-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 005.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/>'),
};

// Dim sum surprise: a 1 in 10 chance per start once setup is done, never during setup or an error.
// Non-blocking corner card that closes itself after 9 s (held while hovered or focused).
// Extension commands appear in the palette once their extension is switched on.
type ExtInfo = { id: string; name: string; version: string; description?: string; builtIn: boolean; enabled: boolean; needsConsent: boolean; error?: string; permissions: string[]; permissionKey?: string; commands: Array<{ id: string; title: string }> };
let extCache: ExtInfo[] = [];
type ExtState = { list: ExtInfo[]; perms: Record<string, string>; masterOn: boolean; canAddFolder: boolean; folder?: string };
async function loadExtensions(): Promise<ExtState> {
  const r = await api<{ extensions: ExtInfo[]; permissions: Record<string, string>; masterOn: boolean; canAddFolder: boolean; folder?: string }>('/api/extensions');
  extCache = r.masterOn ? r.extensions : [];
  return { list: r.extensions, perms: r.permissions, masterOn: r.masterOn, canAddFolder: r.canAddFolder, folder: r.folder };
}
async function runExtension(id: string, command: string) {
  if (!world) { notify(tx('extNeedsWorld'), true); return; }
  if (prefs.editLock) { refuseLocked('editLock'); return; }
  try {
    const r = await api<{ message: string; applied: number; changed: number }>('/api/extensions/run', { method: 'POST', body: { id, command, selection: { dimension: dim, box: { ...sel } } } });
    if (r.applied) { play('success'); document.dispatchEvent(new Event('history-changed')); }
    notify(r.applied ? tx('extApplied', { message: r.message, n: r.changed.toLocaleString('en') }) : r.message || tx('extDone'), false, r.applied ? { label: tx('history'), run: () => { prefs.tab = 'history'; render(); } } : undefined);
    if (r.applied && prefs.tab === 'editor') render();
  } catch (e) { notify((e as Error).message, true); }
}

let surprised = false;
async function dimSumSurprise(force = false) {
  if (!force && (surprised || !prefs.dimSum || prefs.focusMode || prefs.schoolMode || !user || !prefs.onboarded || Math.random() >= 0.1)) return;
  surprised = true;
  type R = { dish: { id: string; name: { en: string; zhHant: string }; jyutping?: string; description: { en: string; yue: string }; alt?: { en: string; yue: string } }; total: number; revision: string };
  let r: R;
  try { r = await api<R>('/api/dimsum/random'); } catch (e) { if (force) notify(tx('dimSumOffline'), true); return; }
  document.querySelector('.dimsum')?.remove();
  const d = r.dish;
  const desc = prefs.lang === 'yue' ? d.description.yue : prefs.lang === 'both' ? `${d.description.en} ${d.description.yue}` : d.description.en;
  const alt = prefs.lang === 'yue' ? d.alt?.yue : d.alt?.en;
  const el = document.createElement('aside');
  el.className = 'dimsum'; el.setAttribute('role', 'status'); el.setAttribute('aria-label', tx('dimSum'));
  el.innerHTML = `<div class="ds-photo" role="img" aria-label="${esc(tx('dimSumNoImage'))}${alt ? `: ${esc(alt)}` : ''}"><span class="ds-steamer" aria-hidden="true"><i></i><i></i><i></i></span><small>${esc(tx('dimSumNoImage'))}</small></div>
    <div class="ds-body"><small class="ds-kicker">${esc(tx('dimSum'))}</small><b class="ds-en">${esc(d.name.en)}</b><span class="ds-zh" lang="zh-Hant-HK">${esc(d.name.zhHant)}${d.jyutping ? ` <em>${esc(d.jyutping)}</em>` : ''}</span>
    <p>${esc(desc)}</p><small class="ds-src">${esc(tx('dimSumSource', { n: r.total.toLocaleString('en') }))}</small></div>
    <md-icon-button class="ds-close" aria-label="${esc(tx('close'))}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></md-icon-button>`;
  const close = () => { clearTimeout(timer); el.remove(); };
  let timer = setTimeout(close, 9000);
  const hold = () => clearTimeout(timer);
  el.addEventListener('pointerenter', hold); el.addEventListener('focusin', hold);
  el.addEventListener('pointerleave', () => { timer = setTimeout(close, 4000); });
  el.querySelector('.ds-close')!.addEventListener('click', close);
  document.body.append(el);
}

// ---------- guided tours ----------
const goTab = (t: Tab) => () => { prefs.closedTabs = prefs.closedTabs.filter((x) => x !== t); prefs.tab = t; savePrefs(); render(); };
const tabsTarget = () => (matchMedia('(max-width: 720px)').matches ? '.bottom-nav' : '.tabs');
function tourSteps(name: 'app' | Tab): TourStep[] {
  const needWorld = { text: tx('tourNeedWorld'), label: tx('tourOpenWorlds'), reveal: goTab('worlds') };
  const s = (target: string, k: string, missing?: TourStep['missing']): TourStep => ({ target, title: tx(`tour_${k}_t` as Key), body: tx(`tour_${k}_b` as Key), missing });
  switch (name) {
    case 'worlds': return [s('#upload-label', 'upload', { text: tx('tourNotHere'), label: tx('tourOpenWorlds'), reveal: goTab('worlds') }), s('#new', 'newworld', { text: tx('tourNotHere'), label: tx('tourOpenWorlds'), reveal: goTab('worlds') }), s('.world-card, .empty-world', 'cards', { text: tx('tourNotHere'), label: tx('tourOpenWorlds'), reveal: goTab('worlds') })];
    case 'editor': return [s('#map', 'map', needWorld), s('#ops', 'tools', needWorld), s('.coords-grid', 'coords', needWorld), s('#run', 'run', needWorld), s('#undo', 'undo', needWorld)];
    case 'history': return [s('[data-search=history-search]', 'hsearch', needWorld), s('.h-filters', 'hdates', needWorld), s('#h md-chip-set', 'hchips', needWorld), s('#h md-list', 'hlist', needWorld)];
    case 'settings': return [s('.set-nav [role=tablist]', 'ssections', { text: tx('tourNotHere'), label: tx('tourOpenSettings'), reveal: goTab('settings') }), s('[data-search=settings-search]', 'ssearch', { text: tx('tourNotHere'), label: tx('tourOpenSettings'), reveal: goTab('settings') })];
    case 'tools': return [s('#tb64', 'tbase64', { text: tx('tourNotHere'), label: tx('tools'), reveal: goTab('tools') }), s('#tts', 'ttypes', { text: tx('tourNotHere'), label: tx('tools'), reveal: goTab('tools') }), s('#tco', 'tcoords', { text: tx('tourNotHere'), label: tx('tools'), reveal: goTab('tools') })];
    case 'about': return [s('.about-stats', 'aversion', { text: tx('tourNotHere'), label: tx('tourOpenAbout'), reveal: goTab('about') }), s('[data-search=changelog-search]', 'achangelog', { text: tx('tourNotHere'), label: tx('tourOpenAbout'), reveal: goTab('about') })];
    default: return [s('#cmd', 'palette'), s('.top md-chip-set, .set-langs', 'language', { text: tx('tourLangHidden'), label: tx('tourOpenSettings'), reveal: () => { prefs.settingsSection = 'language'; goTab('settings')(); } }), s('#bell', 'bell'), s(tabsTarget(), 'tabs'), s('#tour-help', 'help')];
  }
}
function offerTour() {
  if (prefs.tourOffered) return;
  prefs.tourOffered = true; savePrefs();
  setTimeout(() => notify(tx('tourOffer'), false, { label: tx('tourTake'), run: () => takeTour('app') }), 600);
}
function takeTour(name: 'app' | Tab = 'app', start = 0) {
  const steps = tourSteps(name);
  const label = name === 'app' ? tx('tourWhole') : tx(name as Key);
  startTour(label, steps, { stepOf: (n, m, tour) => { if (prefs.lang !== 'both') return tx('tourStepOf', { n, m, tour }); const [a, b = a] = tour.split(' · '); return `${tr({ ...prefs, lang: 'en' }, 'tourStepOf', { n, m, tour: a })} · ${tr({ ...prefs, lang: 'yue' }, 'tourStepOf', { n, m, tour: b })}`; }, back: tx('back'), skip: tx('tourSkip'), next: tx('next'), done: tx('tourDone'), close: tx('close'), notHere: tx('tourNotHere') }, {
    start,
    onStep: (i) => { prefs.tourResume = { name, step: i }; savePrefs(); },
    onEnd: (finished) => { prefs.tourOffered = true; if (finished) prefs.tourResume = null; savePrefs(); },
  });
}
function resumeOrStartTour() { const r = prefs.tourResume; if (r) takeTour(r.name as 'app' | Tab, r.step); else takeTour('app'); }

function updateText(u: UpdState | undefined): string {
  if (!desktopBridge?.updates) return tx('updWeb');
  if (!u) return tx('updIdle');
  switch (u.state) {
    case 'disabled': return u.reason;
    case 'checking': return tx('updChecking');
    case 'downloading': return tx('updDownloading');
    case 'none': return tx('updNone');
    case 'ready': return tx('updReady', { v: u.version });
    case 'error': return tx('updError', { e: u.message });
    default: return tx('updIdle');
  }
}
function updateBanner() {
  const el = document.getElementById('update-banner');
  if (!el) return;
  // Update coming soon: a quiet card while the download runs. Hide keeps it away until the next download.
  if (upd?.state === 'downloading' && !updSoonHidden) {
    el.hidden = false;
    el.classList.add('soon');
    el.innerHTML = `<span class="ub-icon" aria-hidden="true">↓</span><span class="ub-text"><b>${esc(tx('updSoon'))}</b><small>${esc(tx('updSoonBody'))}</small>
      <md-linear-progress indeterminate aria-label="${esc(tx('updSoon'))}"></md-linear-progress></span><md-text-button id="ub-hide">${esc(tx('updHide'))}</md-text-button>`;
    el.querySelector('#ub-hide')!.addEventListener('click', () => { updSoonHidden = true; updateBanner(); document.getElementById('cmd')?.focus(); });
    return;
  }
  el.classList.remove('soon');
  if (!upd || upd.state !== 'ready' || updLater) { el.hidden = true; el.innerHTML = ''; return; }
  const u = upd;
  el.hidden = false;
  el.innerHTML = `<span class="ub-icon" aria-hidden="true">↻</span><span class="ub-text"><b>${esc(tx('updReady', { v: u.version }))}</b><small>${esc(tx('updUnsigned'))}</small></span>
    <a href="${esc(u.notes)}" target="_blank" rel="noopener">${esc(tx('updNotes'))}</a>
    <md-text-button id="ub-later">${esc(tx('updLater'))}</md-text-button><md-filled-button id="ub-restart">${esc(tx('updRestart'))}</md-filled-button>`;
  el.querySelector('#ub-later')!.addEventListener('click', () => { updLater = true; updateBanner(); document.getElementById('cmd')?.focus(); });
  el.querySelector('#ub-restart')!.addEventListener('click', async () => {
    if (busy) { notify(tx('updBusy'), true); return; }
    if (!await desktopBridge!.updates!.restart()) notify(txWith('updError', { e: 'updNotReady' }), true);
  });
}
async function checkForUpdates() {
  if (!desktopBridge?.updates) { notify(tx('updWeb')); return; }
  updLater = false;
  upd = await desktopBridge.updates.check();
  notify(updateText(upd), upd.state === 'error');
  if (prefs.tab === 'about') render(); else updateBanner();
}

function helpMenu(anchor: HTMLElement) {
  document.querySelector('.help-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'help-menu'; m.setAttribute('role', 'menu'); m.setAttribute('aria-label', tx('help'));
  const items: Array<[string, () => void]> = [[tx('tourTake'), () => takeTour('app')], [tx('tourThisPage'), () => takeTour(prefs.tab as Tab)], ...(prefs.tourResume ? [[tx('tourResume'), resumeOrStartTour] as [string, () => void]] : []), [tx('paletteHint'), () => showPalette()], [tx('aboutReport'), () => supportDesk()]];
  m.innerHTML = items.map(([label], i) => `<button role="menuitem" data-i="${i}">${esc(label)}</button>`).join('');
  const r = anchor.getBoundingClientRect();
  Object.assign(m.style, { top: `${r.bottom + 6}px`, right: `${Math.max(8, innerWidth - r.right)}px` });
  document.body.append(m);
  const close = () => { m.remove(); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true); };
  const outside = (e: Event) => { if (!m.contains(e.target as Node)) close(); };
  const key = (e: KeyboardEvent) => {
    const b = Array.from(m.querySelectorAll<HTMLElement>('button')); const k = b.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { e.preventDefault(); close(); anchor.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); b[(k + 1) % b.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); b[(k - 1 + b.length) % b.length].focus(); }
  };
  document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true);
  m.querySelectorAll<HTMLElement>('button').forEach((b) => b.addEventListener('click', () => { close(); items[Number(b.dataset.i)][1](); }));
  m.querySelector<HTMLElement>('button')?.focus();
}

/** The name this copy of the app goes by: the one chosen in Settings, or the built-in name. */
let rememberedName: string | undefined;
const appName = () => prefs.appName.trim().slice(0, 40) || tx('appName');
/** One emoji in front of a dialog headline, only when the person switched that on. */
const emo = (e: string, text: string) => (prefs.emojiDialogs && !prefs.schoolMode ? `${e} ${text}` : text);
const RAIL_ICONS: Record<string, string> = { worlds: 'globe', editor: 'map', history: 'undo', tools: 'wrench', docs: 'book', settings: 'sliders', about: 'info' };
function shell() {
  const app = document.getElementById('app')!;
  // Redrawing must not lose messages that are still showing, and must let go of the notes editor
  // properly: an editor left behind keeps listening for window resizes and then fails.
  const keptToasts = Array.from(document.querySelectorAll<HTMLElement>('#toasts > .toast'));
  try { (window as unknown as { tinymce?: { remove: () => void } }).tinymce?.remove(); } catch { /* nothing to remove */ }
  document.title = world ? `${world.name} · ${appName()}` : appName();
  // Desktop app: keep the owner's name where the window can read it before the page has loaded next time.
  if (desktopBridge?.rememberName && rememberedName !== prefs.appName) { rememberedName = prefs.appName; void desktopBridge.rememberName(prefs.appName).catch(() => undefined); }
  const open = TABS.filter((x) => !prefs.closedTabs.includes(x));
  if (!open.includes(prefs.tab as Tab)) prefs.tab = open[0] ?? 'worlds';
  app.innerHTML = `
    <header class="top">
      <div class="brand"><div class="logo${customLogo() ? ' custom' : ''}" aria-hidden="true"${customLogo() ? ` style="background-image:url(${customLogo()})"` : ''}></div>
        <div><div class="md-typescale-headline-medium title">${esc(world?.name ?? appName())}</div>
        <div class="md-typescale-body-small muted" id="prov">${esc(provenance())}</div></div></div>
      <button class="search-pill" id="cmd" aria-keyshortcuts="Control+Shift+F"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><span>${esc(tx('paletteHint'))}</span><kbd>Ctrl Shift F</kbd></button>
      <md-chip-set aria-label="${esc(tx('language'))}">
        ${(['en', 'yue', 'both'] as Lang[]).map((l) => `<md-filter-chip data-lang="${l}" label="${l === 'en' ? 'English' : l === 'yue' ? '粵語' : 'EN + 粵'}" ${prefs.lang === l ? 'selected' : ''}></md-filter-chip>`).join('')}
      </md-chip-set>
      ${user && prefs.onboarded ? `<md-icon-button id="tour-help" aria-label="${esc(tx('help'))}" title="${esc(tx('help'))}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.7-2.5 2-2.5 4M12 17h.01"/></svg></md-icon-button>` : ''}
      ${user ? `<span class="bell-wrap"><md-icon-button id="bell" aria-label="${esc(tx('notifications'))}${notes.length ? `, ${notes.length}` : ''}"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M6 8a6 6 0 1112 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21h4"/></svg></md-icon-button>${notes.length ? `<span class="badge">${notes.length}</span>` : ''}</span>` : ''}
      ${user && !localOwner ? `<md-outlined-button id="logout" data-icon="user" title="${esc(tx('acctOpen', { name: user.name }))}" aria-label="${esc(tx('acctOpen', { name: user.name }))}" aria-haspopup="menu"><span class="acct-name">${esc(user.name)}</span></md-outlined-button>` : ''}
    </header>
    <div id="update-banner" class="update-banner" role="region" aria-label="${esc(tx('updateRegion'))}" hidden></div>
    <div class="body">
      ${user && prefs.onboarded ? `<nav class="tabs rail" aria-label="Tabs"><div class="rail-list" role="tablist" aria-orientation="vertical">
        ${open.map((x) => `<div class="rail-item ${x === prefs.tab ? 'active' : ''}"><button type="button" role="tab" aria-selected="${x === prefs.tab}" data-tab="${x}" class="rail-btn"><span class="rail-ico" aria-hidden="true">${iconSvg(RAIL_ICONS[x] ?? 'next', 24)}</span><span class="rail-lbl">${esc(tx(x as Key))}</span></button>${x === prefs.tab && !prefs.tabsLocked ? `<button type="button" class="rail-x" data-close="${x}" aria-label="${esc(tx('close'))}: ${esc(tx(x as Key))}" title="${esc(tx('close'))}">${iconSvg('x', 14)}</button>` : ''}</div>`).join('')}
        </div>
        <div class="tab-tools"><button type="button" class="rail-tool" id="tab-find" aria-label="${esc(tx('tabSearch'))}" title="${esc(tx('tabSearch'))}">${iconSvg('search', 20)}</button><button type="button" class="rail-tool" id="tab-new" aria-haspopup="menu" aria-label="${esc(tx('newTab'))}" title="${esc(tx('newTab'))}">${iconSvg('plus', 20)}</button>${prefs.closedTabs.length ? `<button type="button" class="rail-tool" id="open-all" aria-label="${esc(tx('openEveryTab'))}" title="${esc(tx('openEveryTab'))}">${iconSvg('list', 20)}</button>` : ''}</div>
      </nav>` : ''}
      <main id="view" class="view" role="tabpanel"></main>
    </div>
    ${user && prefs.onboarded ? `<nav class="bottom-nav" aria-label="${esc(tx('destinations'))}">${open.map((x) => `<button data-tab="${x}" ${x === prefs.tab ? 'aria-current="page"' : ''}><span class="pill">${TAB_ICON[x]}</span><span class="bn-label">${tx(x as Key).split(' · ').map((part) => `<span>${esc(part)}</span>`).join('')}</span></button>`).join('')}${prefs.closedTabs.some((x) => (TABS as readonly string[]).includes(x)) ? `<button type="button" id="tab-new-phone" aria-haspopup="menu"><span class="pill">${iconSvg('plus', 22)}</span><span class="bn-label"><span>${esc(tx('newTab'))}</span></span></button>` : ''}</nav>` : ''}
    <div id="toasts" class="toasts" aria-live="polite"></div>`;
  if (keptToasts.length) app.querySelector('#toasts')!.append(...keptToasts);
  app.querySelectorAll<HTMLElement>('[data-lang]').forEach((c) => c.addEventListener('click', () => { prefs.lang = c.dataset.lang as Lang; savePrefs(); render(); }));
  app.querySelectorAll<HTMLElement>('[data-tab]').forEach((c) => c.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('[data-close]')) return; prefs.tab = c.dataset.tab!; savePrefs(); render(); }));
  app.querySelectorAll<HTMLElement>('[data-close]').forEach((c) => c.addEventListener('click', () => { prefs.closedTabs.push(c.dataset.close!); savePrefs(); render(); }));
  app.querySelector('#open-all')?.addEventListener('click', () => { prefs.closedTabs = []; savePrefs(); render(); });
  // New tab: a catalogue of every tab. Closed ones come first and open again one at a time.
  app.querySelectorAll<HTMLElement>('#tab-new, #tab-new-phone').forEach((b) => b.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement; const r = btn.getBoundingClientRect(); const up = btn.id === 'tab-new-phone';
    const closed = TABS.filter((x) => prefs.closedTabs.includes(x)), openNow = TABS.filter((x) => !prefs.closedTabs.includes(x));
    contextMenu(up ? 8 : r.left, up ? Math.max(8, r.top - 8 - 56 * (TABS.length + 2)) : r.bottom + 4, tx('newTabMenu'), [
      ...closed.map((x) => [tx('newTabOpen', { tab: tx(x as Key) }), goTab(x)] as [string, () => void]),
      ...(closed.length > 1 ? [[tx('openEveryTab'), () => { prefs.closedTabs = []; savePrefs(); render(); }] as [string, () => void]] : []),
      ...openNow.map((x) => [tx('newTabGo', { tab: tx(x as Key) }), goTab(x)] as [string, () => void]),
    ], btn, -1, true);
  }));
  app.querySelector('#tab-find')?.addEventListener('click', () => tabSearch());
  app.querySelector('#cmd')?.addEventListener('click', () => showPalette());
  app.querySelector('#bell')?.addEventListener('click', () => toggleNoteCentre());
  app.querySelector('#tour-help')?.addEventListener('click', (e) => helpMenu(e.currentTarget as HTMLElement));
  updateBanner();
  // The account button opens a small menu; signing out is a choice in it, not what a tap on your own name does.
  app.querySelector<HTMLElement>('#logout')?.addEventListener('click', (e) => {
    const btn = e.currentTarget as HTMLElement; const r = btn.getBoundingClientRect();
    contextMenu(r.left, r.bottom + 4, tx('acctMenu', { name: user?.name ?? '' }), [
      [tx('secAccount'), () => showSetting('#pk-add', 'account')],
      [tx('acctSignOut'), async () => { await api('/api/auth/logout', { method: 'POST', body: {} }); user = null; render(); }],
    ], btn, -1, true);
  });
}

async function render(): Promise<void> {
  applyTheme();
  shell();
  const view = document.getElementById('view')!;
  if (!user) return authView(view);
  if (!prefs.onboarded) {
    onboarding(view, {
      tx, esc, prefs, pickerText, api, step: prefs.onboardStep,
      save: (step) => { prefs.onboardStep = step; savePrefs(); },
      apply: () => { savePrefs(); applyTheme(); },
      relabel: () => { savePrefs(); applyTheme(); shell(); return document.getElementById('view')!; },
      done: () => { prefs.onboarded = true; prefs.tab = 'worlds'; savePrefs(); render(); offerTour(); },
    });
    return;
  }
  switch (prefs.tab as Tab) {
    case 'worlds': return worldsScreen(view);
    case 'editor': return editorView(view);
    case 'history': return historyView(view);
    case 'settings': return settingsView(view);
    case 'about': return aboutView(view);
    case 'docs': return docsView(view, { lang: prefs.lang, tx: (k, v) => tx(k as Key, v), esc, rx });
    case 'tools': return toolsView(view, (k, v) => tx(k as Key, v), esc, notify);
  }
}

// ---------- views ----------
function authView(view: HTMLElement) {
  const owner = !hasOwner;
  const point = (icon: string, key: Key) => `<li><span class="auth-ico" aria-hidden="true">${iconSvg(icon, 22)}</span><span>${esc(tx(key))}</span></li>`;
  view.innerHTML = `<div class="auth-split"><aside class="auth-hero">
      <div class="auth-blocks" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => `<i style="--i:${i}"></i>`).join('')}</div>
      <p class="auth-kicker">${esc(appName())}</p>
      <h2>${esc(tx('authHero'))}</h2>
      <ul>${point('undo', 'authPoint1')}${point('cube', 'authPoint2')}${point('lock', 'authPoint3')}</ul></aside>
    <section class="card narrow auth-card">
    <h1 class="md-typescale-display-small">${esc(owner ? tx('createOwner') : tx('signIn'))}</h1>
    ${owner ? `<p class="md-typescale-body-large muted">${esc(tx('ownerNote'))}</p>` : ''}
    <form id="auth" class="stack">
      <md-outlined-text-field name="name" label="${esc(tx('displayName'))}" required maxlength="40"></md-outlined-text-field>
      <md-outlined-text-field name="password" type="password" label="${esc(tx('password'))}" required minlength="10"></md-outlined-text-field>
      <md-outlined-text-field name="code" label="${esc(tx('totpCode'))}" inputmode="numeric" autocomplete="one-time-code" maxlength="6" hidden></md-outlined-text-field>
      <md-filled-button type="submit">${esc(owner ? tx('createOwner') : tx('signIn'))}</md-filled-button>
    </form>
    ${!owner && hasPasskeys ? (passkeysUsable() ? `<div class="or-line" aria-hidden="true"><span>${esc(tx('or'))}</span></div><md-outlined-button id="pk-signin" class="pk-signin"><svg slot="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="8" cy="9" r="4"/><path d="M2 21a6 6 0 0112 0M15 11h7M19 11v4M22 11v2"/></svg>${esc(tx('pkSignIn'))}</md-outlined-button>` : `<p class="muted">${esc(tx('pkInsecure'))}</p>`) : ''}</section></div>`;
  view.querySelector('#pk-signin')?.addEventListener('click', async () => {
    try {
      const { options, ticket } = await api<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON']; ticket: string }>('/api/auth/passkey/options', { method: 'POST', body: {} });
      const response = await startAuthentication({ optionsJSON: options });
      user = await api('/api/auth/passkey/verify', { method: 'POST', body: { ticket, response } });
      loadExtensions().catch(() => undefined);
      play('success'); render();
    } catch (err) { notify((err as Error).name === 'NotAllowedError' ? tx('pkCancelled') : (err as Error).message, true); }
  });
  view.querySelector('#auth')!.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target as HTMLFormElement;
    const val = (n: string) => (f.querySelector(`[name=${n}]`) as HTMLInputElement).value;
    try {
      const codeField = f.querySelector<HTMLElement>('[name=code]')!;
      try {
        user = await api(owner ? '/api/auth/register' : '/api/auth/login', { method: 'POST', body: { name: val('name'), password: val('password'), ...(codeField.hidden ? {} : { code: val('code') }) } });
      } catch (err) {
        // The password was right and an authenticator is set up: ask for the code, keeping what was typed.
        if ((err as { data?: { needCode?: boolean } }).data?.needCode) { codeField.hidden = false; (codeField as HTMLInputElement).focus(); notify(tx('totpNeeded')); return; }
        throw err;
      }
      loadExtensions().catch(() => undefined);
      hasOwner = true; render();
    } catch (err) { notify((err as Error).message, true); if (/owner/.test((err as Error).message)) { hasOwner = true; render(); } }
  });
}

function worldsScreen(view: HTMLElement) {
  return worldsView(view, {
    rx,
    api, notify, tx, esc, play, takeovers: () => prefs.takeovers,
    confirm: (text, ok) => askConfirm(text, ok, true, tx('binConfirmTitle')),
    browse: desktopBridge?.pickFolder,
    open: async (w) => {
      const r = await api('/api/worlds/open', { method: 'POST', body: { path: w.path } });
      world = { ...r.info }; dim = 'overworld'; fitPending = true; mapView = undefined; flyCamera = undefined; pickedBlocks = []; worldBlocks = [];
      const sp = world!.spawn ?? { x: 0, y: 64, z: 0 };
      Object.assign(sel, { x1: sp.x - 8, y1: sp.y - 1, z1: sp.z - 8, x2: sp.x + 7, y2: sp.y - 1, z2: sp.z + 7 }); prefs.tab = 'editor'; savePrefs(); render(); },
  });
}

// Map view: draws 16 px per chunk column region, pans with drag, selects with Shift+drag.
let syncSel: (() => void) | undefined;
let setMapMode: ((m: MapMode) => void) | undefined;
let selectTool: ((op: string) => void) | undefined;
/** Drops the previous editor map's tiles and listeners when a new one is mounted. */
let disposeMap: (() => void) | undefined;
let disposeFly: (() => void) | undefined;
/** Where the fly view was looking, kept while a world is open. */
let flyCamera: Camera | undefined;
/** The block pictures of the fly view: flat colours until Minecraft's textures are loaded. */
let flyAtlas: Atlas | undefined;

async function undoLast() {
  if (!world) return;
  if (prefs.editLock) { refuseLocked('editLock'); return; }
  try {
    const r = await api<{ undid: string }>('/api/history/undo', { method: 'POST', body: {} });
    notify(tx('undone', { what: r.undid })); play('undo');
    document.dispatchEvent(new Event('history-changed'));
    document.dispatchEvent(new Event('world-changed'));
  } catch (e) { notify((e as Error).message, true); }
}
const sel = { x1: 0, y1: 60, z1: 0, x2: 15, y2: 70, z2: 15 };
let dim = 'overworld';
// Map toolbar modes: what a drag or click on the map does. Shift+drag always selects.
const MAP_MODES = ['pan', 'select', 'pick', 'measure', 'goto'] as const;
const BIOMES = ['plains', 'forest', 'cherry_grove', 'desert', 'snowy_plains', 'jungle', 'swamp', 'mushroom_fields', 'ocean', 'badlands', 'meadow', 'dark_forest'];
type MapMode = typeof MAP_MODES[number];
/** Keys shown in menus come from these, the same values the key handlers use. */
let mapMode: MapMode = 'pan';
/** Blocks in the Block palette panel; picked blocks are added to the front. */
const PALETTE_BLOCKS = ['minecraft:stone_bricks', 'minecraft:oak_planks', 'minecraft:grass_block', 'minecraft:water', 'minecraft:sand', 'minecraft:glass', 'minecraft:deepslate', 'minecraft:cherry_leaves',
  'minecraft:stone', 'minecraft:dirt', 'minecraft:cobblestone', 'minecraft:gold_block', 'minecraft:lava', 'minecraft:snow_block', 'minecraft:spruce_planks', 'minecraft:air'];
let pickedBlocks: string[] = [];
let worldBlocks: string[] = []; // Bedrock: blocks found in the open world so far
async function editorView(view: HTMLElement): Promise<void> {
  if (!world) { prefs.tab = 'worlds'; render(); if (user) notify(tx('editorNeedsWorld')); return; } // say why the screen changed
  const root = document.createElement('div');
  root.innerHTML = `<div class="editor">
    <section class="map card flat"><div class="map-bar">
        <md-chip-set aria-label="Dimension">${(world.dimensions?.length ? world.dimensions : ['overworld']).map((d) => `<md-filter-chip data-dim="${d}" label="${esc(tx(d as Key))}" ${d === dim ? 'selected' : ''}></md-filter-chip>`).join('')}</md-chip-set>
        <span class="spacer"></span><div class="view-switch" role="group" aria-label="${esc(tx('viewSwitch'))}">${(['fly', 'map'] as const).map((v) => `<button type="button" data-view="${v}" aria-pressed="false">${esc(tx(v === 'fly' ? 'viewFly' : 'viewMap'))}</button>`).join('')}</div><md-filled-tonal-button id="undo" title="${esc(shownKey(UNDO_KEY))}" aria-keyshortcuts="${esc(ariaKey(UNDO_KEY))}">${esc(tx('undo'))}</md-filled-tonal-button></div>
      <canvas id="map" role="img" tabindex="0" aria-label="Top-down map"></canvas>
      <canvas id="fly" role="application" tabindex="0" aria-label="${esc(tx('flyView'))}. ${esc(tx('flyHint'))}" hidden></canvas>
      <md-filled-tonal-button id="textures-get" hidden>${esc(tx('texturesGet'))}</md-filled-tonal-button>
      <div class="fly-top" role="toolbar" aria-label="${esc(tx('flyView'))}" hidden><button type="button" id="fly-projection"></button><button type="button" id="fly-location">${esc(tx('flyLocation'))}</button><button type="button" id="fly-speed">${esc(tx('flySpeed'))}</button><button type="button" id="fly-pack" hidden></button><input type="file" id="fly-pack-file" accept=".zip" hidden><button type="button" id="fly-close">${esc(tx('closeWorld'))}</button></div>
      <div class="amulet-tools" role="toolbar" aria-label="${esc(tx('amuletTools'))}" hidden>${AMULET_TOOLS.map((t) => `<button type="button" data-tool="${t}" aria-pressed="false">${esc(tx(`edTool${t[0].toUpperCase()}${t.slice(1)}` as Key))}</button>`).join('')}</div>
      <div class="fly-info" hidden><output id="fly-status"></output><span>${esc(tx('flyHint'))}</span></div>
      <div class="coords md-typescale-body-small" id="coords">x 0 · z 0</div>
      <div class="map-toolbar" role="toolbar" aria-label="${esc(tx('mapTools'))}">
        ${MAP_MODES.map((m) => `<button type="button" data-mode="${m}" aria-pressed="${m === mapMode}" title="${esc(tx(`mode_${m}` as Key))} (${MAP_MODE_KEYS[m]})" aria-label="${esc(tx(`mode_${m}` as Key))}"><span class="lbl">${esc(tx(`mode_${m}` as Key))}</span></button>`).join('')}
      </div>
      <div class="mt-status" id="mt-status" aria-live="polite"></div>
      <form class="goto-form" id="goto" hidden><md-outlined-text-field name="gx" type="number" label="x"></md-outlined-text-field><md-outlined-text-field name="gz" type="number" label="z"></md-outlined-text-field><md-filled-button type="submit">${esc(tx('mode_goto'))}</md-filled-button><md-text-button type="button" id="goto-x">${esc(tx('close'))}</md-text-button></form></section>
    <aside class="card tool">
      <md-chip-set id="ops" role="radiogroup" aria-label="Tools">${(['fill', 'replace', 'delete', 'clone', 'waterlog', 'biome'] as const).filter((o) => world?.edition !== 'bedrock' || (o !== 'waterlog' && o !== 'biome')).map((o, i) => `<md-filter-chip data-op="${o}" label="${esc(tx(o))}" title="${esc(tx(o))} (${TOOL_KEYS[o]})" aria-keyshortcuts="${TOOL_KEYS[o]}" ${i === 0 ? 'selected' : ''}></md-filter-chip>`).join('')}</md-chip-set>
      <div class="coords-grid">${(['x1', 'y1', 'z1', 'x2', 'y2', 'z2'] as const).map((k) => `<md-outlined-text-field type="number" label="${k}" name="${k}" value="${sel[k]}"></md-outlined-text-field>`).join('')}</div>
      <div id="op-fields" class="stack"></div>
      <div class="muted" id="sel-size"></div>
      <md-filled-button id="run"></md-filled-button>
      <section class="structures" aria-label="${esc(tx('structures'))}" ${world?.edition === 'bedrock' ? 'hidden' : ''}><h3>${esc(tx('structures'))}</h3><p class="muted">${esc(tx('structuresNote'))}</p>
        <div class="row-actions"><md-outlined-button id="st-export">${esc(tx('structExport'))}</md-outlined-button><md-outlined-button id="st-place">${esc(tx('structPlace'))}</md-outlined-button><input type="file" id="st-file" accept=".nbt" hidden></div></section>
    </aside></div>`;
  // dockview moves these panels out of root, so every later lookup goes through the panel itself
  const mapEl = root.querySelector<HTMLElement>('.map')!;
  const toolEl = root.querySelector<HTMLElement>('.tool')!;
  let op: 'fill' | 'replace' | 'delete' | 'clone' | 'waterlog' | 'biome' = 'fill';
  const fields = root.querySelector('#op-fields')!;
  const runBtn = root.querySelector('#run')!;
  const size = () => { const n = (a: number, b: number) => Math.abs(b - a) + 1; toolEl.querySelector('#sel-size')!.textContent = tx('selection', { n: (n(sel.x1, sel.x2) * n(sel.y1, sel.y2) * n(sel.z1, sel.z2)).toLocaleString('en') }); };
  const BLOCKS = ['minecraft:stone_bricks', 'minecraft:oak_planks', 'minecraft:glass', 'minecraft:water', 'minecraft:air', 'minecraft:grass_block', 'minecraft:sand', 'minecraft:deepslate', 'minecraft:cherry_leaves', 'minecraft:gold_block'];
  // A Bedrock world takes only its own blocks, so the ready-made Java names are not offered there.
  const bedrockWorld = world?.edition === 'bedrock';
  const chips = (target: string) => bedrockWorld ? `<p class="muted">${esc(tx('bedrockEditorNote'))}</p>` : `<md-chip-set class="block-chips" aria-label="${esc(tx('block'))}">${BLOCKS.map((b) => `<md-assist-chip data-for="${target}" data-block="${b}" label="${b.slice(10)}"></md-assist-chip>`).join('')}</md-chip-set>`;
  const setOp = (o: typeof op) => {
    op = o;
    toolEl.querySelectorAll<HTMLElement & { selected: boolean }>('[data-op]').forEach((c) => { c.selected = c.dataset.op === o; });
    runBtn.textContent = txWith('run', { op: o });
    fields.innerHTML = o === 'fill' ? `<md-outlined-text-field name="block" label="${esc(tx('block'))}" value="${bedrockWorld ? 'minecraft:air' : 'minecraft:stone_bricks'}"></md-outlined-text-field>`
      : o === 'replace' ? `<md-outlined-text-field name="from" label="${esc(tx('from'))}" value="minecraft:water"></md-outlined-text-field><md-outlined-text-field name="to" label="${esc(tx('to'))}" value="minecraft:air"></md-outlined-text-field>`
      : o === 'clone' ? `<md-outlined-text-field name="dest" label="${esc(tx('dest'))}" value="0, 64, 0"></md-outlined-text-field>`
      : o === 'biome' ? `<md-outlined-text-field name="biome" label="${esc(tx('biome'))}" value="minecraft:cherry_grove" supporting-text="${esc(tx('biomeNote'))}"></md-outlined-text-field><md-chip-set class="block-chips" aria-label="${esc(tx('biome'))}">${BIOMES.map((b) => `<md-assist-chip data-biome="minecraft:${b}" label="${b}"></md-assist-chip>`).join('')}</md-chip-set>` : '';
    if (o === 'fill') fields.insertAdjacentHTML('beforeend', chips('block'));
    if (o === 'replace') fields.insertAdjacentHTML('beforeend', chips('to'));
    fields.querySelectorAll<HTMLElement>('[data-biome]').forEach((c) => c.addEventListener('click', () => { (fields.querySelector('[name=biome]') as HTMLInputElement).value = c.dataset.biome!; }));
    fields.querySelectorAll<HTMLElement>('[data-block]').forEach((c) => c.addEventListener('click', () => { (fields.querySelector(`[name=${c.dataset.for}]`) as HTMLInputElement).value = c.dataset.block!; }));
  };
  // A tool's letter brings up the Operation panel it belongs to.
  selectTool = (o) => { showAmuletTool('operation'); setOp(o as typeof op); };
  let showAmuletTool: (t: AmuletTool) => void = () => undefined;
  setOp('fill'); size();
  mapEl.querySelectorAll<HTMLElement>('[data-dim]').forEach((c) => c.addEventListener('click', () => { dim = c.dataset.dim!; mapView = undefined; mapEl.querySelectorAll<HTMLElement & { selected: boolean }>('[data-dim]').forEach((x) => { x.selected = x === c; }); fitToWorld().then(() => drawMap()); }));
  mapEl.querySelector('#undo')!.addEventListener('click', () => undoLast());
  toolEl.querySelectorAll<HTMLElement & { selected: boolean }>('[data-op]').forEach((chip, _i, all) => chip.addEventListener('click', () => { all.forEach((c) => { c.selected = c === chip; }); setOp(chip.dataset.op as typeof op); }));
  toolEl.querySelectorAll<HTMLInputElement>('.coords-grid md-outlined-text-field').forEach((f) => f.addEventListener('input', () => { (sel as Record<string, number>)[f.getAttribute('name')!] = Math.trunc(Number(f.value)); size(); drawSel(); }));
  runBtn.addEventListener('click', async () => {
    const v = (n: string) => (fields.querySelector(`[name=${n}]`) as HTMLInputElement | null)?.value ?? '';
    const body: Record<string, unknown> = { op, dimension: dim, box: { ...sel } };
    if (op === 'fill') body.block = v('block');
    if (op === 'replace') { body.from = v('from'); body.to = v('to'); }
    if (op === 'biome') body.biome = v('biome').trim();
    if (op === 'clone') { const [x, y, z] = v('dest').split(',').map((s) => Math.trunc(Number(s.trim()))); body.dest = { x, y, z }; }
    if (prefs.editLock) { refuseLocked('editLock'); return; }
    runBtn.setAttribute('disabled', '');
    busy++;
    try {
      const r = await api<{ changed: number; skipped: number; ms: number }>('/api/op', { method: 'POST', body });
      play('success');
      notify(txWith('opDone', { op }, { n: r.changed.toLocaleString('en'), ms: r.ms }), false, { label: tx('history'), run: () => { prefs.tab = 'history'; render(); } });
      document.dispatchEvent(new Event('history-changed'));
      if (r.skipped) notify(tx('opSkipped', { n: r.skipped.toLocaleString('en') }), true);
      reloadMap();
    } catch (err) { notify((err as Error).message, true); } finally { busy--; runBtn.removeAttribute('disabled'); }
  });

  // Structures: the selection to a .nbt file, and a .nbt file placed at the selection's lowest corner.
  toolEl.querySelector('#st-export')!.addEventListener('click', () => {
    const n = { x1: Math.min(sel.x1, sel.x2), y1: Math.min(sel.y1, sel.y2), z1: Math.min(sel.z1, sel.z2), x2: Math.max(sel.x1, sel.x2), y2: Math.max(sel.y1, sel.y2), z2: Math.max(sel.z1, sel.z2) };
    const a = document.createElement('a');
    a.href = `/api/structure?dim=${dim}&${new URLSearchParams(Object.entries(n).map(([k, v]) => [k, String(v)]))}`;
    a.download = ''; document.body.append(a); a.click(); a.remove();
    notify(tx('structExported', { size: `${n.x2 - n.x1 + 1}×${n.y2 - n.y1 + 1}×${n.z2 - n.z1 + 1}` }));
  });
  const stFile = toolEl.querySelector<HTMLInputElement>('#st-file')!;
  toolEl.querySelector('#st-place')!.addEventListener('click', () => { if (prefs.editLock) { refuseLocked('editLock'); return; } stFile.click(); });
  stFile.addEventListener('change', async () => {
    const f = stFile.files?.[0]; stFile.value = ''; if (!f) return;
    const at = { x: Math.min(sel.x1, sel.x2), y: Math.min(sel.y1, sel.y2), z: Math.min(sel.z1, sel.z2) };
    if (!await askConfirm(tx('structPlaceAsk', { name: f.name, x: at.x, y: at.y, z: at.z }), tx('structPlaceOk'), true, tx('structPlaceOk'))) return;
    busy++;
    try {
      const r = await fetch(`/api/structure/place?dim=${dim}&x=${at.x}&y=${at.y}&z=${at.z}`, { method: 'POST', headers: { 'x-map-editor': '1', 'x-file-name': encodeURIComponent(f.name) }, body: f });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error ?? `${r.status}`);
      play('success');
      notify(tx('structPlaced', { name: f.name, n: j.changed.toLocaleString('en') }), false, { label: tx('undo'), run: () => undoLast() });
      if (j.skipped) notify(tx('opSkipped', { n: j.skipped.toLocaleString('en') }), true);
      document.dispatchEvent(new Event('history-changed'));
      reloadMap();
    } catch (err) { notify((err as Error).message, true); } finally { busy--; }
  });

  const canvas = root.querySelector<HTMLCanvasElement>('#map')!;
  const ctx = canvas.getContext('2d')!;
  let originX = mapView?.x ?? -64, originZ = mapView?.z ?? -64, scale = mapView?.s ?? 2; // block coordinate of the canvas's top-left, pixels per block
  if (!mapView) fitPending = true;
  const keepView = (moved: boolean) => { mapView = { x: originX, z: originZ, s: scale, moved: moved || Boolean(mapView?.moved) }; };
  async function fitToWorld() {
    try {
      const { chunks } = await api<{ chunks: Array<[number, number]> }>(`/api/world?dim=${dim}`);
      if (!chunks.length) return;
      const xs = chunks.map((c) => c[0]), zs = chunks.map((c) => c[1]);
      const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs) + 1, Math.min(...zs), Math.max(...zs) + 1];
      const rect = canvas.getBoundingClientRect();
      const spanX = (maxX - minX) * 16, spanZ = (maxZ - minZ) * 16;
      const fit = Math.min(rect.width / spanX, rect.height / spanZ) * 0.85;
      scale = Math.max(0.5, Math.min(8, Math.floor(fit * 4) / 4));
      // Centre on the middle chunk, not the middle of the outline: worlds explored in two far-apart places
      // have nothing halfway between them.
      const mid = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
      const fits = fit >= 0.5;
      const centreX = fits ? minX * 16 + spanX / 2 : mid(xs) * 16 + 8, centreZ = fits ? minZ * 16 + spanZ / 2 : mid(zs) * 16 + 8;
      originX = centreX - rect.width / scale / 2;
      originZ = centreZ - rect.height / scale / 2;
    } catch { /* keep the current view */ }
  }
  let measure: { x1: number; z1: number; x2: number; z2: number } | undefined;
  disposeMap?.();
  let blocksTimer: ReturnType<typeof setTimeout> | undefined;
  const tiles = new MapTiles<ImageBitmap>(
    async (d, [tx, tz]) => {
      const buf = await api<ArrayBuffer>(`/api/render?dim=${d}&cx=${tx * TILE_CHUNKS}&cz=${tz * TILE_CHUNKS}&w=${TILE_CHUNKS}&h=${TILE_CHUNKS}`);
      return createImageBitmap(new ImageData(new Uint8ClampedArray(buf), TILE_BLOCKS, TILE_BLOCKS));
    },
    () => { drawSel(); clearTimeout(blocksTimer); blocksTimer = setTimeout(() => void loadWorldBlocks(), 300); },
    (err) => notify((err as Error).message, true),
  );
  /** Paint what is already loaded, at once. Resizing a canvas clears it, so both happen in one step. */
  function drawSel() {
    const rect = canvas.getBoundingClientRect();
    const width = Math.floor(rect.width), height = Math.floor(rect.height);
    // A panel that is not showing has no size; its last picture is kept for when it comes back.
    if (width < 1 || height < 1) return;
    if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = getComputedStyle(canvas).getPropertyValue('--md-sys-color-surface-container-lowest') || '#000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    for (const tile of visibleTiles(originX, originZ, scale, width, height, 0)) {
      const image = tiles.get(dim, tile);
      if (!image) continue;
      const r = tileRect(tile, originX, originZ, scale);
      ctx.drawImage(image, r.x, r.y, r.w, r.h);
    }
    const x = (Math.min(sel.x1, sel.x2) - originX) * scale, z = (Math.min(sel.z1, sel.z2) - originZ) * scale;
    const w = (Math.abs(sel.x2 - sel.x1) + 1) * scale, h = (Math.abs(sel.z2 - sel.z1) + 1) * scale;
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary') || '#8fd88a';
    ctx.lineWidth = 2; ctx.strokeRect(x, z, w, h);
    drawMeasure();
  }
  /** Show the current view, loading whatever part of it is still missing. */
  function drawMap() {
    drawSel();
    if (canvas.clientWidth > 0 && canvas.clientHeight > 0) tiles.want(dim, visibleTiles(originX, originZ, scale, canvas.clientWidth, canvas.clientHeight));
  }
  /** The world itself changed. */
  function reloadMap() { tiles.invalidate(); drawMap(); }
  const worldChanged = () => { if (canvas.isConnected) reloadMap(); else tiles.invalidate(); };
  document.addEventListener('world-changed', worldChanged);
  // Someone else may have edited the world while this window was in the background.
  window.addEventListener('focus', worldChanged);
  disposeMap = () => { document.removeEventListener('world-changed', worldChanged); window.removeEventListener('focus', worldChanged); clearTimeout(blocksTimer); tiles.dispose(); };
  let drag: { x: number; y: number; ox: number; oz: number; kind: 'pan' | 'select' | 'measure'; bx: number; bz: number } | undefined;
  const status = mapEl.querySelector<HTMLElement>('#mt-status')!;
  const toBlock = (e: PointerEvent) => { const r = canvas.getBoundingClientRect(); return { x: Math.floor((e.clientX - r.left) / scale + originX), z: Math.floor((e.clientY - r.top) / scale + originZ) }; };
  function drawMeasure() {
    if (!measure) return;
    const p = (x: number, z: number) => [(x + 0.5 - originX) * scale, (z + 0.5 - originZ) * scale] as const;
    const [ax, az] = p(measure.x1, measure.z1), [bx, bz] = p(measure.x2, measure.z2);
    ctx.save(); ctx.setLineDash([6, 4]); ctx.lineWidth = 2;
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-tertiary') || '#fff';
    ctx.beginPath(); ctx.moveTo(ax, az); ctx.lineTo(bx, bz); ctx.stroke(); ctx.restore();
  }
  const measureText = () => {
    if (!measure) return '';
    const dx = Math.abs(measure.x2 - measure.x1), dz = Math.abs(measure.z2 - measure.z1);
    return tx('measureResult', { dx, dz, d: Math.hypot(dx, dz).toFixed(1), area: ((dx + 1) * (dz + 1)).toLocaleString('en') });
  };
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const b = toBlock(e);
    if (mapMode === 'pick' && !e.shiftKey) { void pickAt(b.x, b.z); return; }
    if (mapMode === 'goto' && !e.shiftKey) { openGoto(b.x, b.z); return; }
    const kind = e.shiftKey || mapMode === 'select' ? 'select' : mapMode === 'measure' ? 'measure' : 'pan';
    drag = { x: e.clientX, y: e.clientY, ox: originX, oz: originZ, kind, bx: b.x, bz: b.z };
    if (kind === 'select') { sel.x1 = sel.x2 = b.x; sel.z1 = sel.z2 = b.z; }
    if (kind === 'measure') { measure = { x1: b.x, z1: b.z, x2: b.x, z2: b.z }; status.textContent = measureText(); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const b = toBlock(e); mapEl.querySelector('#coords')!.textContent = `x ${b.x} · z ${b.z} · chunk ${Math.floor(b.x / 16)}, ${Math.floor(b.z / 16)}`;
    if (!drag) return;
    if (drag.kind === 'select') { sel.x2 = b.x; sel.z2 = b.z; size(); drawSel(); }
    else if (drag.kind === 'measure') { measure = { ...measure!, x2: b.x, z2: b.z }; drawSel(); status.textContent = measureText(); }
    else { originX = drag.ox - (e.clientX - drag.x) / scale; originZ = drag.oz - (e.clientY - drag.y) / scale; drawMap(); }
  });
  canvas.addEventListener('pointerup', () => { const was = drag; drag = undefined; if (was?.kind === 'pan') { keepView(true); tiles.retry(); drawMap(); } else if (was?.kind === 'select') syncSel?.(); });
  // A cancelled pointer (touch scroll, lost capture) ends the drag where it is.
  canvas.addEventListener('pointercancel', () => { if (drag?.kind === 'pan') keepView(true); drag = undefined; });
  async function pickAt(x: number, z: number) {
    try {
      const { top } = await api<{ top: { y: number; block: string } | null }>(`/api/top?dim=${dim}&x=${x}&z=${z}`);
      if (!top) { status.textContent = tx('pickNone', { x, z }); return; }
      useBlock(top.block);
      pickedBlocks = [top.block, ...pickedBlocks.filter((b) => b !== top.block)].slice(0, 8);
      drawPalette();
      status.textContent = tx('picked', { block: top.block, x, y: top.y, z });
      play('create');
    } catch (err) { notify((err as Error).message, true); }
  }
  /** Put a block into the current tool: Fill's block, or Replace's "to". Other tools switch to Fill. */
  function useBlock(block: string) {
    if (op !== 'fill' && op !== 'replace') { setOp('fill'); toolEl.querySelectorAll<HTMLElement & { selected: boolean }>('[data-op]').forEach((c) => { c.selected = c.dataset.op === 'fill'; }); }
    const f = fields.querySelector<HTMLInputElement>(op === 'replace' ? '[name=to]' : '[name=block]');
    if (f) f.value = block;
  }
  const gotoForm = mapEl.querySelector<HTMLFormElement>('#goto')!;
  function openGoto(x?: number, z?: number) {
    gotoForm.hidden = false;
    const gx = gotoForm.querySelector<HTMLInputElement>('[name=gx]')!, gz = gotoForm.querySelector<HTMLInputElement>('[name=gz]')!;
    if (x !== undefined) gx.value = String(x);
    if (z !== undefined) gz.value = String(z);
    gx.focus();
  }
  gotoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const x = Number(gotoForm.querySelector<HTMLInputElement>('[name=gx]')!.value), z = Number(gotoForm.querySelector<HTMLInputElement>('[name=gz]')!.value);
    if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 30_000_000 || Math.abs(z) > 30_000_000) { status.textContent = tx('gotoBad'); return; }
    const rect = canvas.getBoundingClientRect();
    originX = x - rect.width / scale / 2; originZ = z - rect.height / scale / 2;
    status.textContent = tx('gotoDone', { x: Math.trunc(x), z: Math.trunc(z) });
    gotoForm.hidden = true; keepView(true); void drawMap();
  });
  gotoForm.querySelector('#goto-x')!.addEventListener('click', () => { gotoForm.hidden = true; });
  gotoForm.querySelector('md-filled-button')!.addEventListener('click', () => gotoForm.requestSubmit());
  const setMode = (m: MapMode) => {
    mapMode = m;
    mapEl.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
    canvas.dataset.mode = m;
    if (m !== 'measure') { measure = undefined; drawSel(); }
    status.textContent = tx(`modeHint_${m}` as Key);
    if (m === 'goto') openGoto(); else gotoForm.hidden = true;
  };
  mapEl.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode as MapMode)));
  setMapMode = setMode;
  const mapMenu = (cx: number, cy: number, b: { x: number; z: number }) => contextMenu(cx, cy, tx('mapMenu'), [
    [tx('menuCopyCoords', b), () => void navigator.clipboard?.writeText(`${b.x} ${b.z}`).then(() => notify(tx('copied')), () => notify(tx('copyFailed'), true))],
    [tx('menuPick'), () => void pickAt(b.x, b.z)],
    [tx('menuCorner1'), () => { sel.x1 = b.x; sel.z1 = b.z; drawSel(); syncSel?.(); }],
    [tx('menuCorner2'), () => { sel.x2 = b.x; sel.z2 = b.z; drawSel(); syncSel?.(); }],
    [tx('menuCentre'), () => { const r = canvas.getBoundingClientRect(); originX = b.x - r.width / scale / 2; originZ = b.z - r.height / scale / 2; keepView(true); void drawMap(); }],
    [tx('menuGoto'), () => { setMode('goto'); openGoto(b.x, b.z); }, MAP_MODE_KEYS.goto],
    ...MAP_MODES.filter((k) => k !== 'goto' && k !== mapMode).map((k) => [`${tx('menuMode')}: ${tx(`mode_${k}` as Key)}`, () => setMode(k), MAP_MODE_KEYS[k]] as [string, () => void, string]),
    [tx('undo'), () => document.querySelector<HTMLElement>('#undo')?.click(), UNDO_KEY],
    ...(desktopBridge?.openInEditor ? [[tx('outsideTitle'), () => { void openOutside(undefined, { x: cx, y: cy }); }] as [string, () => void]] : []),
    [tx('paletteHint'), () => showPalette(), PALETTE_KEY],
  ], canvas);
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); mapMenu(e.clientX, e.clientY, toBlock(e as unknown as PointerEvent)); });
  canvas.addEventListener('keydown', (e) => {
    if (e.key !== 'ContextMenu' && !(e.shiftKey && e.key === 'F10')) return;
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    mapMenu(r.left + r.width / 2, r.top + r.height / 2, { x: Math.floor(originX + r.width / scale / 2), z: Math.floor(originZ + r.height / scale / 2) });
  });
  canvas.dataset.mode = mapMode;
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); scale = Math.max(0.5, Math.min(16, scale * (e.deltaY < 0 ? 1.25 : 0.8))); keepView(true); tiles.retry(); drawMap(); }, { passive: false });
  syncSel = () => toolEl.querySelectorAll<HTMLInputElement>('.coords-grid md-outlined-text-field').forEach((f) => { f.value = String((sel as Record<string, number>)[f.getAttribute('name')!]); });
  const panels = mountToolPanels({
    tool: toolEl, tx: (k, v) => tx(k as Key, v), esc, box: () => sel, dimension: () => dim,
    java: world?.edition !== 'bedrock', locked: () => { if (prefs.editLock) refuseLocked('editLock'); return prefs.editLock; },
    confirm: (text, ok, title) => askConfirm(text, ok, true, title),
    paste: (from, dest) => edit(() => api<{ changed: number; skipped: number; ms: number }>('/api/op', { method: 'POST', body: { op: 'clone', dimension: dim, box: from, dest } }), (r) => txWith('opDone', { op: 'clone' }, { n: r.changed.toLocaleString('en'), ms: r.ms })),
    deleteChunks: (box) => edit(() => api<{ deleted: number }>('/api/chunks/delete', { method: 'POST', body: { dimension: dim, box } }), (r) => tx('chunkDeleted', { n: r.deleted })),
    say: (text) => notify(text),
  });
  /** One edit made from a tool panel: report it, then refresh everything that shows the world. */
  async function edit<T>(run: () => Promise<T>, done: (r: T) => string) {
    busy++;
    try {
      const r = await run();
      play('success'); notify(done(r), false, { label: tx('undo'), run: () => undoLast() });
      document.dispatchEvent(new Event('history-changed'));
      reloadMap();
    } catch (err) { notify((err as Error).message, true); } finally { busy--; }
  }
  showAmuletTool = (t) => {
    prefs.editorTool = t; savePrefs(); panels.show(t);
    mapEl.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tool === t)));
  };
  mapEl.querySelectorAll<HTMLElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => showAmuletTool(b.dataset.tool as AmuletTool)));
  showAmuletTool(prefs.editorTool);
  mountFly();
  /** The 3D fly view and the switch between it and the flat map. */
  function mountFly() {
    disposeFly?.();
    const flyCanvas = mapEl.querySelector<HTMLCanvasElement>('#fly')!, info = mapEl.querySelector<HTMLElement>('.fly-info')!, output = mapEl.querySelector<HTMLOutputElement>('#fly-status')!;
    const colour = (name: string): [number, number, number] => { const n = parseInt(getComputedStyle(document.documentElement).getPropertyValue(`--md-sys-color-${name}`).trim().slice(1), 16) || 0; return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
    const show = (c: Camera) => { flyCamera = c; output.value = tx('flyStatus', { x: Math.floor(c.x), y: Math.floor(c.y), z: Math.floor(c.z), speed: Math.round(c.speed) }) + (anchor ? ` · ${tx('cornerSecond')}` : ''); };
    let fly: ReturnType<typeof startFly>;
    // Selecting by clicking: the first click fixes one corner, the second the other.
    let anchor: { x: number; y: number; z: number } | undefined, cursor: typeof sel | undefined, reach = 12, looking = false, next: Ray | undefined;
    /** The block on a line of sight, or the one at the chosen reach when there is none. */
    const target = async (ray: Ray) => {
      const [x, y, z] = ray.origin, [dx, dy, dz] = ray.direction;
      const far = prefs.projection === 'orthographic' ? 512 : 200;
      const { hit } = await api<{ hit: { x: number; y: number; z: number; block: string } | null }>(`/api/raycast?${new URLSearchParams({ dim, x: String(x), y: String(y), z: String(z), dx: String(dx), dy: String(dy), dz: String(dz), reach: String(far) })}`);
      if (hit) return hit;
      const len = Math.hypot(dx, dy, dz), away = prefs.projection === 'orthographic' ? 200 + reach : reach;
      return { x: Math.floor(x + (dx / len) * away), y: Math.max(-64, Math.min(319, Math.floor(y + (dy / len) * away))), z: Math.floor(z + (dz / len) * away), block: '' };
    };
    type Point = { x: number; y: number; z: number };
    const boxOf = (a: Point, b: Point) => ({ x1: a.x, y1: a.y, z1: a.z, x2: b.x, y2: b.y, z2: b.z });
    const choose = (a: Point, b: Point) => { Object.assign(sel, boxOf(a, b)); syncSel?.(); size(); panels.refresh(); fly?.redraw(); };
    // Only the newest pointer position is looked up, one request at a time.
    const hover = async (ray: Ray) => {
      next = ray;
      if (looking) return;
      looking = true;
      try {
        while (next) { const r = next; next = undefined; const p = await target(r); cursor = boxOf(p, p); if (anchor) choose(anchor, p); else fly?.redraw(); }
      } catch { /* the next movement tries again */ } finally { looking = false; }
    };
    const click = async (ray: Ray, inspect: boolean) => {
      try {
        const p = await target(ray);
        if (inspect) { notify(tx('inspected', { block: p.block || 'minecraft:air', x: p.x, y: p.y, z: p.z })); return; }
        if (anchor) { choose(anchor, p); anchor = undefined; play('create'); } else { anchor = { x: p.x, y: p.y, z: p.z }; choose(p, p); }
        if (flyCamera) show(flyCamera);
      } catch (err) { notify((err as Error).message, true); }
    };
    const projection = mapEl.querySelector<HTMLElement>('#fly-projection')!;
    const nameProjection = () => { projection.textContent = tx(prefs.projection === 'perspective' ? 'projPerspective' : 'projFlat'); };
    nameProjection();
    projection.addEventListener('click', () => { prefs.projection = prefs.projection === 'perspective' ? 'orthographic' : 'perspective'; savePrefs(); nameProjection(); fly?.redraw(); });
    mapEl.querySelector('#fly-location')!.addEventListener('click', async () => {
      const c = fly?.camera(); if (!c) return;
      const answer = await askText(tx('flyLocation'), tx('flyLocationAsk'), `${Math.floor(c.x)} ${Math.floor(c.y)} ${Math.floor(c.z)}`);
      if (answer === undefined) return;
      const n = answer.trim().split(/[\s,]+/).map(Number);
      if (n.length !== 3 || n.some((v) => !Number.isFinite(v) || Math.abs(v) > 30_000_000)) { notify(tx('gotoBad'), true); return; }
      fly?.place({ x: n[0], y: n[1], z: n[2] });
    });
    mapEl.querySelector('#fly-speed')!.addEventListener('click', async () => {
      const c = fly?.camera(); if (!c) return;
      const answer = await askText(tx('flySpeed'), tx('flySpeedAsk'), String(Math.round(c.speed)));
      const v = Number(answer);
      if (answer !== undefined && Number.isFinite(v)) fly?.place({ speed: Math.max(2, Math.min(200, v)) });
    });
    mapEl.querySelector('#fly-close')!.addEventListener('click', () => { prefs.tab = 'worlds'; savePrefs(); render(); });
    const get = mapEl.querySelector<HTMLElement & { disabled: boolean }>('#textures-get')!;
    /** Use the textures the server can read; offer the download where it has none. */
    const loadTextures = async () => {
      try {
        const t = await api<TextureAnswer & { eula: string }>('/api/textures');
        if (t.available) { flyAtlas = await textureAtlas(t); fly?.reload(); }
        get.hidden = t.available || mapEl.classList.contains('flying') === false;
        get.dataset.eula = t.eula; get.dataset.need = String(!t.available);
        pack.hidden = !t.available; pack.dataset.on = String(Boolean(t.pack)); pack.textContent = tx(t.pack ? 'packRemove' : 'packAdd');
      } catch (err) { notify((err as Error).message, true); }
    };
    const pack = mapEl.querySelector<HTMLElement>('#fly-pack')!, packFile = mapEl.querySelector<HTMLInputElement>('#fly-pack-file')!;
    pack.addEventListener('click', async () => {
      if (pack.dataset.on !== 'true') { packFile.click(); return; }
      try { await api('/api/textures/pack/remove', { method: 'POST', body: {} }); await loadTextures(); } catch (err) { notify((err as Error).message, true); }
    });
    packFile.addEventListener('change', async () => {
      const f = packFile.files?.[0]; packFile.value = ''; if (!f) return;
      try {
        const r = await fetch('/api/textures/pack', { method: 'POST', headers: { 'x-map-editor': '1' }, body: f });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `${r.status}`);
        notify(tx('packAdded', { name: f.name })); await loadTextures();
      } catch (err) { notify((err as Error).message, true); }
    });
    get.addEventListener('click', async () => {
      if (!await askConfirm(tx('texturesAsk', { url: get.dataset.eula ?? '' }), tx('texturesAccept'), false, tx('texturesGet'))) return;
      get.disabled = true; notify(tx('texturesWorking'));
      try { const r = await api<{ version: string }>('/api/textures/download', { method: 'POST', body: { acceptEula: true } }); notify(tx('texturesDone', { version: r.version })); await loadTextures(); }
      catch (err) { notify((err as Error).message, true); } finally { get.disabled = false; }
    });
    const setView = (mode: 'fly' | 'map') => {
      if (mode === 'fly' && !fly) {
        const spawn = world?.spawn ?? { x: 0, y: 70, z: 0 };
        const start = flyCamera ?? { x: spawn.x + 0.5, y: spawn.y + 24, z: spawn.z - 40, yaw: 0, pitch: -0.5, speed: 20 };
        try {
          fly = startFly({
            canvas: flyCanvas, camera: start, projection: () => prefs.projection, cursor: () => cursor,
            clicked: (ray, inspect) => void click(ray, inspect), hovered: (ray) => void hover(ray),
            reach: (step) => { reach = Math.max(2, Math.min(100, reach + step * 2)); output.value = tx('reachNow', { n: reach }); },
            cancel: () => { anchor = undefined; if (flyCamera) show(flyCamera); }, atlas: () => (flyAtlas ??= flatAtlas()), dimension: () => dim, selection: () => sel, moved: show,
            colours: () => ({ sky: colour('surface-container-lowest'), line: colour('primary') }),
            load: (d, cx, cz) => api<ArrayBuffer>(`/api/mesh?dim=${d}&cx=${cx}&cz=${cz}`),
            broke: (err) => notify((err as Error).message, true),
          });
        } catch (err) { notify((err as Error).message, true); }
        if (fly) show(start); else { notify(tx('flyUnavailable'), true); mode = 'map'; }
      }
      mapEl.classList.toggle('flying', mode === 'fly');
      flyCanvas.hidden = info.hidden = mode !== 'fly';
      mapEl.querySelectorAll<HTMLElement>('.fly-top, .amulet-tools').forEach((b) => { b.hidden = mode !== 'fly'; });
      get.hidden = mode !== 'fly' || get.dataset.need !== 'true';
      mapEl.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === mode)));
      if (mode === 'fly') fly!.redraw(); else drawMap();
    };
    mapEl.querySelectorAll<HTMLElement>('[data-view]').forEach((b) => b.addEventListener('click', () => { prefs.editorView = b.dataset.view as 'fly' | 'map'; savePrefs(); setView(prefs.editorView); }));
    const changed = () => fly?.reload(), reselect = () => fly?.redraw();
    document.addEventListener('world-changed', changed); document.addEventListener('history-changed', changed); window.addEventListener('focus', changed);
    toolEl.addEventListener('input', reselect);
    mapEl.querySelectorAll<HTMLElement>('[data-dim]').forEach((c) => c.addEventListener('click', reselect));
    disposeFly = () => { document.removeEventListener('world-changed', changed); document.removeEventListener('history-changed', changed); window.removeEventListener('focus', changed); fly?.dispose(); fly = undefined; };
    setView(prefs.editorView);
    void loadTextures();
  }
  // Until the person moves the map themselves, it stays fitted to the world as the panel settles into its size.
  new ResizeObserver(async () => { drawSel(); if ((fitPending || !mapView?.moved) && canvas.clientWidth > 0) { fitPending = false; await fitToWorld(); keepView(false); } drawMap(); }).observe(canvas);
  const histEl = document.createElement('div'); histEl.className = 'panel-scroll';
  const notesEl = document.createElement('div'); notesEl.className = 'panel-scroll';
  const blocksEl = document.createElement('section'); blocksEl.className = 'panel-scroll block-palette';
  // Side view: a vertical cut through the world at the selection, along x or z, with the selection's height marked.
  const sliceEl = document.createElement('section'); sliceEl.className = 'panel-scroll slice-panel';
  let sliceAxis: 'x' | 'z' = 'z';
  sliceEl.innerHTML = `<div class="slice-bar"><md-chip-set aria-label="${esc(tx('sliceAxis'))}"><md-filter-chip data-axis="z" label="${esc(tx('sliceAlongX'))}" selected></md-filter-chip><md-filter-chip data-axis="x" label="${esc(tx('sliceAlongZ'))}"></md-filter-chip></md-chip-set>
    <md-outlined-text-field id="slice-at" type="number" label="z"></md-outlined-text-field><md-text-button id="slice-sel">${esc(tx('sliceAtSel'))}</md-text-button></div>
    <canvas id="slice" role="img" aria-label="${esc(tx('sliceView'))}"></canvas><p class="muted" id="slice-info" aria-live="polite"></p>`;
  const sliceCanvas = sliceEl.querySelector<HTMLCanvasElement>('#slice')!;
  const sliceAt = sliceEl.querySelector<HTMLInputElement>('#slice-at')!;
  const centre = () => Math.round(((sliceAxis === 'z' ? sel.z1 + sel.z2 : sel.x1 + sel.x2)) / 2);
  sliceAt.value = String(centre());
  let sliceRun = 0;
  async function drawSlice() {
    if (!sliceEl.isConnected || !sliceEl.clientWidth) return;
    const my = ++sliceRun;
    const at = Math.trunc(Number(sliceAt.value) || 0);
    const a = sliceAxis === 'z' ? Math.min(sel.x1, sel.x2) : Math.min(sel.z1, sel.z2), b = sliceAxis === 'z' ? Math.max(sel.x1, sel.x2) : Math.max(sel.z1, sel.z2);
    const pad = Math.max(16, Math.round((b - a) / 2));
    const from = a - pad, to = Math.min(b + pad, from + 1023);
    const ylo = Math.max(-64, Math.min(sel.y1, sel.y2) - 16), yhi = Math.min(319, Math.max(sel.y1, sel.y2) + 16);
    try {
      const r = await fetch(`/api/slice?dim=${dim}&axis=${sliceAxis}&at=${at}&from=${from}&to=${to}&y0=${ylo}&y1=${yhi}`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? `${r.status}`);
      const w = Number(r.headers.get('x-width')), h = Number(r.headers.get('x-height'));
      const img = await createImageBitmap(new ImageData(new Uint8ClampedArray(await r.arrayBuffer()), w, h));
      if (my !== sliceRun) return;
      const room = Math.max(160, sliceEl.clientHeight - 130); // fit the cut in the panel's own height
      const scale = Math.max(1, Math.floor(Math.min((sliceEl.clientWidth - 32) / w, room / h)));
      sliceCanvas.width = w * scale; sliceCanvas.height = h * scale;
      const c = sliceCanvas.getContext('2d')!;
      c.imageSmoothingEnabled = false;
      c.fillStyle = getComputedStyle(sliceCanvas).getPropertyValue('--md-sys-color-surface-container-lowest') || '#000';
      c.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      c.drawImage(img, 0, 0, w * scale, h * scale);
      // Selection outline in the cut.
      const sx = (a - from) * scale, sw = (b - a + 1) * scale, sy = (yhi - Math.max(sel.y1, sel.y2)) * scale, sh = (Math.abs(sel.y2 - sel.y1) + 1) * scale;
      c.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-primary') || '#8fd88a'; c.lineWidth = 2; c.strokeRect(sx, sy, sw, sh);
      sliceEl.querySelector('#slice-info')!.textContent = tx('sliceInfo', { axis: sliceAxis === 'z' ? 'x' : 'z', from, to, other: sliceAxis, at, ylo, yhi });
    } catch (err) { sliceEl.querySelector('#slice-info')!.textContent = (err as Error).message; }
  }
  sliceEl.querySelectorAll<HTMLElement & { selected: boolean }>('[data-axis]').forEach((chip, _i, all) => chip.addEventListener('click', () => {
    sliceAxis = chip.dataset.axis as 'x' | 'z'; all.forEach((x) => { x.selected = x === chip; });
    sliceAt.setAttribute('label', sliceAxis); sliceAt.value = String(centre()); void drawSlice();
  }));
  sliceAt.addEventListener('change', () => { void drawSlice(); });
  sliceEl.querySelector('#slice-sel')!.addEventListener('click', () => { sliceAt.value = String(centre()); void drawSlice(); });
  let lastSize = '';
  new ResizeObserver(() => { const z = `${sliceEl.clientWidth}x${sliceEl.clientHeight}`; if (z !== lastSize) { lastSize = z; void drawSlice(); } }).observe(sliceEl);
  document.addEventListener('world-changed', () => { void drawSlice(); });
  document.addEventListener('history-changed', () => { void drawSlice(); });
  // Bedrock: the blocks found in the world so far, refreshed as more of the map is read.
  async function loadWorldBlocks() {
    if (world?.edition !== 'bedrock') return;
    try { const r = await api<{ blocks: string[] }>('/api/blocks'); if (r.blocks.length !== worldBlocks.length) { worldBlocks = r.blocks; drawPalette(); } } catch { /* the palette keeps what it has */ }
  }
  function drawPalette() {
    // A Bedrock world only takes blocks it already holds, so its palette is what has been picked, plus air.
    const bedrock = world?.edition === 'bedrock';
    const list = bedrock ? [...pickedBlocks, ...['minecraft:air', ...worldBlocks].filter((b) => !pickedBlocks.includes(b))] : [...pickedBlocks, ...PALETTE_BLOCKS.filter((b) => !pickedBlocks.includes(b))];
    blocksEl.querySelector('.bp-body')?.remove();
    const body = document.createElement('div'); body.className = 'bp-body'; blocksEl.append(body);
    body.innerHTML = `<div class="bp-grid" role="list">${list.map((b) => {
      const [r, g, bl] = blockColor(b.split('[')[0]);
      return `<button type="button" role="listitem" class="bp-swatch${pickedBlocks.includes(b) ? ' picked' : ''}" data-pb="${esc(b)}" title="${esc(b)}" aria-label="${esc(b.slice(10))}"><span style="background: rgb(${r} ${g} ${bl})"></span><small>${esc(b.slice(b.indexOf(':') + 1).replace(/\[(.*)\]$/, ' ($1)').replace(/_/g, ' '))}</small></button>`;
    }).join('')}</div><p class="muted bp-note">${esc(tx(bedrock ? 'bedrockEditorNote' : 'paletteNote'))}</p>`; // the swatches come first; the note explains them underneath
    blocksEl.querySelectorAll<HTMLElement>('[data-pb]').forEach((sw) => sw.addEventListener('click', () => { useBlock(sw.dataset.pb!); status.textContent = tx('blockSet', { block: sw.dataset.pb! }); }));
    void filterPalette();
  }
  // The block search stays put while the swatches are redrawn under it.
  const blockQ = searchBox('block-search', tx('blockSearch'), rx, { compact: true });
  const blockShown = document.createElement('p'); blockShown.className = 'muted bp-shown'; blockShown.setAttribute('role', 'status'); blockShown.hidden = true;
  blocksEl.append(blockQ.el, blockShown);
  let paletteRun = 0;
  async function filterPalette() {
    const my = ++paletteRun;
    const sws = Array.from(blocksEl.querySelectorAll<HTMLElement>('[data-pb]'));
    const hits = await blockQ.filter(sws.map((x) => `${x.dataset.pb} ${x.querySelector('small')?.textContent ?? ''}`)) ?? sws.map(() => false);
    if (my !== paletteRun) return;
    sws.forEach((x, i) => { x.hidden = !hits[i]; });
    const n = hits.filter(Boolean).length;
    blockShown.hidden = n === sws.length; blockShown.textContent = n ? tx('worldsShowing', { n, total: sws.length }) : tx('blockNoMatch');
  }
  blockQ.onChange(() => { void filterPalette(); });
  drawPalette();
  view.innerHTML = '<div id="dock" class="dock"></div>';
  // 3D view of the selection: isometric cubes with turns and zoom, redrawn after edits.
  const v3El = document.createElement('section'); v3El.className = 'panel-scroll view3d-panel';
  v3El.innerHTML = `<div class="slice-bar"><md-outlined-button id="v3-left" aria-label="${esc(tx('v3TurnLeft'))}">⟲</md-outlined-button><md-outlined-button id="v3-right" aria-label="${esc(tx('v3TurnRight'))}">⟳</md-outlined-button>
    <md-outlined-button id="v3-out" aria-label="${esc(tx('v3ZoomOut'))}">−</md-outlined-button><md-outlined-button id="v3-in" aria-label="${esc(tx('v3ZoomIn'))}">+</md-outlined-button><md-text-button id="v3-refresh">${esc(tx('v3Refresh'))}</md-text-button></div>
    <div class="v3-stage"><canvas id="v3" role="img" aria-label="${esc(tx('view3d'))}"></canvas></div><p class="muted" id="v3-info" aria-live="polite"></p>`;
  let v3Turn = 0, v3Zoom = 8, v3Data: Volume | undefined, v3Key = '';
  const v3Canvas = v3El.querySelector<HTMLCanvasElement>('#v3')!;
  const v3Paint = () => {
    if (!v3Data) return;
    const n = drawVolume(v3Canvas, v3Data, v3Turn, v3Zoom, getComputedStyle(v3El).getPropertyValue('--md-sys-color-surface-container-lowest') || '#fff');
    v3El.querySelector('#v3-info')!.textContent = tx('v3Info', { x: v3Data.size[0], y: v3Data.size[1], z: v3Data.size[2], n: (v3Data.cells.length / 4).toLocaleString('en'), d: n.toLocaleString('en') });
  };
  async function v3Load(force = false) {
    if (!v3El.isConnected) return;
    const n = { x1: Math.min(sel.x1, sel.x2), y1: Math.min(sel.y1, sel.y2), z1: Math.min(sel.z1, sel.z2), x2: Math.max(sel.x1, sel.x2), y2: Math.max(sel.y1, sel.y2), z2: Math.max(sel.z1, sel.z2) };
    const key = `${dim}:${Object.values(n).join(',')}`;
    if (!force && key === v3Key) return;
    v3Key = key;
    try { v3Data = await api<Volume>(`/api/volume?dim=${dim}&${new URLSearchParams(Object.entries(n).map(([k, v]) => [k, String(v)]))}`); v3Paint(); }
    catch (err) { v3Data = undefined; v3El.querySelector('#v3-info')!.textContent = (err as Error).message; const c = v3Canvas.getContext('2d')!; v3Canvas.width = 1; c.clearRect(0, 0, 1, 1); }
  }
  v3El.querySelector('#v3-left')!.addEventListener('click', () => { v3Turn = (v3Turn + 3) % 4; v3Paint(); });
  v3El.querySelector('#v3-right')!.addEventListener('click', () => { v3Turn = (v3Turn + 1) % 4; v3Paint(); });
  v3El.querySelector('#v3-in')!.addEventListener('click', () => { v3Zoom = Math.min(24, v3Zoom + 2); v3Paint(); });
  v3El.querySelector('#v3-out')!.addEventListener('click', () => { v3Zoom = Math.max(2, v3Zoom - 2); v3Paint(); });
  v3El.querySelector('#v3-refresh')!.addEventListener('click', () => { void v3Load(true); });
  document.addEventListener('history-changed', () => { void v3Load(true); });
  new ResizeObserver(() => { void v3Load(); }).observe(v3El);
  mountWorkspace(view.querySelector<HTMLElement>('#dock')!, { map: mapEl, tool: toolEl, blocks: blocksEl, slice: sliceEl, view3d: v3El, history: histEl, notes: notesEl }, {
    map: tx('editor'), tool: tx('fill'), blocks: tx('blockPalette'), slice: tx('sliceView'), view3d: tx('view3d'), history: tx('history'), notes: tx('notes'),
  }, prefs.dark, undefined, prefs.layoutLocked);
  historyView(histEl, true);
  document.addEventListener('history-changed', () => { if (histEl.isConnected) historyView(histEl, true); });
  notesPanel(notesEl);
}

/** Activity panel: accounts, settings, extensions and worlds from the server's activity record. */
/** Folds a panel's filters away behind one button; the fold is remembered and says how many filters are still on. */
function foldFilters(before: Element, parts: Element[], active: () => number, id: string): () => void {
  const fold = document.createElement('div'); fold.className = 'fold-bar';
  fold.innerHTML = `<button type="button" class="fold-toggle" aria-controls="${id}" data-icon="sliders"></button><span class="muted" aria-live="polite"></span>`;
  const body = document.createElement('div'); body.id = id;
  before.before(fold, body); body.append(...parts);
  const sync = () => {
    const shut = prefs.filtersCollapsed; body.hidden = shut;
    const b = fold.querySelector<HTMLElement>('.fold-toggle')!; b.setAttribute('aria-expanded', String(!shut));
    b.querySelector('.lbl')?.remove(); b.insertAdjacentHTML('beforeend', `<span class="lbl">${esc(tx(shut ? 'filtersShow' : 'filtersHide'))}</span>`);
    const n = active(); fold.querySelector('span.muted')!.textContent = shut && n ? tx('filtersActive', { n }) : '';
  };
  fold.querySelector('.fold-toggle')!.addEventListener('click', () => { prefs.filtersCollapsed = !prefs.filtersCollapsed; savePrefs(); sync(); });
  sync();
  return sync;
}

/** Tick boxes on list rows, with a bar (count, Select all shown, Invert) placed before the list. Returns the ticked row numbers. */
function pickBar(rows: HTMLElement[], before: Element, name: (i: number) => string, note: Key = 'selectExportNote'): Set<number> {
  const picked = new Set<number>(); let anchor: number | undefined;
  const bar = document.createElement('div'); bar.className = 'h-selbar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', tx('selectMode'));
  bar.innerHTML = `<b role="status"></b><md-text-button data-pick="all">${esc(tx('selectAll'))}</md-text-button><md-text-button data-pick="inv">${esc(tx('selectInvert'))}</md-text-button><span class="muted hsel-note" hidden>${esc(tx(note))}</span>`;
  before.before(bar);
  bar.hidden = rows.length < 2; // with one row there is nothing to choose between
  const shown = () => rows.map((r, i) => r.hidden ? -1 : i).filter((i) => i >= 0);
  const paint = () => { rows.forEach((r, i) => { r.querySelector<HTMLInputElement>('.h-pick')!.checked = picked.has(i); r.classList.toggle('ticked', picked.has(i)); }); bar.querySelector('b')!.textContent = tx('selectedN', { n: picked.size, total: rows.length }); bar.querySelector<HTMLElement>('.hsel-note')!.hidden = !picked.size; };
  rows.forEach((r, i) => {
    const box = document.createElement('input'); box.type = 'checkbox'; box.className = 'h-pick'; box.setAttribute('aria-label', tx('selectWorld', { name: name(i).slice(0, 60) }));
    box.hidden = rows.length < 2; r.prepend(box);
    box.addEventListener('click', (ev) => { ev.stopPropagation(); anchor = pickItem(picked, i, anchor, ev.shiftKey); paint(); });
  });
  bar.querySelector('[data-pick=all]')!.addEventListener('click', () => { const vis = shown(); const all = vis.length > 0 && vis.every((i) => picked.has(i)); vis.forEach((i) => { if (all) picked.delete(i); else picked.add(i); }); paint(); });
  bar.querySelector('[data-pick=inv]')!.addEventListener('click', () => { shown().forEach((i) => { if (picked.has(i)) picked.delete(i); else picked.add(i); }); paint(); });
  paint();
  return picked;
}

function activityPanel(): HTMLElement {
  const el = document.createElement('section');
  el.className = 'card panel-scroll activity';
  el.innerHTML = `<h2 class="md-typescale-headline-small">${esc(tx('activity'))}</h2><p class="muted">${esc(tx('activityNote'))}</p><div id="act"><md-linear-progress indeterminate aria-label="Loading"></md-linear-progress></div>`;
  void (async () => {
    try {
      const { events } = await api<{ events: Array<{ time: number; kind: string; who: string; message: string; sha?: string }> }>('/api/activity');
      const host = el.querySelector('#act')!;
      const kinds = [...new Set(events.map((e) => e.kind))];
      host.innerHTML = `<div id="aq-host"></div><md-chip-set aria-label="${esc(tx('activityKinds'))}">${kinds.map((k) => `<md-filter-chip data-k="${esc(k)}" label="${esc(tx(`act_${k}` as Key))} · ${events.filter((e) => e.kind === k).length}"></md-filter-chip>`).join('')}</md-chip-set>
        <p class="muted" id="acount" aria-live="polite"></p>
        <ol class="act-list">${events.map((e) => `<li data-k="${esc(e.kind)}" data-text="${esc(`${e.message} ${e.who} ${e.kind}`.toLowerCase())}"><span class="act-kind k-${esc(e.kind)}">${esc(tx(`act_${e.kind}` as Key))}</span><span class="act-text"><b>${esc(e.message)}</b><small>${esc(e.who)} · ${esc(new Date(e.time * 1000).toLocaleString('en-GB'))}${e.sha ? ` · <code>${esc(e.sha.slice(0, 7))}</code>` : ''}</small></span></li>`).join('')}</ol>
        ${events.length ? '' : `<p class="muted">${esc(tx('activityNone'))}</p>`}`;
      const box = searchBox('activity-search', tx('searchActivity'), rx);
      host.querySelector('#aq-host')!.replaceWith(box.el);
      box.el.after(exportButton(tx('export'), exportNames(), (f) => downloadRows(
        events.filter((_e, i) => !rows[i]?.hidden && (!aPicked.size || aPicked.has(i))).map((e) => ({ time: new Date(e.time * 1000).toISOString(), kind: e.kind, who: e.who, message: e.message, commit: e.sha ?? '' })),
        ['time', 'kind', 'who', 'message', 'commit'], f, tx('activity'), 'map-editor-activity')));
      const rows = Array.from(host.querySelectorAll<HTMLElement>('.act-list li'));
      const aPicked = rows.length ? pickBar(rows, host.querySelector('.act-list')!, (i) => events[i].message) : new Set<number>();
      const on = new Set<string>();
      let run = 0;
      const filter = async () => {
        const my = ++run;
        const hits = await box.filter(rows.map((r) => r.dataset.text!)) ?? rows.map(() => false);
        if (my !== run) return;
        let shown = 0;
        rows.forEach((r, i) => { const ok = hits[i] && (!on.size || on.has(r.dataset.k!)); r.hidden = !ok; if (ok) shown++; });
        host.querySelector('#acount')!.textContent = tx('activityCount', { n: shown, m: rows.length });
      };
      host.querySelectorAll<HTMLElement & { selected: boolean }>('[data-k]').forEach((c) => { if (c.tagName === 'MD-FILTER-CHIP') c.addEventListener('click', () => { setTimeout(() => { if (c.selected) on.add(c.dataset.k!); else on.delete(c.dataset.k!); void filter(); }); }); });
      box.onChange(() => { void filter(); });
      void filter();
      // The same fold as History: search, export and kinds tuck away to leave the list the room.
      const chips = host.querySelector('md-chip-set')!;
      foldFilters(box.el, [box.el, ...Array.from(host.querySelectorAll('.export-button, .export-wrap')).filter((x) => x.parentElement === host), chips], () => (box.query().trim() ? 1 : 0) + on.size, 'af-body');
    } catch (err) { el.querySelector('#act')!.textContent = (err as Error).message; }
  })();
  return el;
}

async function historyView(view: HTMLElement, embedded = false): Promise<void> {
  if (!world && embedded) return;
  if (!world) {
    // Without an open world, History still shows the activity record.
    view.innerHTML = `<div class="hint-bar" role="note"><span>${esc(tx('historyNoWorld'))}</span><md-filled-tonal-button id="h-go-worlds">${esc(tx('worlds'))}</md-filled-tonal-button></div><div id="dock" class="dock"></div>`;
    view.querySelector('#h-go-worlds')!.addEventListener('click', goTab('worlds'));
    mountWorkspace(view.querySelector<HTMLElement>('#dock')!, { activity: activityPanel() }, { activity: tx('activity') }, document.documentElement.dataset.theme === 'dark',
      { key: 'history-noworld', arrange: [['activity']], active: 'activity' }, prefs.layoutLocked);
    return;
  }
  // Docked panels: the filterable list of edits, the details of the selected edit, and the activity record.
  view.innerHTML = embedded ? '' : '<div id="dock" class="dock"></div>';
  const listEl = document.createElement('section');
  listEl.className = 'card panel-scroll';
  listEl.innerHTML = `<h1 class="md-typescale-display-small">${esc(tx('history'))}</h1><p class="muted">${esc(tx('historyNote'))}</p><div id="h"><md-linear-progress indeterminate aria-label="Loading"></md-linear-progress></div>`;
  const detailEl = document.createElement('section');
  detailEl.className = 'card panel-scroll h-detail';
  detailEl.innerHTML = `<p class="muted">${esc(tx('hPick'))}</p>`;
  // Inside the editor's own History panel the list stands alone; the History tab docks list and details.
  if (embedded) { listEl.className = 'card'; view.append(listEl); }
  else mountWorkspace(view.querySelector<HTMLElement>('#dock')!, { edits: listEl, details: detailEl, activity: activityPanel() }, { edits: tx('hEdits'), details: tx('hDetails'), activity: tx('activity') }, document.documentElement.dataset.theme === 'dark',
    { key: 'history', arrange: [['edits'], ['details', { ref: 'edits', dir: 'right' }, 420], ['activity', { ref: 'details', dir: 'within' }]], active: 'edits' }, prefs.layoutLocked);
  const outer = view;
  view = listEl;
  try {
    const { entries } = await api<{ entries: Array<{ sha: string; message: string; action: string; time: number }> }>('/api/history');
    const counts = new Map<string, number>(); for (const e of entries) counts.set(e.action, (counts.get(e.action) ?? 0) + 1);
    view.querySelector('#h')!.innerHTML = `<div class="h-filters"><div id="hq-host"></div>
        <md-outlined-text-field id="hfrom" type="date" label="${esc(tx('fromDate'))}"></md-outlined-text-field><md-outlined-text-field id="hto" type="date" label="${esc(tx('toDate'))}"></md-outlined-text-field></div>
      <p class="muted" id="hcount" aria-live="polite"></p><div class="h-selbar" role="toolbar" aria-label="${esc(tx('selectMode'))}"><b id="hsel-count" role="status"></b><md-text-button id="hsel-all">${esc(tx('selectAll'))}</md-text-button><md-text-button id="hsel-inv">${esc(tx('selectInvert'))}</md-text-button><span class="muted hsel-note" hidden>${esc(tx('selectExportNote'))}</span></div><md-chip-set>${[...counts].map(([a, n]) => `<md-filter-chip data-a="${esc(a)}" label="${esc(a)} · ${n}"></md-filter-chip>`).join('')}</md-chip-set>
      <md-list>${entries.map((e, i) => `<md-list-item data-row="${esc(e.action)}" data-t="${e.time}" data-text="${esc((e.message + ' ' + e.sha).toLowerCase())}"><input type="checkbox" slot="start" class="h-pick" aria-label="${esc(tx('selectWorld', { name: e.message.slice(0, 60) }))}"><div slot="headline">${esc(e.message)}</div>
        <div slot="supporting-text">${esc(new Date(e.time * 1000).toLocaleString('en-GB'))} · <code>${esc(e.sha.slice(0, 7))}</code></div>
        ${i > 0 ? `<md-text-button slot="end" data-sha="${esc(e.sha)}">${esc(tx('rollBack'))}</md-text-button>` : ''}</md-list-item>`).join('')}</md-list>`;
    // Selecting an edit shows its details in the other panel.
    const showDetail = (i: number) => {
      const e = entries[i]; if (!e) return;
      view.querySelectorAll('[data-row].picked').forEach((r) => r.classList.remove('picked'));
      view.querySelectorAll<HTMLElement>('[data-row]')[i]?.classList.add('picked');
      detailEl.innerHTML = `<small class="h-kind">${esc(e.action)}</small><h2>${esc(e.message)}</h2>
        <dl><dt>${esc(tx('hWhen'))}</dt><dd>${esc(new Date(e.time * 1000).toLocaleString('en-GB'))}</dd><dt>${esc(tx('hCommit'))}</dt><dd><code>${esc(e.sha)}</code></dd><dt>${esc(tx('hPosition'))}</dt><dd>${esc(tx('hPositionValue', { n: i + 1, m: entries.length }))}</dd>
        <dt>${esc(tx('hChanges'))}</dt><dd id="hd-stats" aria-live="polite">${esc(tx('hCounting'))}</dd></dl>
        ${i > 0 ? '' : `<p class="muted">${esc(tx('hLatest'))}</p>`}<div class="row-actions">${i > 0 ? `<md-filled-tonal-button id="hd-roll">${esc(tx('rollBack'))}</md-filled-tonal-button>` : ''}<md-outlined-button id="hd-open-copy">${esc(tx('hOpenCopy'))}</md-outlined-button><md-outlined-button id="hd-copy">${esc(tx('hCopySha'))}</md-outlined-button></div>`;
      const DIM_NAME: Record<string, string> = { overworld: tx('overworld'), nether: tx('nether'), end: tx('end') };
      api<{ stats: { files: number; regions: number; chunks: number; dimensions: string[] } }>(`/api/history/stats?sha=${e.sha}`).then(({ stats: st }) => {
        const el = detailEl.querySelector('#hd-stats'); if (!el) return;
        const count = (n: number, one: Parameters<typeof tx>[0], many: Parameters<typeof tx>[0]) => (n === 1 ? tx(one) : tx(many, { n }));
        const f = count(st.files, 'nFile', 'nFiles');
        el.textContent = st.chunks ? tx('hStats', { c: count(st.chunks, 'nChunk', 'nChunks'), r: count(st.regions, 'nRegion', 'nRegions'), d: st.dimensions.map((x) => DIM_NAME[x] ?? x).join(', '), f }) : tx('hStatsNoChunks', { f });
      }, (err) => { const el = detailEl.querySelector('#hd-stats'); if (el) el.textContent = tx('hStatsFail', { e: (err as Error).message }); });
      detailEl.querySelector('#hd-open-copy')!.addEventListener('click', async (ev) => {
        const b = ev.currentTarget as HTMLElement & { disabled: boolean }; b.disabled = true;
        try {
          const r = await api<{ path: string; name: string }>('/api/history/copy', { method: 'POST', body: { sha: e.sha } });
          notify(tx('hCopyMade', { name: r.name }), false, { label: tx('hCopyOpen'), run: async () => {
            const o = await api('/api/worlds/open', { method: 'POST', body: { path: r.path } });
            world = { ...o.info }; dim = 'overworld'; fitPending = true; mapView = undefined; flyCamera = undefined; pickedBlocks = []; worldBlocks = []; prefs.tab = 'editor'; savePrefs(); render();
          } });
          play('success');
        } catch (err) { notify((err as Error).message, true); } finally { b.disabled = false; }
      });
      detailEl.querySelector('#hd-copy')!.addEventListener('click', () => navigator.clipboard?.writeText(e.sha).then(() => notify(tx('copied'))));
      detailEl.querySelector('#hd-roll')?.addEventListener('click', () => (view.querySelector(`[data-sha="${CSS.escape(e.sha)}"]`) as HTMLElement | null)?.click());
    };
    view.querySelectorAll<HTMLElement>('[data-row]').forEach((r, i) => {
      r.setAttribute('type', 'button');
      r.addEventListener('click', (ev) => { if (!(ev.target as HTMLElement).closest('[data-sha], .h-pick')) showDetail(i); });
    });
    showDetail(0);
    const active = new Set<string>();
    const val = (id: string) => (view.querySelector(id) as HTMLInputElement).value;
    const hq = searchBox('history-search', tx('searchHistory'), rx);
    view.querySelector('#hq-host')!.replaceWith(hq.el);
    // Filters fold away to give the list the room; the fold is remembered and says how many filters are still on.
    {
      const hEl = view.querySelector<HTMLElement>('#h')!, filters = hEl.querySelector<HTMLElement>('.h-filters')!, chipSet = hEl.querySelector<HTMLElement>('md-chip-set')!;
      const fold = document.createElement('div'); fold.className = 'fold-bar';
      fold.innerHTML = `<button type="button" id="hf-toggle" class="fold-toggle" aria-controls="hf-body" data-icon="sliders"></button><span class="muted" id="hf-note" aria-live="polite"></span>`;
      const bodyEl = document.createElement('div'); bodyEl.id = 'hf-body';
      filters.before(fold, bodyEl); bodyEl.append(filters, chipSet);
      const active = () => (hq.query().trim() ? 1 : 0) + (hEl.querySelector<HTMLInputElement>('#hfrom')?.value ? 1 : 0) + (hEl.querySelector<HTMLInputElement>('#hto')?.value ? 1 : 0) + Array.from(hEl.querySelectorAll<HTMLElement & { selected: boolean }>('md-filter-chip')).filter((c) => c.selected).length;
      const sync = () => {
        const shut = prefs.filtersCollapsed; bodyEl.hidden = shut;
        const b = fold.querySelector<HTMLElement>('#hf-toggle')!; b.setAttribute('aria-expanded', String(!shut));
        b.querySelector('.lbl')?.remove(); b.insertAdjacentHTML('beforeend', `<span class="lbl">${esc(tx(shut ? 'filtersShow' : 'filtersHide'))}</span>`);
        const n = active(); fold.querySelector('#hf-note')!.textContent = shut && n ? tx('filtersActive', { n }) : '';
      };
      fold.querySelector('#hf-toggle')!.addEventListener('click', () => { prefs.filtersCollapsed = !prefs.filtersCollapsed; savePrefs(); sync(); });
      sync();
    }
    hq.el.after(exportButton(tx('export'), exportNames(), (f) => downloadRows(
      entries.filter((_e, i) => !rows[i]?.hidden && (!hPicked.size || hPicked.has(i))).map((e) => ({ time: new Date(e.time * 1000).toISOString(), action: e.action, message: e.message, commit: e.sha })),
      ['time', 'action', 'message', 'commit'], f, `${tx('history')}: ${world?.name ?? ''}`, 'map-editor-history')));
    const rows = Array.from(view.querySelectorAll<HTMLElement>('[data-row]'));
    // Ticked edits narrow the export; nothing ticked exports everything shown.
    const hPicked = new Set<number>(); let hAnchor: number | undefined;
    const hShown = () => rows.map((r, i) => r.hidden ? -1 : i).filter((i) => i >= 0);
    const hPaint = () => {
      rows.forEach((r, i) => { r.querySelector<HTMLInputElement>('.h-pick')!.checked = hPicked.has(i); });
      view.querySelector('#hsel-count')!.textContent = tx('selectedN', { n: hPicked.size, total: entries.length });
      view.querySelector<HTMLElement>('.h-selbar .hsel-note')!.hidden = !hPicked.size;
    };
    rows.forEach((r, i) => r.querySelector('.h-pick')!.addEventListener('click', (ev) => { ev.stopPropagation(); hAnchor = pickItem(hPicked, i, hAnchor, (ev as MouseEvent).shiftKey); hPaint(); }));
    view.querySelector('#hsel-all')!.addEventListener('click', () => { const vis = hShown(); const all = vis.length > 0 && vis.every((i) => hPicked.has(i)); vis.forEach((i) => { if (all) hPicked.delete(i); else hPicked.add(i); }); hPaint(); });
    view.querySelector('#hsel-inv')!.addEventListener('click', () => { hShown().forEach((i) => { if (hPicked.has(i)) hPicked.delete(i); else hPicked.add(i); }); hPaint(); });
    hPaint();
    view.querySelector<HTMLElement>('.h-selbar')!.hidden = rows.length < 2;
    rows.forEach((r) => { r.querySelector<HTMLElement>('.h-pick')!.hidden = rows.length < 2; });
    let run = 0;
    const filter = async () => {
      const my = ++run;
      const hits = await hq.filter(rows.map((r) => r.dataset.text!)) ?? rows.map(() => false);
      if (my !== run) return;
      const from = val('#hfrom') ? new Date(val('#hfrom') + 'T00:00:00').getTime() / 1000 : -Infinity;
      const to = val('#hto') ? new Date(val('#hto') + 'T23:59:59').getTime() / 1000 : Infinity;
      let shown = 0;
      view.querySelectorAll<HTMLElement>('[data-row]').forEach((r) => {
        const t = Number(r.dataset.t);
        r.hidden = (active.size > 0 && !active.has(r.dataset.row!)) || !hits[rows.indexOf(r)] || t < from || t > to;
        if (!r.hidden) shown++;
      });
      view.querySelector('#hcount')!.textContent = tx('historyCount', { shown, total: entries.length });
    };
    view.querySelectorAll<HTMLElement>('[data-a]').forEach((c) => c.addEventListener('click', () => {
      const a = c.dataset.a!; active.has(a) ? active.delete(a) : active.add(a); filter();
    }));
    hq.onChange(filter);
    for (const id of ['#hfrom', '#hto']) view.querySelector(id)!.addEventListener('input', filter);
    filter();
    view.querySelectorAll<HTMLElement>('[data-sha]').forEach((b) => b.addEventListener('click', async () => {
      if (prefs.editLock) { refuseLocked('editLock'); return; }
      if (!await askConfirm(tx('restoreAsk'), tx('restore'), true)) return;
      try { await api('/api/history/restore', { method: 'POST', body: { sha: b.dataset.sha } }); notify(tx('restored')); play('undo'); document.dispatchEvent(new Event('world-changed')); historyView(outer, embedded); }
      catch (err) { notify((err as Error).message, true); }
    }));
  } catch (err) { notify((err as Error).message, true); }
}

const LOCK_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>';
const UNLOCK_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 017.5-2"/></svg>';
const SECTIONS = [['language', 'secLanguage'], ['appearance', 'secAppearance'], ['comfort', 'secComfort'], ['sounds', 'secSounds'], ['account', 'secAccount'], ['extensions', 'secExtensions'], ['backup', 'secBackup'], ['later', 'secLater']] as const;

/** Settings › Account: the owner's passkeys. */
async function passkeyPanel(view: HTMLElement) {
  const host = view.querySelector<HTMLElement>('#pk-list');
  if (!host) return;
  const add = view.querySelector<HTMLElement & { disabled: boolean }>('#pk-add')!;
  if (!passkeysUsable()) { add.disabled = true; view.querySelector('#pk-why')!.textContent = tx('pkInsecure'); }
  try {
    const { passkeys } = await api<{ passkeys: Array<{ id: string; name: string; created: string; lastUsed?: string }> }>('/api/passkeys');
    hasPasskeys = passkeys.length > 0;
    host.innerHTML = passkeys.length ? passkeys.map((k) => `<li class="pk-row"><span class="pk-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="8" cy="9" r="4"/><path d="M2 21a6 6 0 0112 0M15 11h7M19 11v4M22 11v2"/></svg></span><span class="act-text"><b>${esc(k.name)}</b><small>${esc(tx('pkAdded', { when: new Date(k.created).toLocaleString('en-GB') }))}${k.lastUsed ? ` · ${esc(tx('pkUsed', { when: new Date(k.lastUsed).toLocaleString('en-GB') }))}` : ''}</small></span><md-text-button data-pk-rename="${esc(k.id)}">${esc(tx('pkRename'))}</md-text-button><md-outlined-button data-pk-remove="${esc(k.id)}" class="danger-outline">${esc(tx('extRemoveOk'))}</md-outlined-button></li>`).join('') : `<li class="muted">${esc(tx('pkNone'))}</li>`;
    host.querySelectorAll<HTMLElement>('[data-pk-remove]').forEach((b) => b.addEventListener('click', async () => {
      const k = passkeys.find((x) => x.id === b.dataset.pkRemove)!;
      if (!await askConfirm(tx('pkRemoveAsk', { name: k.name }), tx('extRemoveOk'), true)) return;
      try { await api('/api/passkeys/remove', { method: 'POST', body: { id: k.id } }); notify(tx('pkRemoved', { name: k.name })); } catch (err) { notify((err as Error).message, true); }
      void passkeyPanel(view);
    }));
    host.querySelectorAll<HTMLElement>('[data-pk-rename]').forEach((b) => b.addEventListener('click', async () => {
      const k = passkeys.find((x) => x.id === b.dataset.pkRename)!;
      const name = await askText(tx('pkRename'), tx('pkName'), k.name);
      if (!name) return;
      try { await api('/api/passkeys/rename', { method: 'POST', body: { id: k.id, name } }); } catch (err) { notify((err as Error).message, true); }
      void passkeyPanel(view);
    }));
  } catch (err) { host.textContent = (err as Error).message; }
}

/** Settings › Account: authenticator app codes as a second step after the password. */
async function totpPanel(view: HTMLElement) {
  const box = view.querySelector<HTMLElement>('#totp-box'); if (!box) return;
  let on = false;
  try { on = (await api<{ enabled: boolean }>('/api/authenticator')).enabled; } catch (err) { box.textContent = (err as Error).message; return; }
  const codeField = (id: string) => `<md-outlined-text-field id="${id}" label="${esc(tx('totpCode'))}" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></md-outlined-text-field>`;
  if (on) {
    box.innerHTML = `<p><b>${esc(tx('totpOn'))}</b></p><div class="row-actions">${codeField('totp-off-code')}<md-outlined-button id="totp-off" class="danger-outline">${esc(tx('totpTurnOff'))}</md-outlined-button></div>`;
    box.querySelector('#totp-off')!.addEventListener('click', async () => {
      try { await api('/api/authenticator/disable', { method: 'POST', body: { code: (box.querySelector('#totp-off-code') as HTMLInputElement).value.trim() } }); notify(tx('totpOffDone')); } catch (err) { notify((err as Error).message, true); }
      void totpPanel(view);
    });
    return;
  }
  box.innerHTML = `<div class="row-actions"><md-filled-tonal-button id="totp-begin">${esc(tx('totpSetUp'))}</md-filled-tonal-button></div>`;
  box.querySelector('#totp-begin')!.addEventListener('click', async () => {
    try {
      const { secret, uri } = await api<{ secret: string; uri: string }>('/api/authenticator/begin', { method: 'POST', body: {} });
      const parts = otpauthParts(uri);
      box.innerHTML = `<div class="totp-pair"><div class="totp-qr">${qrSvg(uri, tx('totpQrLabel'))}</div><ol class="totp-steps"><li>${esc(tx('totpStep1'))} <a href="${esc(uri)}">${esc(tx('totpOpenApp'))}</a></li>
        <li>${esc(tx('totpStep2'))}<br><code class="totp-secret" id="totp-secret" hidden>${esc(secret.replace(/(.{4})/g, '$1 ').trim())}</code> <md-text-button id="totp-show" aria-expanded="false" aria-controls="totp-secret">${esc(tx('totpShowKey'))}</md-text-button> <md-text-button id="totp-copy">${esc(tx('toolCopy'))}</md-text-button>
          <br><small class="muted">${esc(tx('totpParams', { algorithm: parts.algorithm, digits: parts.digits, period: parts.period }))}</small></li>
        <li>${esc(tx('totpStep3'))}</li></ol></div><div class="row-actions">${codeField('totp-code')}<md-filled-button id="totp-confirm">${esc(tx('totpConfirm'))}</md-filled-button></div>`;
      box.querySelector('#totp-show')!.addEventListener('click', (e) => { const c = box.querySelector<HTMLElement>('#totp-secret')!; c.hidden = !c.hidden; const b = e.currentTarget as HTMLElement; b.setAttribute('aria-expanded', String(!c.hidden)); b.textContent = tx(c.hidden ? 'totpShowKey' : 'totpHideKey'); });
      box.querySelector('#totp-copy')!.addEventListener('click', () => navigator.clipboard?.writeText(secret).then(() => notify(tx('copied'))));
      box.querySelector('#totp-confirm')!.addEventListener('click', async () => {
        try { await api('/api/authenticator/confirm', { method: 'POST', body: { code: (box.querySelector('#totp-code') as HTMLInputElement).value.trim() } }); notify(tx('totpOnDone')); play('success'); void totpPanel(view); }
        catch (err) { notify((err as Error).message, true); }
      });
    } catch (err) { notify((err as Error).message, true); }
  });
}

async function addPasskey(view: HTMLElement) {
  const name = await askText(tx('pkAdd'), tx('pkName'), /Mac|iPhone|iPad/.test(navigator.userAgent) ? 'Apple device' : /Android/.test(navigator.userAgent) ? 'Android phone' : /Windows/.test(navigator.userAgent) ? 'Windows Hello' : 'Passkey');
  if (!name) return;
  try {
    const { options, ticket } = await api<{ options: Parameters<typeof startRegistration>[0]['optionsJSON']; ticket: string }>('/api/passkeys/options', { method: 'POST', body: {} });
    const response = await startRegistration({ optionsJSON: options });
    await api('/api/passkeys/add', { method: 'POST', body: { ticket, response, name } });
    notify(tx('pkAddedMsg', { name })); play('create');
  } catch (err) { notify((err as Error).name === 'NotAllowedError' ? tx('pkCancelled') : (err as Error).name === 'InvalidStateError' ? tx('pkAlready') : (err as Error).message, true); }
  void passkeyPanel(view);
}

async function extensionsPanel(view: HTMLElement) {
  const host = view.querySelector<HTMLElement>('#ext-list');
  if (!host) return;
  let data: ExtState;
  try { data = await loadExtensions(); } catch (e) { host.innerHTML = `<p class="muted">${esc((e as Error).message)}</p>`; return; }
  const q = searchBox('extension-search', tx('searchExtensions'), rx, { compact: true });
  { const old = view.querySelector('#ext-fold'); if (old) { old.previousElementSibling?.remove(); old.replaceWith(...Array.from(old.childNodes)); } } // a redraw starts from the plain row
  const qHost = view.querySelector('#ext-q') ?? view.querySelector('[data-search=extension-search]');
  qHost?.replaceWith(q.el);
  view.querySelector('.ext-bar')?.remove(); view.querySelector('.ext-runs')?.remove();
  const bar = document.createElement('div');
  bar.className = 'ext-bar';
  bar.innerHTML = `<label class="ext-master"><md-switch id="ext-master" ${data.masterOn ? 'selected' : ''} aria-label="${esc(tx('extMaster'))}"></md-switch><span><b>${esc(tx('extMaster'))}</b><small>${esc(tx(data.masterOn ? 'extMasterOn' : 'extMasterOff'))}</small></span></label>
    <span class="spacer"></span>
    ${prefs.schoolMode ? `<span class="muted">${esc(tx('schoolNoAdd'))}</span>` : `<md-outlined-button id="ext-zip">${esc(tx('extAddZip'))}</md-outlined-button><md-outlined-button id="ext-link">${esc(tx('extAddLink'))}</md-outlined-button>`}<input type="file" id="ext-zip-file" accept=".zip,application/zip" hidden>
    ${data.canAddFolder && desktopBridge ? `<md-outlined-button id="ext-folder">${esc(tx('extAddFolder'))}</md-outlined-button>` : ''}
    ${data.folder && desktopBridge?.openDataFolder ? `<md-text-button id="ext-open">${esc(tx('extOpenFolder'))}</md-text-button>` : ''}
    <md-text-button id="ext-reload">${esc(tx('extReload'))}</md-text-button>`;
  q.el.before(bar);
  const syncExtFold = foldFilters(q.el, [q.el], () => (q.query().trim() ? 1 : 0), 'ext-fold');
  q.onChange(syncExtFold);
  bar.querySelector('#ext-master')!.addEventListener('change', async (ev) => {
    const on = (ev.target as HTMLElement & { selected: boolean }).selected;
    await api('/api/extensions/master', { method: 'POST', body: { on } }).catch((err) => notify((err as Error).message, true));
    notify(tx(on ? 'extMasterOn' : 'extMasterOff')); void extensionsPanel(view);
  });
  bar.querySelector('#ext-reload')!.addEventListener('click', () => { void extensionsPanel(view); notify(tx('extReloaded')); });
  bar.querySelector('#ext-open')?.addEventListener('click', async () => { const r = await desktopBridge!.openDataFolder!(data.folder!); if (r) notify(r, true); });
  // Adding asks before replacing an installed copy with a different version.
  const added = async (doIt: (replace: boolean) => Promise<Response>) => {
    let r = await doIt(false);
    let j = await r.json().catch(() => ({}));
    if (r.status === 409 && j.replace) {
      if (!await askConfirm(tx('extReplace', { id: j.id, installed: j.installed, incoming: j.incoming }), tx('extReplaceOk'), true, tx('extReplaceOk'))) return;
      r = await doIt(true); j = await r.json().catch(() => ({}));
    }
    if (!r.ok) { notify(j.error ?? `${r.status}`, true); return; }
    notify(j.sha256 ? tx('extAddedSha', { name: j.name, version: j.version, sha: j.sha256 }) : tx('extAdded', { name: j.name, version: j.version })); play('create'); void extensionsPanel(view);
  };
  const zipIn = bar.querySelector<HTMLInputElement>('#ext-zip-file')!;
  bar.querySelector('#ext-zip')?.addEventListener('click', () => zipIn.click());
  zipIn.addEventListener('change', () => {
    const f = zipIn.files?.[0]; if (!f) return;
    void added((replace) => fetch('/api/extensions/upload', { method: 'POST', headers: { 'content-type': 'application/zip', 'x-map-editor': '1', ...(replace ? { 'x-replace': '1' } : {}) }, body: f }));
    zipIn.value = '';
  });
  // A dialog rather than prompt(): the desktop app has no prompt(), and the SHA-256 needs its own field.
  bar.querySelector('#ext-link')?.addEventListener('click', () => {
    const dlg = document.createElement('md-dialog') as HTMLElement & { show: () => void; close: () => void; returnValue: string };
    dlg.innerHTML = `<div slot="headline">${esc(tx('extAddLink'))}</div>
      <form slot="content" id="ext-link-form" method="dialog" class="stack">
        <md-outlined-text-field name="url" type="url" label="${esc(tx('extLinkAsk'))}" required></md-outlined-text-field>
        <p class="muted">${esc(tx('extLinkOff'))}</p>
        <md-outlined-text-field name="sha" label="${esc(tx('extShaLabel'))}" supporting-text="${esc(tx('extShaNote'))}" maxlength="64"></md-outlined-text-field>
      </form>
      <div slot="actions"><md-text-button form="ext-link-form" value="cancel">${esc(tx('cancel'))}</md-text-button><md-filled-button form="ext-link-form" value="ok">${esc(tx('extInstall'))}</md-filled-button></div>`;
    document.body.append(dlg);
    dlg.show();
    dlg.addEventListener('closed', () => {
      const link = (dlg.querySelector('[name=url]') as HTMLInputElement).value.trim();
      const sha = (dlg.querySelector('[name=sha]') as HTMLInputElement).value.trim();
      const ok = dlg.returnValue === 'ok';
      dlg.remove();
      if (!ok || !link) return;
      void added((replace) => fetch('/api/extensions/add-url', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: link, replace, ...(sha ? { sha256: sha } : {}) }) }));
    });
  });
  bar.querySelector('#ext-folder')?.addEventListener('click', async () => {
    const dir = await desktopBridge!.pickFolder(); if (!dir) return;
    void added((replace) => fetch('/api/extensions/add-folder', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: dir, replace }) }));
  });
  const card = (e: ExtInfo) => `<article class="ext-card${e.error ? ' broken' : ''}" data-ext="${esc(e.id)}">
      <header><span class="ext-icon" aria-hidden="true">${esc(e.name.slice(0, 1).toUpperCase())}</span><span class="ext-title"><b>${esc(e.name)}</b><small>${esc(e.version)} · ${esc(e.builtIn ? tx('extBuiltIn') : tx('extYours'))}${e.needsConsent && !e.error ? ` · ${esc(tx('extNeedsConsent'))}` : ''}</small></span>
      ${e.error ? '' : `<md-switch data-ext-toggle="${esc(e.id)}" ${e.enabled ? 'selected' : ''} aria-label="${esc(e.name)}"></md-switch>`}</header>
      ${e.error ? `<p class="ext-error" role="alert">${esc(e.error)}</p>` : `<p>${esc(e.description ?? '')}</p>
      <ul class="ext-perms">${e.permissions.map((p) => `<li>${esc(data.perms[p] ?? p)}</li>`).join('')}</ul>
      <div class="ext-cmds">${e.commands.map((c) => `<md-assist-chip data-ext-run="${esc(e.id)}" data-cmd="${esc(c.id)}" label="${esc(c.title)}" ${e.enabled && data.masterOn ? '' : 'disabled'}></md-assist-chip>`).join('')}</div>`}
      ${e.builtIn ? '' : `<md-text-button class="ext-remove" data-ext-remove="${esc(e.id)}">${esc(tx('extRemove'))}</md-text-button>`}
    </article>`;
  host.innerHTML = data.list.length ? data.list.map(card).join('') : `<p class="muted">${esc(tx('extNone'))}</p>`;
  const cards = Array.from(host.querySelectorAll<HTMLElement>('[data-ext]'));
  view.querySelectorAll('.ext-selbar').forEach((x) => x.remove());
  const xPicked = cards.length > 1 ? pickBar(cards, host, (i) => data.list[i].name, 'selectExtNote') : new Set<number>();
  host.previousElementSibling?.classList.contains('h-selbar') && host.previousElementSibling.classList.add('ext-selbar');
  const xTake = (i: number) => !cards[i]?.hidden && (!xPicked.size || xPicked.has(i));
  const none = document.createElement('p'); none.className = 'muted'; none.hidden = true; host.after(none);
  view.querySelector('.ext-export')?.remove();
  const ex = exportButton(tx('export'), exportNames(), (f) => downloadRows(
    data.list.filter((_e, i) => xTake(i)).map((e) => ({ id: e.id, name: e.name, version: e.version, builtIn: e.builtIn, enabled: e.enabled, permissions: e.permissions.join(' '), commands: e.commands.map((c) => c.title).join('; ') })),
    ['id', 'name', 'version', 'builtIn', 'enabled', 'permissions', 'commands'], f, tx('secExtensions'), 'map-editor-extensions'));
  ex.classList.add('ext-export');
  q.el.after(ex);
  // Bulk action: switch off every extension that is shown (after the search) and on.
  view.querySelector('.ext-bulk')?.remove();
  const bulk = document.createElement('md-outlined-button'); bulk.className = 'ext-bulk'; bulk.textContent = tx('extOffShown');
  bulk.addEventListener('click', async () => {
    const shown = data.list.filter((e, i) => xTake(i) && e.enabled);
    if (!shown.length) { notify(tx('extOffNone')); return; }
    if (!await askConfirm(tx('extOffAsk', { n: shown.length, list: shown.map((e) => e.name).join(', ') }), tx('extOffOk'), true, tx('extOffOk'))) return;
    const failed: string[] = [];
    for (const e of shown) { try { await api('/api/extensions/enable', { method: 'POST', body: { id: e.id, enabled: false } }); } catch (err) { failed.push(`${e.name}: ${(err as Error).message}`); } }
    // One line says how many were switched off and names the ones that were not, with the reason.
    notify(tx('extOffDone', { n: shown.length - failed.length }) + (failed.length ? ` ${tx('binSkipped', { list: failed.join('; ') })}` : ''), failed.length > 0); void loadExtensions().catch(() => undefined); void extensionsPanel(view);
  });
  (view.querySelector('#ext-fold') ?? ex).after(bulk); // an action, so it stays in view when the filters are folded away
  let run = 0;
  q.onChange(async () => {
    const my = ++run;
    const hits = await q.filter(data.list.map((e) => `${e.name} ${e.description ?? ''} ${e.commands.map((c) => c.title).join(' ')} ${e.permissions.join(' ')}`)) ?? data.list.map(() => false);
    if (my !== run) return;
    cards.forEach((c, i) => { c.hidden = !hits[i]; });
    none.hidden = hits.some(Boolean); none.textContent = tx('noMatches');
  });
  host.querySelectorAll<HTMLElement & { selected: boolean }>('[data-ext-toggle]').forEach((sw) => sw.addEventListener('change', async () => {
    const e = data.list.find((x) => x.id === sw.dataset.extToggle)!;
    if (!sw.selected) { await api('/api/extensions/enable', { method: 'POST', body: { id: e.id, enabled: false } }).catch((err) => notify((err as Error).message, true)); void extensionsPanel(view); return; }
    sw.selected = false; // only switched on after the user allows the permissions
    const dlg = document.createElement('md-dialog') as HTMLElement & { show: () => void; close: () => void; returnValue: string };
    dlg.innerHTML = `<div slot="headline">${esc(tx('extAllowTitle', { name: e.name }))}</div>
      <form slot="content" id="ext-consent" method="dialog"><p>${esc(tx('extAllowBody'))}</p><ul class="ext-perms">${e.permissions.map((p) => `<li>${esc(data.perms[p] ?? p)}</li>`).join('') || `<li>${esc(tx('extNoPerms'))}</li>`}</ul></form>
      <div slot="actions"><md-text-button form="ext-consent" value="cancel">${esc(tx('cancel'))}</md-text-button><md-filled-button form="ext-consent" value="allow">${esc(tx('extAllow'))}</md-filled-button></div>`;
    document.body.append(dlg);
    dlg.addEventListener('closed', async () => {
      const ok = dlg.returnValue === 'allow';
      dlg.remove();
      if (!ok) { sw.focus(); return; }
      try { await api('/api/extensions/enable', { method: 'POST', body: { id: e.id, enabled: true, permissionKey: e.permissionKey } }); notify(tx('extOn', { name: e.name })); }
      catch (err) { notify((err as Error).message, true); }
      void extensionsPanel(view);
    });
    dlg.show();
  }));
  host.querySelectorAll<HTMLElement>('[data-ext-run]').forEach((c) => c.addEventListener('click', async () => { await runExtension(c.dataset.extRun!, c.dataset.cmd!); void showRuns(); }));
  host.querySelectorAll<HTMLElement>('[data-ext-remove]').forEach((b) => b.addEventListener('click', async () => {
    const e = data.list.find((x) => x.id === b.dataset.extRemove)!;
    if (!await askConfirm(tx('extRemoveAsk', { name: e.name }), tx('extRemoveOk'), true)) return;
    try { await api('/api/extensions/remove', { method: 'POST', body: { id: e.id } }); notify(tx('extRemoved', { name: e.name })); } catch (err) { notify((err as Error).message, true); }
    void extensionsPanel(view);
  }));
  // Recent runs: what ran, when, how long, and whether it worked.
  const runsEl = document.createElement('section');
  runsEl.className = 'ext-runs';
  host.after(runsEl);
  async function showRuns() {
    let runs: Array<{ at: string; name: string; command: string; ok: boolean; message: string; ms: number; ops: number }> = [];
    try { runs = (await api<{ runs: typeof runs }>('/api/extensions/runs')).runs; } catch { /* shown empty */ }
    runsEl.innerHTML = `<h3>${esc(tx('extRuns'))}</h3>${runs.length ? `<ol>${runs.slice(0, 20).map((r) => `<li class="${r.ok ? '' : 'bad'}"><span class="dot" aria-hidden="true"></span><span><b>${esc(r.name)} › ${esc(r.command)}</b><small>${esc(new Date(r.at).toLocaleString())} · ${r.ms} ms${r.ops ? ` · ${r.ops} ${esc(tx('extOps'))}` : ''} · ${esc(r.ok ? tx('extRunOk') : tx('extRunFailed'))}</small>${r.message ? `<small>${esc(r.message)}</small>` : ''}</span></li>`).join('')}</ol>` : `<p class="muted">${esc(tx('extNoRuns'))}</p>`}`;
  }
  void showRuns();
}

function settingsView(view: HTMLElement) {
  const sections = SECTIONS.filter(([id]) => !(localOwner && id === 'account'));
  const sec = sections.some(([id]) => id === prefs.settingsSection) ? prefs.settingsSection : 'language';
  // Every switch can be locked on its own, so it cannot be changed by accident (here or in the palette).
  const lockedSet = new Set(prefs.lockedSettings);
  // Where the value comes from: the built-in choice, or the person's own change, always naming the built-in one.
  const fromLine = (id: string, on: boolean) => {
    const key = SWITCH_PREF[id]; if (!key) return '';
    const base = Boolean(defaults[key]); const device = DEVICE_DEFAULT.has(key);
    const v = txWith(on === base ? (device ? 'fromDevice' : 'fromBuiltIn') : (device ? 'fromYouDevice' : 'fromYou'), { v: base ? 'wordOn' : 'wordOff' });
    return `<small class="set-from${on === base ? '' : ' changed'}" data-from="${on === base ? 'built-in' : 'you'}">${esc(v)}</small>`;
  };
  // The same line for values that are not switches: language, levels, times, colour, volume and speed.
  const VALUE_FROM: Record<string, { keys: (keyof Prefs)[]; show: (p: Prefs) => string }> = {
    lang: { keys: ['lang'], show: (p) => (p.lang === 'en' ? 'English' : p.lang === 'yue' ? '粵語' : 'English + 粵語') },
    funnyEn: { keys: ['funnyEn'], show: (p) => String(p.funnyEn) },
    funnyYue: { keys: ['funnyYue'], show: (p) => String(p.funnyYue) },
    darkTimes: { keys: ['darkFrom', 'darkTo'], show: (p) => `${p.darkFrom} – ${p.darkTo}` },
    seed: { keys: ['seed'], show: (p) => (p.seed === RAINBOW ? tx('rainbow') : p.seed) },
    volume: { keys: ['soundVolume'], show: (p) => `${p.soundVolume}%` },
    quietTimes: { keys: ['quietFrom', 'quietTo'], show: (p) => `${p.quietFrom} – ${p.quietTo}` },
    narrateRate: { keys: ['narrateRate'], show: (p) => `${(p.narrateRate / 10).toFixed(1)}×` },
  };
  const valFrom = (group: string) => {
    const g = VALUE_FROM[group]; const same = g.keys.every((k) => JSON.stringify(prefs[k]) === JSON.stringify(defaults[k]));
    return `<small class="set-from${same ? '' : ' changed'}" data-from-group="${group}" data-from="${same ? 'built-in' : 'you'}">${esc(tx(same ? 'fromBuiltIn' : 'fromYou', { v: g.show(defaults) }))}</small>`;
  };
  const VALUE_TITLE: Record<string, Key> = { lang: 'secLanguage', funnyEn: 'funnyEn', funnyYue: 'funnyYue', darkTimes: 'darkSchedule', seed: 'seed', volume: 'soundVolume', quietTimes: 'quietHours', narrateRate: 'narrateRate' };
  const valMore = (group: string) => {
    const kept = VALUE_FROM[group].keys.every((k) => (TRACKED as readonly string[]).includes(k));
    return `<details class="set-more"><summary aria-label="${esc(tx('moreAbout'))}: ${esc(tx(VALUE_TITLE[group]))}">${esc(tx('moreAbout'))}</summary><ul><li>${esc(tx('moreSaved'))}</li><li>${esc(tx(kept ? 'moreUndo' : 'moreNoUndo'))}</li></ul></details>`;
  };
  const refreshFrom = () => view.querySelectorAll<HTMLElement>('[data-from-group]').forEach((el) => { el.outerHTML = valFrom(el.dataset.fromGroup as string); });
  // The full explanation stays folded away until asked for: what it does, where it is saved, how to put it back.
  const moreAbout = (id: string, title: string) => {
    const key = SWITCH_PREF[id]; const kept = key && (TRACKED as readonly string[]).includes(key);
    return `<details class="set-more"><summary aria-label="${esc(tx('moreAbout'))}: ${esc(title)}">${esc(tx('moreAbout'))}</summary><ul><li>${esc(tx('moreSaved'))}</li><li>${esc(tx(kept ? 'moreUndo' : 'moreNoUndo'))}</li><li>${esc(tx('moreLock'))}</li></ul></details>`;
  };
  const sw = (id: string, label: Key, note: Key, on: boolean) => { const locked = lockedSet.has(id); return `<div class="set-row${locked ? ' locked' : ''}" data-find="${esc(tx(label))} ${esc(tx(note))}"><label for="${id}"><span><b>${esc(tx(label))}</b><small>${esc(tx(locked ? 'settingLocked' : note))}</small>${fromLine(id, on)}</span></label>
    <md-icon-button class="set-lock" data-lock="${id}" data-name="${esc(tx(label))}" aria-pressed="${locked}" aria-label="${esc(tx(locked ? 'unlockSetting' : 'lockSetting', { name: tx(label) }))}" title="${esc(tx(locked ? 'unlockSetting' : 'lockSetting', { name: tx(label) }))}">${locked ? LOCK_SVG : UNLOCK_SVG}</md-icon-button>
    <md-switch id="${id}" ${on ? 'selected' : ''} ${locked ? 'disabled' : ''} aria-label="${esc(tx(label))}"></md-switch>${moreAbout(id, tx(label))}</div>`; };
  const body: Record<string, string> = {
    language: `<div class="set-langs" role="group" aria-label="${esc(tx('secLanguage'))}" data-find="English 粵語 ${esc(tx('secLanguage'))}">${(['en', 'yue', 'both'] as const).map((l) => `<button class="set-lang${prefs.lang === l ? ' on' : ''}" data-set-lang="${l}" aria-pressed="${prefs.lang === l}">${l === 'en' ? 'English' : l === 'yue' ? '粵語' : 'English + 粵語'}</button>`).join('')}</div>${valFrom('lang')}${valMore('lang')}
      <div class="set-sliders">
        <label class="set-slider" data-find="${esc(tx('funnyEn'))}"><span><b>${esc(tx('funnyEn'))}</b><em>${prefs.funnyEn}</em></span><md-slider id="fen" min="1" max="5" step="1" ticks labeled value="${prefs.funnyEn}"></md-slider><md-text-button type="button" class="slider-reset" data-reset-level="funnyEn" ${prefs.funnyEn === defaults.funnyEn ? 'disabled' : ''} aria-label="${esc(tx('reset'))}: ${esc(tx('funnyEn'))}">${esc(tx('reset'))}</md-text-button>${valFrom('funnyEn')}${valMore('funnyEn')}</label>
        <label class="set-slider" data-find="${esc(tx('funnyYue'))}"><span><b>${esc(tx('funnyYue'))}</b><em>${prefs.funnyYue}</em></span><md-slider id="fyue" min="1" max="5" step="1" ticks labeled value="${prefs.funnyYue}"></md-slider><md-text-button type="button" class="slider-reset" data-reset-level="funnyYue" ${prefs.funnyYue === defaults.funnyYue ? 'disabled' : ''} aria-label="${esc(tx('reset'))}: ${esc(tx('funnyYue'))}">${esc(tx('reset'))}</md-text-button>${valFrom('funnyYue')}${valMore('funnyYue')}</label>
      </div><p class="muted">${esc(tx('funnyNote'))}</p>
      <div class="set-row" data-find="${esc(tx('appNameSet'))} ${esc(tx('appNameNote'))}"><label for="app-name"><span><b>${esc(tx('appNameSet'))}</b><small>${esc(tx('appNameNote'))}</small></span></label><md-outlined-text-field id="app-name" maxlength="40" value="${esc(prefs.appName)}" placeholder="${esc(tx('appName'))}" aria-label="${esc(tx('appNameSet'))}"></md-outlined-text-field><md-text-button id="app-name-reset">${esc(tx('reset'))}</md-text-button></div>
      ${sw('emoji', 'emojiDialogs', 'emojiDialogsNote', prefs.emojiDialogs)}
      <div class="set-row vocab-row" data-find="${esc(tx('vocab'))} ${esc(tx('vocabNote'))}"><span><b>${esc(tx('vocab'))}</b><small>${esc(tx('vocabNote'))}</small><small id="vocab-state" role="status" class="${vocabRefused ? 'vocab-bad' : ''}">${esc(prefs.schoolMode ? tx('vocabStateSchool') : vocabRefused ? tx('vocabStateBad') : vocabCount() ? tx('vocabStateOn', { n: vocabCount() }) : tx('vocabStateNone'))}</small></span></div>
      <div class="row-actions"><md-filled-tonal-button id="vocab-up" ${prefs.schoolMode ? 'disabled' : ''}>${esc(tx(vocabCount() ? 'vocabReplace' : 'vocabUpload'))}</md-filled-tonal-button><md-outlined-button id="vocab-template">${esc(tx('vocabTemplate'))}</md-outlined-button>${vocabCount() ? `<md-text-button id="vocab-reset">${esc(tx('vocabReset'))}</md-text-button>` : ''}<input type="file" id="vocab-file" accept=".json,application/json" hidden></div>`,
    appearance: `${sw('dark', 'dark', 'darkNote', prefs.dark)}${sw('dsched', 'darkSchedule', 'darkScheduleNote', prefs.darkSchedule)}
      <div class="set-times" data-find="${esc(tx('darkSchedule'))} ${esc(tx('darkFrom'))} ${esc(tx('darkTo'))}"><md-outlined-text-field id="dfrom" type="time" label="${esc(tx('darkFrom'))}" value="${prefs.darkFrom}"></md-outlined-text-field><md-outlined-text-field id="dto" type="time" label="${esc(tx('darkTo'))}" value="${prefs.darkTo}"></md-outlined-text-field><small class="set-note">${esc(tx('timesNote'))}</small>${valFrom('darkTimes')}${valMore('darkTimes')}</div>${sw('ds', 'dimSum', 'dimSumNote', prefs.dimSum)}
      <div class="set-row seed-row" data-find="${esc(tx('seed'))}"><span><b>${esc(tx('seed'))}</b>${valFrom('seed')}${valMore('seed')}</span><span class="seed-now"><span class="seed-swatch ${prefs.seed === RAINBOW ? 'rainbow' : ''}" style="background:${prefs.seed === RAINBOW ? 'none' : esc(prefs.seed)}"></span><code>${esc(prefs.seed === RAINBOW ? tx('rainbow') : prefs.seed)}</code><md-text-button id="seed-reset">${esc(tx('reset'))}</md-text-button></span></div>
      <div class="row-actions" data-find="${esc(tx('resetLayouts'))} dockview panels"><md-outlined-button id="reset-layouts">${esc(tx('resetLayouts'))}</md-outlined-button></div>
      <h3 data-find="${esc(tx('elemAppearance'))}">${esc(tx('elemAppearance'))}</h3><p class="muted">${esc(tx('elemAppearanceNote'))}</p>
      <div class="tone-grid">${TONE_ELEMENTS.map(([el, key]) => `<label class="tone-row" data-find="${esc(tx(key))}"><span>${esc(tx(key))}</span><select data-tone="${el}"><option value="">${esc(tx('toneDefault'))}</option>${TONES.map((t) => `<option value="${t}" ${prefs.tones?.[el] === t ? 'selected' : ''}>${esc(tx(`tone_${t}` as Key))}</option>`).join('')}</select></label>`).join('')}</div>
      <div class="row-actions" data-find="${esc(tx('logo'))}"><span class="logo-preview logo${customLogo() ? ' custom' : ''}"${customLogo() ? ` style="background-image:url(${customLogo()})"` : ''} aria-hidden="true"></span><md-outlined-button id="logo-up">${esc(tx('logoUpload'))}</md-outlined-button>${customLogo() ? `<md-text-button id="logo-reset">${esc(tx('logoReset'))}</md-text-button>` : ''}<input type="file" id="logo-file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>
      <div id="seed-picker" data-find="${esc(tx('seed'))} colour color"></div>`,
    comfort: `<div class="row-actions" data-find="${esc(tx('tourTake'))} ${esc(tx('tourThisPage'))}"><md-filled-tonal-button id="set-tour">${esc(tx('tourTake'))}</md-filled-tonal-button></div>${sw('rm', 'reduceMotion', 'reduceMotionNote', prefs.reduceMotion)}${sw('lt', 'largeText', 'largeTextNote', prefs.largeText)}${sw('elock', 'editLock', 'editLockNote', prefs.editLock)}${sw('tko', 'takeovers', 'takeoversNote', prefs.takeovers)}${sw('llock', 'layoutLocked', 'layoutLockedNote', prefs.layoutLocked)}${sw('tlock', 'tabsLocked', 'tabsLockedNote', prefs.tabsLocked)}${sw('slock', 'settingsLocked', 'settingsLockedNote', prefs.settingsLocked)}${sw('focus', 'focusMode', 'focusModeNote', prefs.focusMode)}${sw('school', 'schoolMode', 'schoolModeNote', prefs.schoolMode)}`,
    backup: `<p data-find="${esc(tx('exportSettings'))} ${esc(tx('importSettings'))}">${esc(tx('settingsSaved'))}</p>
      <div class="row-actions"><md-filled-tonal-button id="exp">${esc(tx('exportSettings'))}</md-filled-tonal-button><md-outlined-button id="imp">${esc(tx('importSettings'))}</md-outlined-button><input id="imp-file" type="file" accept="application/json,.json" hidden></div>
      ${desktopBridge?.dataFolder ? `<h3 data-find="${esc(tx('dataFolder'))} ${esc(tx('dataFolderNote'))}">${esc(tx('dataFolder'))}</h3><div class="data-folder" id="data-folder" data-find="${esc(tx('dataFolder'))}"><p class="muted">${esc(tx('dataFolderNote'))}</p><dl><dt>${esc(tx('dataFolderWhere'))}</dt><dd><code id="df-path">…</code></dd><dt>${esc(tx('dataFolderSize'))}</dt><dd id="df-size">…</dd><dt>${esc(tx('dataFolderWorlds'))}</dt><dd><code id="df-worlds">…</code></dd></dl><div class="row-actions"><md-filled-tonal-button id="df-open">${esc(tx('dataFolderOpen'))}</md-filled-tonal-button><md-outlined-button id="df-copy">${esc(tx('dataFolderCopy'))}</md-outlined-button>${desktopBridge.moveDataFolder ? `<md-outlined-button id="df-move">${esc(tx('dataFolderMove'))}</md-outlined-button><md-text-button id="df-default" hidden>${esc(tx('dataFolderDefault'))}</md-text-button>` : ''}</div><p class="muted" id="df-status" role="status" hidden></p>${desktopBridge.worldsFolder ? `<h4>${esc(tx('worldsFolders'))}</h4><p class="muted">${esc(tx('worldsFoldersNote'))}</p><ul class="wf-list" id="wf-list"></ul><div class="row-actions"><md-outlined-button id="wf-add">${esc(tx('worldsFolderAdd'))}</md-outlined-button></div>` : ''}</div>` : ''}
      <h3 data-find="${esc(tx('settingsHistory'))}">${esc(tx('settingsHistory'))}</h3><ol class="set-history" id="sh"></ol>`,
    sounds: `${sw('snd', 'soundEffects', 'soundEffectsNote', prefs.sounds)}
      <label class="set-slider" data-find="${esc(tx('soundVolume'))}"><span><b>${esc(tx('soundVolume'))}</b><em id="vol-n">${prefs.soundVolume}%</em></span><md-slider id="vol" min="0" max="100" step="10" labeled value="${prefs.soundVolume}" aria-label="${esc(tx('soundVolume'))}"></md-slider><small class="set-note">${esc(tx('soundVolumeNote'))}</small>${valFrom('volume')}${valMore('volume')}</label>
      <div class="row-actions" data-find="${esc(tx('soundTry'))}"><md-outlined-button id="snd-try">${esc(tx('soundTry'))}</md-outlined-button></div>
      <section class="cue-list" data-find="${esc(tx('cueList'))} ${esc(tx('cueListNote'))}" aria-labelledby="cue-list-h"><h3 id="cue-list-h">${esc(tx('cueList'))}</h3><p class="muted">${esc(tx('cueListNote'))}</p>
        <ul>${CUE_ORDER.map((c) => `<li><button type="button" class="cue-play" data-cue="${c}" aria-label="${esc(tx('cuePlay', { name: tx(`cue_${c}` as Key) }))}">${iconSvg('play', 20)}</button><span><b>${esc(tx(`cue_${c}` as Key))}</b><small>${esc(tx(`cueFor_${c}` as Key))}</small></span><code>${cueNotes(c).join(' · ')} Hz</code></li>`).join('')}</ul></section>
      ${sw('quiet', 'quietHours', 'quietHoursNote', prefs.quietHours)}
      <div class="set-times" data-find="${esc(tx('quietHours'))} ${esc(tx('quietFrom'))} ${esc(tx('quietTo'))}"><md-outlined-text-field id="qfrom" type="time" label="${esc(tx('quietFrom'))}" value="${prefs.quietFrom}"></md-outlined-text-field><md-outlined-text-field id="qto" type="time" label="${esc(tx('quietTo'))}" value="${prefs.quietTo}"></md-outlined-text-field><small class="set-note">${esc(tx('timesNote'))}</small>${valFrom('quietTimes')}${valMore('quietTimes')}</div>
      ${sw('nar', 'narrate', 'narrateNote', prefs.narrate)}
      <label class="set-slider" data-find="${esc(tx('narrateRate'))}"><span><b>${esc(tx('narrateRate'))}</b><em id="nar-n">${(prefs.narrateRate / 10).toFixed(1)}×</em></span><md-slider id="nar-rate" min="5" max="20" step="1" labeled value="${prefs.narrateRate}" aria-label="${esc(tx('narrateRate'))}"></md-slider><small class="set-note">${esc(tx('narrateRateNote'))}</small>${valFrom('narrateRate')}${valMore('narrateRate')}</label>
      <div class="row-actions" data-find="${esc(tx('narrateTry'))}"><md-outlined-button id="nar-try">${esc(tx('narrateTry'))}</md-outlined-button></div>`,
    extensions: `<p data-find="${esc(tx('extIntro'))}">${esc(tx('extIntro'))}</p><div id="ext-q"></div><div class="ext-list" id="ext-list" aria-live="polite"><md-linear-progress indeterminate></md-linear-progress></div>`,
    account: `<p data-find="${esc(tx('pkIntro'))} passkey">${esc(tx('pkIntro'))}</p>
      <div class="row-actions" data-find="${esc(tx('pkAdd'))}"><md-filled-tonal-button id="pk-add">${esc(tx('pkAdd'))}</md-filled-tonal-button><span class="muted" id="pk-why"></span></div>
      <ol class="act-list" id="pk-list" aria-live="polite"><li><md-linear-progress indeterminate></md-linear-progress></li></ol>
      <h3 data-find="${esc(tx('totpTitle'))} 2FA">${esc(tx('totpTitle'))}</h3><p class="muted">${esc(tx('totpIntro'))}</p><div id="totp-box" aria-live="polite"></div>`,
    later: `<p data-find="${esc(tx('laterList'))}">${esc(tx('laterList'))}</p>`,
  };
  view.innerHTML = `<div class="settings">
    <nav class="set-nav" aria-label="${esc(tx('settings'))}"><h1>${esc(tx('settings'))}</h1>
      <div id="ss-host"></div>
      <div role="tablist" aria-orientation="vertical">${sections.map(([id, k]) => `<button role="tab" class="set-tab${id === sec ? ' on' : ''}" aria-selected="${id === sec}" data-sec="${id}">${esc(tx(k))}</button>`).join('')}</div></nav>
    <main class="set-main" id="set-main">${sections.map(([id, k]) => `<section class="set-sec" data-sec-body="${id}" ${id === sec ? '' : 'hidden'}><h2>${esc(tx(k))}</h2>${body[id]}</section>`).join('')}
      <p class="muted" id="ss-none" hidden></p></main></div>`;
  // A locked Settings screen can be read but not changed, until it is unlocked here (which asks first).
  if (prefs.settingsLocked) {
    const main = view.querySelector<HTMLElement>('#set-main')!;
    main.querySelectorAll('.set-sec').forEach((sec) => { sec.setAttribute('inert', ''); sec.classList.add('screen-locked'); });
    const bar = document.createElement('div');
    bar.className = 'banner lock-banner'; bar.setAttribute('role', 'status');
    bar.innerHTML = `<div><b>${esc(tx('settingsLocked'))}</b><p>${esc(tx('settingsLockedBanner'))}</p></div><md-filled-button id="unlock-settings">${esc(tx('unlockScreen'))}</md-filled-button>`;
    main.prepend(bar);
    bar.querySelector('#unlock-settings')!.addEventListener('click', async () => { if (!await askUnlock(tx('settingsLocked'))) return; prefs.settingsLocked = false; savePrefs(); render(); notify(tx('settingUnlockedMsg')); });
  }
  view.querySelectorAll<HTMLElement>('[data-sec]').forEach((b) => b.addEventListener('click', () => { prefs.settingsSection = b.dataset.sec!; savePrefs(); render(); }));
  view.querySelector('[role=tablist]')!.addEventListener('keydown', (e) => {
    const ke = e as KeyboardEvent; if (ke.key !== 'ArrowDown' && ke.key !== 'ArrowUp') return;
    const tabs = Array.from(view.querySelectorAll<HTMLElement>('[data-sec]')); const i = tabs.indexOf(document.activeElement as HTMLElement);
    tabs[(i + (ke.key === 'ArrowDown' ? 1 : tabs.length - 1)) % tabs.length]?.focus(); ke.preventDefault();
  });
  // Search shows every matching row across all sections at once.
  const ss = searchBox('settings-search', tx('searchSettings'), rx);
  view.querySelector('#ss-host')!.replaceWith(ss.el);
  const findRows = Array.from(view.querySelectorAll<HTMLElement>('[data-sec-body] [data-find]'));
  let ssRun = 0;
  ss.onChange(async () => {
    const my = ++ssRun;
    const q = ss.query().trim();
    const hits = await ss.filter(findRows.map((r) => r.dataset.find!)) ?? findRows.map(() => false);
    if (my !== ssRun) return;
    let count = 0;
    view.querySelectorAll<HTMLElement>('[data-sec-body]').forEach((secEl) => {
      if (!q) { secEl.hidden = secEl.dataset.secBody !== sec; secEl.querySelectorAll<HTMLElement>('[data-find]').forEach((r) => r.hidden = false); return; }
      let any = false;
      secEl.querySelectorAll<HTMLElement>('[data-find]').forEach((r) => { const m = hits[findRows.indexOf(r)]; r.hidden = !m; any ||= m; if (m) count++; });
      secEl.hidden = !any;
    });
    const none = view.querySelector<HTMLElement>('#ss-none')!; none.hidden = !q || count > 0; none.textContent = tx('noSettingMatch', { q });
  });
  if (sec === 'extensions' || ss.query()) void extensionsPanel(view);
  if (!localOwner && (sec === 'account' || ss.query())) { void totpPanel(view); void passkeyPanel(view); view.querySelector('#pk-add')?.addEventListener('click', () => { void addPasskey(view); }); }
  view.querySelectorAll<HTMLElement>('[data-set-lang]').forEach((b) => b.addEventListener('click', () => { prefs.lang = b.dataset.setLang as Prefs['lang']; savePrefs(); applyTheme(); render(); }));
  const num = (id: string) => Number((view.querySelector(id) as HTMLInputElement).value);
  const sel = (e: Event) => (e.target as HTMLElement & { selected: boolean }).selected;
  // Each funny level has its own Reset, back to the built-in level, without touching the other.
  view.querySelectorAll<HTMLElement>('[data-reset-level]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); const k = b.dataset.resetLevel as 'funnyEn' | 'funnyYue'; prefs[k] = defaults[k]; savePrefs(); render(); }));
  view.querySelector('#fen')!.addEventListener('change', () => { prefs.funnyEn = num('#fen'); savePrefs(); render(); });
  const vf = view.querySelector<HTMLInputElement>('#vocab-file')!;
  view.querySelector('#vocab-up')!.addEventListener('click', () => vf.click());
  vf.addEventListener('change', async () => {
    const f = vf.files?.[0]; vf.value = ''; if (!f) return;
    try {
      const n = await useVocabFile(f);
      render(); notify(tx('vocabStateOn', { n }));
    } catch (err) { render(); notify(tx('vocabBad', { e: (err as Error).message }), true); }
  });
  view.querySelector('#vocab-template')!.addEventListener('click', () => {
    // The portable shape, with a few of the app's own short names as neutral examples to edit.
    const sample = ['worlds', 'tools', 'history', 'settings', 'undo'] as const;
    const entries = Object.fromEntries(sample.flatMap((k) => [[STRINGS[k].en, STRINGS[k].en], [STRINGS[k].yue, STRINGS[k].yue]]));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ schemaVersion: 1, entries }, null, 2)], { type: 'application/json' })); a.download = 'map-editor-words.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  view.querySelector('#vocab-reset')?.addEventListener('click', async () => { if (!await askConfirm(tx('vocabResetAsk'), tx('vocabReset'), true)) return; saveVocab({}); saveWords({}); vocabRefused = false; notify(tx('vocabCleared')); render(); });
  view.querySelector('#fyue')!.addEventListener('change', () => { prefs.funnyYue = num('#fyue'); savePrefs(); render(); });
  view.querySelector('#dark')!.addEventListener('change', (e) => { prefs.dark = sel(e); savePrefs(); applyTheme(); });
  view.querySelector('#rm')!.addEventListener('change', (e) => { prefs.reduceMotion = sel(e); savePrefs(); applyTheme(); });
  view.querySelector('#lt')!.addEventListener('change', (e) => { prefs.largeText = sel(e); savePrefs(); applyTheme(); });
  // After any switch changes, its "where this comes from" line is written again from the saved value.
  view.addEventListener('change', (e) => {
    setTimeout(refreshFrom, 0);
    const el = e.target as HTMLElement; const key = SWITCH_PREF[el.id]; if (!key) return;
    setTimeout(() => { const old = el.closest('.set-row')?.querySelector('.set-from'); if (old) old.outerHTML = fromLine(el.id, Boolean(prefs[key])); }, 0);
  });
  view.querySelector('#ds')!.addEventListener('change', (e) => { prefs.dimSum = sel(e); savePrefs(); });
  view.querySelector('#snd')!.addEventListener('change', (e) => { prefs.sounds = sel(e); savePrefs(); applyTheme(); });
  view.querySelector('#vol')!.addEventListener('change', () => { prefs.soundVolume = num('#vol'); view.querySelector('#vol-n')!.textContent = `${prefs.soundVolume}%`; savePrefs(); applyTheme(); play('success'); });
  view.querySelector('#snd-try')!.addEventListener('click', () => { play('create'); });
  view.querySelectorAll<HTMLElement>('.cue-play').forEach((b) => b.addEventListener('click', () => play(b.dataset.cue as Cue)));
  view.querySelector('#set-tour')!.addEventListener('click', () => takeTour('app'));
  view.querySelector('#nar')!.addEventListener('change', (e) => { prefs.narrate = sel(e); savePrefs(); if (prefs.narrate) narrate(tx('narrateOn')); });
  view.querySelector('#nar-rate')!.addEventListener('change', () => { prefs.narrateRate = num('#nar-rate'); view.querySelector('#nar-n')!.textContent = `${(prefs.narrateRate / 10).toFixed(1)}×`; savePrefs(); });
  view.querySelector('#nar-try')!.addEventListener('click', () => narrate(tx('narrateSample'), true));
  view.querySelector('#quiet')!.addEventListener('change', (e) => { prefs.quietHours = sel(e); savePrefs(); applyTheme(); });
  for (const [id, k] of [['#qfrom', 'quietFrom'], ['#qto', 'quietTo']] as const) view.querySelector(id)!.addEventListener('change', () => { const v = (view.querySelector(id) as HTMLInputElement).value; if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { prefs[k] = v; savePrefs(); applyTheme(); } });
  view.querySelectorAll<HTMLElement>('[data-lock]').forEach((b) => b.addEventListener('click', async () => {
    const id = b.dataset.lock!;
    const isLocked = prefs.lockedSettings.includes(id);
    if (isLocked && !await askUnlock(b.dataset.name ?? tx('lockedSettings'))) return;
    prefs.lockedSettings = isLocked ? prefs.lockedSettings.filter((x) => x !== id) : [...prefs.lockedSettings, id];
    savePrefs(); render(); notify(tx(isLocked ? 'settingUnlockedMsg' : 'settingLockedMsg'));
  }));
  view.querySelector('#dsched')!.addEventListener('change', (e) => { prefs.darkSchedule = sel(e); savePrefs(); applyTheme(); });
  for (const [id, k] of [['#dfrom', 'darkFrom'], ['#dto', 'darkTo']] as const) view.querySelector(id)!.addEventListener('change', () => { const v = (view.querySelector(id) as HTMLInputElement).value; if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { prefs[k] = v; savePrefs(); applyTheme(); } });
  view.querySelector('#reset-layouts')!.addEventListener('click', () => { resetLayout(); notify(tx('resetLayoutsDone')); });
  view.querySelector('#llock')!.addEventListener('change', (e) => { prefs.layoutLocked = sel(e); savePrefs(); notify(tx(prefs.layoutLocked ? 'layoutLockedOn' : 'layoutLockedOff')); });
  view.querySelector('#tlock')!.addEventListener('change', (e) => { prefs.tabsLocked = sel(e); savePrefs(); render(); });
  view.querySelector('#slock')!.addEventListener('change', (e) => { prefs.settingsLocked = sel(e); savePrefs(); render(); });
  view.querySelectorAll<HTMLSelectElement>('[data-tone]').forEach((sel2) => sel2.addEventListener('change', () => { prefs.tones = { ...prefs.tones, [sel2.dataset.tone!]: sel2.value }; if (!sel2.value) delete prefs.tones[sel2.dataset.tone!]; savePrefs(); applyTheme(); }));
  const lf = view.querySelector<HTMLInputElement>('#logo-file');
  view.querySelector('#logo-up')?.addEventListener('click', () => lf?.click());
  lf?.addEventListener('change', () => {
    const f = lf.files?.[0]; lf.value = ''; if (!f) return;
    if (f.size > 256 * 1024 || !/^image\/(png|jpeg|webp|gif)$/.test(f.type)) { notify(tx('logoBad'), true); return; }
    const r = new FileReader();
    r.onload = () => { try { localStorage.setItem(LOGO_KEY, String(r.result)); notify(tx('logoDone')); render(); } catch { notify(tx('logoBad'), true); } };
    r.readAsDataURL(f);
  });
  view.querySelector('#logo-reset')?.addEventListener('click', async () => { if (!await askConfirm(tx('logoResetAsk'), tx('logoReset'), true)) return; try { localStorage.removeItem(LOGO_KEY); } catch { /* ignore */ } render(); });
  view.querySelector('#focus')!.addEventListener('change', (e) => { prefs.focusMode = sel(e); if (prefs.focusMode) prefs.reduceMotion = true; savePrefs(); applyTheme(); render(); });
  const nameField = view.querySelector<HTMLInputElement>('#app-name');
  nameField?.addEventListener('change', () => { prefs.appName = nameField.value.trim().slice(0, 40); savePrefs(); render(); });
  view.querySelector('#app-name-reset')?.addEventListener('click', () => { prefs.appName = ''; savePrefs(); render(); });
  view.querySelector('#emoji')?.addEventListener('change', (e) => { prefs.emojiDialogs = (e.target as HTMLElement & { selected: boolean }).selected; savePrefs(); });
  view.querySelector('#school')!.addEventListener('change', async (e) => {
    const on = sel(e);
    if (on && !await askConfirm(tx('schoolAsk'), tx('schoolOn'))) { render(); return; }
    // School mode: extensions off and none added, editing history kept, and Settings locked so a class cannot change them.
    prefs.schoolMode = on; applyWording();
    if (on) { prefs.settingsLocked = true; prefs.takeovers = false; try { await api('/api/extensions/master', { method: 'POST', body: { on: false } }); } catch { /* not allowed or offline */ } }
    savePrefs(); render(); notify(tx(on ? 'schoolDone' : 'schoolOff'));
  });
  view.querySelector('#tko')!.addEventListener('change', (e) => { prefs.takeovers = sel(e); savePrefs(); });
  view.querySelector('#elock')!.addEventListener('change', (e) => { prefs.editLock = sel(e); savePrefs(); applyTheme(); notify(tx(prefs.editLock ? 'editLockOn' : 'editLockOff')); });
  const showSeed = () => { const s = view.querySelector<HTMLElement>('.seed-swatch')!; s.classList.toggle('rainbow', prefs.seed === RAINBOW); s.style.background = prefs.seed === RAINBOW ? '' : prefs.seed; view.querySelector('.seed-now code')!.textContent = prefs.seed === RAINBOW ? tx('rainbow') : prefs.seed; refreshFrom(); };
  colorPicker(view.querySelector<HTMLElement>('#seed-picker')!, {
    value: prefs.seed, label: tx('seed'), allowRainbow: true, rainbowSpeed: prefs.rainbowSpeed,
    text: pickerText,
    surface: getComputedStyle(document.documentElement).getPropertyValue('--md-sys-color-surface').trim() || '#10140f',
    onChange: (v) => { prefs.seed = v.length === 9 ? v.slice(0, 7) : v; savePrefs(); applySeed(); showSeed(); },
    onSpeed: (lv) => { prefs.rainbowSpeed = lv; savePrefs(); applyRainbowSpeed(lv); },
  });
  view.querySelector('#seed-reset')!.addEventListener('click', () => { prefs.seed = DEFAULT_SEED; savePrefs(); render(); });
  wireDataFolder(view);
  view.querySelector('#exp')!.addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'map-editor', kind: 'settings', version: 1, exportedAt: new Date().toISOString(), settings: pick(prefs) }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'map-editor-settings.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  const file = view.querySelector<HTMLInputElement>('#imp-file')!;
  view.querySelector('#imp')!.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0]; if (!f) return;
    let n = 0; try { n = importSettings(JSON.parse(await f.text())); } catch { n = 0; }
    if (!n) { notify(tx('importBad'), true); return; }
    savePrefs(); applyTheme(); render(); notify(tx('imported', { n })); play('success');
  });
  const sh = view.querySelector<HTMLElement>('#sh')!;
  const hist = loadSettingsHistory();
  const fmt = (k: Tracked, v: unknown) => k === 'seed' && v === RAINBOW ? tx('rainbow') : typeof v === 'boolean' ? (v ? 'on' : 'off') : v && typeof v === 'object' ? (Object.entries(v).map(([a, b]) => `${a} ${b}`).join(', ') || '—') : String(v);
  const name: Record<Tracked, string> = { appName: tx('appNameSet'), tones: tx('elemAppearance'), focusMode: tx('focusMode'), schoolMode: tx('schoolMode'), layoutLocked: tx('layoutLocked'), tabsLocked: tx('tabsLocked'), settingsLocked: tx('settingsLocked'), lockedSettings: tx('lockedSettings'), quietHours: tx('quietHours'), quietFrom: tx('quietFrom'), quietTo: tx('quietTo'), takeovers: tx('takeovers'), narrate: tx('narrate'), narrateRate: tx('narrateRate'), darkSchedule: tx('darkSchedule'), darkFrom: tx('darkFrom'), darkTo: tx('darkTo'), editLock: tx('editLock'), dimSum: tx('dimSum'), sounds: tx('soundEffects'), soundVolume: tx('soundVolume'), lang: tx('secLanguage'), funnyEn: tx('funnyEn'), funnyYue: tx('funnyYue'), dark: tx('dark'), reduceMotion: tx('reduceMotion'), largeText: tx('largeText'), seed: tx('seed'), rainbowSpeed: tx('rainbow') };
  sh.innerHTML = hist.length ? hist.slice(0, 50).map((h, i) => `<li data-find="${esc(h.keys.map((k) => name[k]).join(' '))}"><span><b>${h.keys.map((k) => `${esc(name[k])}: ${esc(fmt(k, h.before[k]))} → ${esc(fmt(k, h.after[k]))}`).join(' · ')}</b><small>${esc(new Date(h.at).toLocaleString())}</small></span><md-text-button data-restore="${i}">${esc(tx('restore'))}</md-text-button></li>`).join('') : `<li class="muted">${esc(tx('noSettingsHistory'))}</li>`;
  sh.querySelectorAll<HTMLElement>('[data-restore]').forEach((b) => b.addEventListener('click', () => {
    const h = hist[Number(b.dataset.restore)]; if (!h) return;
    Object.assign(prefs, h.before); savePrefs(); applyTheme(); render(); notify(tx('settingsRestored')); play('undo');
  }));
}

/** The release code name card for About: the dish in the chosen language, with its Cantonese name and romanisation. */
function codeNameHtml(): string {
  const c = health?.codeName; if (!c) return '';
  const main = prefs.lang === 'yue' ? c.yue : prefs.lang === 'both' ? `${c.en} · ${c.yue}` : c.en;
  const sub = prefs.lang === 'en' ? [c.yue, c.jyutping].filter(Boolean).join(' · ') : c.jyutping;
  return `<p class="code-name"><small>${esc(tx('codeNameLabel'))}</small><b>${esc(main)}</b>${sub ? `<span lang="yue">${esc(sub)}</span>` : ''}</p>`;
}

async function aboutView(view: HTMLElement): Promise<void> {
  view.innerHTML = `<div class="about">
    <section class="about-card"><div class="about-mark" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
      <h1>${esc(appName())}</h1>
      <div class="about-stats"><div><small>${esc(tx('versionLabel'))}</small><b>${esc(health?.version ?? 'unavailable')}</b></div><div><small>${esc(tx('buildLabel'))}</small><code>${esc((health?.commit ?? 'unavailable').slice(0, 7))}</code></div></div>
      ${codeNameHtml()}
      <p>${esc(provenance())}</p>
      <p class="fine">${esc(tx('aboutLegal'))}</p>
      <div class="row-actions"><md-filled-button id="copy-ver">${esc(tx('copyDetails'))}</md-filled-button></div>
      <nav class="about-links" aria-label="${esc(tx('aboutLinks'))}">${([['aboutDocs', 'https://ding-ding-projects.github.io/map-editor/', 'compass'], ['aboutSource', 'https://github.com/Ding-Ding-Projects/map-editor', 'code'], ['aboutReleases', 'https://github.com/Ding-Ding-Projects/map-editor/releases', 'download'], ['aboutReport', 'https://github.com/Ding-Ding-Projects/map-editor/issues/new', 'pencil']] as Array<[Key, string, string]>).map(([k, href, ic]) => k === 'aboutReport' ? `<button type="button" class="about-link" id="about-report"><span class="about-link-ico" aria-hidden="true">${iconSvg(ic, 20)}</span><span>${esc(tx(k))}</span></button>` : `<a class="about-link" href="${href}" target="_blank" rel="noopener noreferrer"><span class="about-link-ico" aria-hidden="true">${iconSvg(ic, 20)}</span><span>${esc(tx(k))}</span></a>`).join('')}</nav>
      <div class="about-update"><b>${esc(tx('updTitle'))}</b><p id="upd-text" aria-live="polite">${esc(updateText(upd))}</p>${desktopBridge?.updates ? `<md-outlined-button id="upd-check">${esc(tx('updCheck'))}</md-outlined-button>` : ''}</div></section>
    <section class="changelog"><div class="cl-head"><h2>${esc(tx('changelog'))}</h2>${health?.codeName ? `<p class="muted cl-code-name">${esc(tx('codeNameLabel'))}: <b>${esc(prefs.lang === 'yue' ? health.codeName.yue : prefs.lang === 'both' ? `${health.codeName.en} · ${health.codeName.yue}` : health.codeName.en)}</b></p>` : ''}
      <div id="cl-q-host"></div></div>
      <ol id="cl" aria-live="polite"><li class="muted">${esc(tx('loading'))}</li></ol></section></div>`;
  view.querySelector('#upd-check')?.addEventListener('click', () => checkForUpdates());
  view.querySelector('#about-report')?.addEventListener('click', () => supportDesk());
  view.querySelector('#copy-ver')!.addEventListener('click', () => navigator.clipboard?.writeText(`Map Editor ${health?.version} ${health?.commit} ${health?.builtAt ?? ''}${health?.codeName ? ` (${health.codeName.en})` : ''}`).then(() => notify(tx('copied')), () => notify(tx('copyFailed'), true)));
  const listEl = view.querySelector<HTMLElement>('#cl')!;
  type Entry = { sha: string; date: string; subject: string; body?: string };
  let entries: Entry[] | null = null;
  try { entries = (await api<{ entries: Entry[] | null }>('/api/changelog')).entries; } catch (e) { notify((e as Error).message, true); }
  const kind = (s: string) => /^(add|new|build|introduc)/i.test(s) ? 'added' : /^(fix|repair|correct)/i.test(s) ? 'fixed' : 'changed';
  const clq = searchBox('changelog-search', tx('searchChanges'), rx);
  view.querySelector('#cl-q-host')!.replaceWith(clq.el);
  // Export exactly what the search is showing.
  let clShown: Entry[] = [];
  clq.el.after(exportButton(tx('export'), exportNames(), (f) => downloadRows(
    clShown.map((e) => ({ date: new Date(e.date).toISOString(), kind: kind(e.subject), change: e.subject, commit: e.sha })), ['date', 'kind', 'change', 'commit'], f, tx('changelog'), 'map-editor-changelog')));
  let clRun = 0;
  const draw = async () => {
    if (!entries) { listEl.innerHTML = `<li class="muted">${esc(tx('changelogUnavailable'))}</li>`; return; }
    const my = ++clRun;
    const q = clq.query().trim();
    const all: Entry[] = entries;
    const hits = await clq.filter(all.map((e) => `${e.subject} ${e.sha} ${e.body ?? ''}`)) ?? all.map(() => false);
    if (my !== clRun) return; // a hidden panel (phone width) is still filled, ready when shown
    const shown = all.filter((_, i) => hits[i]); clShown = shown;
    listEl.innerHTML = shown.length ? shown.map((e, i) => `<li class="cl-entry${i === 0 && !q ? ' newest' : ''}" style="--i:${Math.min(i, 12)}"><span class="cl-kind ${kind(e.subject)}">${esc(tx(kind(e.subject) as Key))}</span>
      <span class="cl-text"><b>${esc(e.subject)}</b><small>${esc(new Date(e.date).toLocaleString('en-GB'))} · <a class="cl-link" href="https://github.com/Ding-Ding-Projects/map-editor/commit/${esc(e.sha)}" target="_blank" rel="noopener noreferrer"><code>${esc(e.sha.slice(0, 7))}</code></a></small>${e.body ? `<details class="cl-more"><summary>${esc(tx('clDetails'))}</summary><div class="md-body">${renderMarkdown(e.body, { base: 'https://github.com/Ding-Ding-Projects/map-editor/blob/main/' })}</div></details>` : ''}</span></li>`).join('') : `<li class="muted">${esc(tx('noMatches'))}</li>`;
  };
  const syncClFold = foldFilters(clq.el, [clq.el, ...(clq.el.nextElementSibling ? [clq.el.nextElementSibling] : [])], () => (clq.query().trim() ? 1 : 0), 'cl-fold');
  clq.onChange(() => { syncClFold(); void draw(); });
  draw();
  // Dock last: dockview detaches the content of a panel that is not showing (phone width), so
  // everything above is wired up while both sections are still on the page.
  {
    const wrap = view.querySelector<HTMLElement>('.about')!;
    const card = wrap.querySelector<HTMLElement>('.about-card')!, log = wrap.querySelector<HTMLElement>('.changelog')!;
    card.classList.add('panel-scroll'); log.classList.add('panel-scroll');
    const dock = Object.assign(document.createElement('div'), { id: 'dock', className: 'dock' });
    view.append(dock);
    mountWorkspace(dock, { about: card, changes: log }, { about: tx('about'), changes: tx('changelog') }, document.documentElement.dataset.theme === 'dark',
      { key: 'about', arrange: [['about'], ['changes', { ref: 'about', dir: 'right' }, 820]], active: 'about' }, prefs.layoutLocked);
    wrap.remove();
  }
}

function notesPanel(el: HTMLElement) {
  notesPanelImpl(el, { api, notify, dark: prefs.dark, label: tx('notes'), saved: tx('notesSaved'), exportLabel: tx('export'), exportName: `${world?.name ?? 'World'} notes` });
}

// ---------- keyboard ----------
const typing = (e: KeyboardEvent) => e.composedPath().some((n) => n instanceof HTMLElement && (n.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(n.tagName)));
// Crossing the phone width rebuilds the editor workspace as one tabbed group (or back to side by side).
matchMedia(PHONE).addEventListener('change', () => { if (user && prefs.tab === 'editor') render(); });

document.addEventListener('keydown', (e) => {
  if (hitKey(e, PALETTE_KEY)) { e.preventDefault(); showPalette(); return; }
  if (typing(e) || document.querySelector('.palette-scrim, .onboarding')) return;
  if (hitKey(e, UNDO_KEY) && world) { e.preventDefault(); undoLast(); return; }
  if (!e.ctrlKey && !e.metaKey && !e.altKey && prefs.tab === 'editor' && selectTool) {
    const op = Object.entries(TOOL_KEYS).find(([, k]) => k.toLowerCase() === e.key.toLowerCase())?.[0];
    if (op) { e.preventDefault(); selectTool(op); return; }
    const mode = MAP_MODES.find((m) => MAP_MODE_KEYS[m].toLowerCase() === e.key.toLowerCase());
    if (mode && setMapMode) { e.preventDefault(); setMapMode(mode); }
  }
});

// ---------- start ----------
(async () => {
  applyTheme();
  if (desktopBridge?.updates) {
    desktopBridge.updates.onState((u) => { if (u.state === 'ready' && (upd?.state !== 'ready' || upd.version !== u.version)) updLater = false; if (u.state === 'downloading' && upd?.state !== 'downloading') updSoonHidden = false; upd = u; updateBanner(); const t = document.getElementById('upd-text'); if (t) t.textContent = updateText(u); });
    desktopBridge.updates.state().then((u) => { upd = u; updateBanner(); }).catch(() => undefined);
  }
  enableClearControls((field) => tx('clearField', { field }));
  try { health = await api<Health>('/api/health'); } catch { /* shown as unavailable */ }
  try { const s = await api<{ local?: boolean; hasOwner: boolean; hasPasskeys?: boolean; user: { name: string } | null }>('/api/auth/state'); localOwner = Boolean(s.local); hasOwner = s.hasOwner; hasPasskeys = Boolean(s.hasPasskeys); user = s.user; } catch (e) { notify((e as Error).message, true); }
  render();
  setTimeout(() => { void dimSumSurprise(); }, 2500);
  if (user) loadExtensions().catch(() => undefined);
})();
