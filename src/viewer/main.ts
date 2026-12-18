import '../style.css';
import { TICKS_PER_SECOND } from '../core/constants.ts';
import type { MapDef } from '../core/types.ts';
import { windVelocity } from '../core/wind.ts';
import { MAIN_GAME_MAP } from '../maps/index.ts';
import { type Ghost, createRenderer } from '../render/renderer.ts';
import { MODES, type Track, parseReplayFile, simulateReplay } from './replay.ts';

interface Source {
  id: number;
  name: string;
  agent: string;
  color: string;
  visible: boolean;
  auto: boolean;
  tracks: Track[];
}

interface ReplayEntry {
  path: string;
  modified: number;
  size: number;
}

type CameraMode = 'best' | 'highlight' | 'manual';

const MAPS: Record<string, MapDef> = { [MAIN_GAME_MAP.name]: MAIN_GAME_MAP };
const AGENT_COLORS: Record<string, string> = { random: '#d9503f', heuristic: '#4fa3e0', ppo: '#5cc46a' };
const AGENT_NAMES: Record<string, string> = { random: 'losowy', heuristic: 'heurystyczny', ppo: 'PPO' };
const COLORS = ['#e0a84f', '#b07ce0', '#e06fb0', '#d9d24f', '#4fd9c8'];
const SPEEDS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];
const STEP_MS = 1000 / TICKS_PER_SECOND;
const MAX_FRAME_MS = 250;
const AUTO_POLL_MS = 5000;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <main class="layout">
    <section class="stage"><canvas id="game"></canvas></section>
    <aside class="panel" id="panel">
      <h1>Podgląd powtórek</h1>
      <p class="hint"><a href="/">← gra</a></p>
      <section>
        <h2>Pliki z results/</h2>
        <div id="files" class="files"></div>
        <div class="buttons">
          <button data-action="refresh">Odśwież listę</button>
          <button data-action="open">Wczytaj z dysku…</button>
        </div>
        <label class="check"><input type="checkbox" id="auto"> wczytuj sam najnowszy plik (podczas treningu)</label>
        <input type="file" id="file" accept=".json,application/json" hidden>
        <p class="hint" id="message"></p>
      </section>
      <section>
        <h2>Wczytane</h2>
        <div id="sources" class="files"></div>
      </section>
      <section>
        <h2>Odtwarzanie</h2>
        <div class="buttons">
          <button data-action="play">Pauza (Spacja)</button>
          <button data-action="restart">Od początku (R)</button>
          <button data-action="step">Klatka (N)</button>
        </div>
        <input type="range" id="seek" min="0" max="0" value="0" class="seek">
        <label class="row">Prędkość <select id="speed">${SPEEDS.map((s) => `<option value="${s}" ${s === 1 ? 'selected' : ''}>×${s}</option>`).join('')}</select></label>
        <label class="row">Kamera <select id="camera">
          <option value="best">za najwyżej położoną postacią</option>
          <option value="highlight">za wyróżnioną postacią</option>
          <option value="manual">ręcznie (PgUp / PgDn)</option>
        </select></label>
        <label class="row">Wyróżniona <select id="highlight"><option value="">brak</option></select></label>
        <p class="hint">Spacja – pauza · R – od początku · N – klatka · + / − – prędkość · PgUp / PgDn – ekran</p>
      </section>
      <section>
        <h2>Statystyki</h2>
        <pre id="stats"></pre>
      </section>
    </aside>
  </main>
`;

const canvas = app.querySelector<HTMLCanvasElement>('#game')!;
const stage = app.querySelector<HTMLElement>('.stage')!;
const renderer = createRenderer(canvas, stage);
const filesEl = app.querySelector<HTMLDivElement>('#files')!;
const sourcesEl = app.querySelector<HTMLDivElement>('#sources')!;
const messageEl = app.querySelector<HTMLParagraphElement>('#message')!;
const fileInput = app.querySelector<HTMLInputElement>('#file')!;
const autoBox = app.querySelector<HTMLInputElement>('#auto')!;
const seek = app.querySelector<HTMLInputElement>('#seek')!;
const speedSelect = app.querySelector<HTMLSelectElement>('#speed')!;
const cameraSelect = app.querySelector<HTMLSelectElement>('#camera')!;
const highlightSelect = app.querySelector<HTMLSelectElement>('#highlight')!;
const statsEl = app.querySelector<HTMLPreElement>('#stats')!;
const playBtn = app.querySelector<HTMLButtonElement>('[data-action="play"]')!;

let sources: Source[] = [];
let nextId = 1;
let map: MapDef = MAIN_GAME_MAP;
let frame = 0;
let playing = true;
let speed = 1;
let cameraMode: CameraMode = 'best';
let manualScreen = 0;
let highlight: { source: number; episode: number } | null = null;
let entries: ReplayEntry[] = [];
let lastAuto = '';
let loading = false;

function setMessage(text: string): void {
  messageEl.textContent = text;
}

function maxLength(): number {
  let max = 0;
  for (const s of sources) if (s.visible) for (const t of s.tracks) max = Math.max(max, t.length);
  return max;
}

function agentLabel(path: string, agent: string | undefined, label: string | undefined): string {
  const folder = label ?? path.split('/').slice(-2, -1)[0] ?? path;
  const shown = agent ? (AGENT_NAMES[agent] ?? agent) : '';
  return shown ? `${shown} (${folder})` : folder;
}

function pickColor(agent: string | undefined): string {
  const fixed = agent ? AGENT_COLORS[agent] : undefined;
  const used = new Set(sources.map((s) => s.color));
  if (fixed && !used.has(fixed)) return fixed;
  return COLORS.find((c) => !used.has(c)) ?? COLORS[sources.length % COLORS.length];
}

async function loadReplays(name: string, data: unknown, auto = false, add = false): Promise<void> {
  if (loading) return;
  loading = true;
  try {
    const file = parseReplayFile(data);
    if (file.episodes.length === 0) throw new Error('Plik nie zawiera epizodów');
    const fileMap = MAPS[file.episodes[0].map];
    if (!fileMap) throw new Error(`Nieznana mapa: ${file.episodes[0].map}`);
    if (add && sources.length > 0 && fileMap !== map) throw new Error('Porównywane pliki muszą być z tej samej mapy');
    const tracks: Track[] = [];
    for (let i = 0; i < file.episodes.length; i++) {
      setMessage(`Przeliczanie ${name}: epizod ${i + 1}/${file.episodes.length}…`);
      tracks.push(simulateReplay(file.episodes[i], fileMap));
      if (i % 4 === 3) await new Promise(requestAnimationFrame);
    }
    if (!add) sources = [];
    else if (auto) sources = sources.filter((s) => !s.auto);
    map = fileMap;
    const color = pickColor(file.agent);
    sources.push({ id: nextId++, name, agent: agentLabel(name, file.agent, file.label), color, visible: true, auto, tracks });
    frame = 0;
    playing = true;
    setMessage(`${add ? 'Dodano do porównania' : 'Wczytano'} ${name}: ${tracks.length} epizodów.`);
    renderSources();
  } catch (error) {
    setMessage(`Błąd: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    loading = false;
  }
}

async function loadPath(path: string, auto = false, add = false): Promise<void> {
  try {
    const response = await fetch(`/${path}?t=${Date.now()}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    await loadReplays(path, await response.json(), auto, add);
  } catch (error) {
    setMessage(`Błąd wczytywania ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

async function refreshList(): Promise<void> {
  try {
    const response = await fetch('/api/replays');
    entries = (await response.json()) as ReplayEntry[];
  } catch {
    entries = [];
    setMessage('Nie udało się pobrać listy (czy działa npm run dev?)');
  }
  renderFiles();
}

function renderFiles(): void {
  if (entries.length === 0) {
    filesEl.innerHTML = '<p class="hint">Brak plików powtórek w results/. Uruchom np. python -m rl.evaluate --agent random</p>';
    return;
  }
  filesEl.innerHTML = entries
    .map((e) => {
      const date = new Date(e.modified).toLocaleString('pl-PL');
      return `<div class="file-row"><button class="inline" data-load="${e.path}">Pokaż</button><button class="inline" data-add="${e.path}" title="dołóż do wczytanych">+ Porównaj</button><span title="${date}">${e.path}</span></div>`;
    })
    .join('');
}

function renderSources(): void {
  if (sources.length === 0) {
    sourcesEl.innerHTML = '<p class="hint">Nic nie wczytano.</p>';
  } else {
    sourcesEl.innerHTML = sources
      .map(
        (s) => `<div class="file-row">
          <input type="checkbox" data-visible="${s.id}" ${s.visible ? 'checked' : ''}>
          <span class="swatch" style="background:${s.color}"></span>
          <span>${s.agent} · ${s.tracks.length} ep.${s.auto ? ' · auto' : ''}</span>
          <button class="inline" data-remove="${s.id}">✕</button>
        </div>`,
      )
      .join('');
  }
  const options = ['<option value="">brak</option>'];
  for (const s of sources) {
    s.tracks.forEach((t, i) => {
      const goal = t.reachedGoal ? ', META' : '';
      options.push(`<option value="${s.id}:${i}">${s.agent} #${i + 1} (ekran maks. ${t.maxScreen}${goal})</option>`);
    });
  }
  highlightSelect.innerHTML = options.join('');
  if (highlight && sources.some((s) => s.id === highlight!.source)) {
    highlightSelect.value = `${highlight.source}:${highlight.episode}`;
  } else {
    highlight = null;
  }
  seek.max = String(Math.max(0, maxLength() - 1));
}

function trackAt(track: Track, f: number): number {
  return Math.min(f, track.length - 1);
}

function highlightedTrack(): Track | null {
  if (!highlight) return null;
  const source = sources.find((s) => s.id === highlight!.source);
  return source?.tracks[highlight.episode] ?? null;
}

function chooseCamera(f: number): number {
  if (cameraMode === 'manual') return manualScreen;
  const marked = highlightedTrack();
  if (cameraMode === 'highlight' && marked) return marked.screen[trackAt(marked, f)];
  let best: Track | null = null;
  let bestHeight = -Infinity;
  for (const s of sources) {
    if (!s.visible) continue;
    for (const t of s.tracks) {
      const h = t.height[trackAt(t, f)];
      if (h > bestHeight) {
        bestHeight = h;
        best = t;
      }
    }
  }
  return best ? best.screen[trackAt(best, f)] : 0;
}

function buildGhosts(f: number): Ghost[] {
  const ghosts: Ghost[] = [];
  const marked = highlightedTrack();
  const count = sources.reduce((n, s) => n + (s.visible ? s.tracks.length : 0), 0);
  const alpha = count <= 5 ? 0.85 : count <= 20 ? 0.55 : 0.35;
  for (const s of sources) {
    if (!s.visible) continue;
    for (const t of s.tracks) {
      if (t === marked || t.length === 0) continue;
      const i = trackAt(t, f);
      ghosts.push({
        x: t.x[i],
        y: t.y[i],
        mode: MODES[t.mode[i]],
        facing: t.facing[i],
        charge: t.charge[i] / 255,
        color: s.color,
        alpha: f >= t.length ? alpha * 0.4 : alpha,
        outline: false,
      });
    }
  }
  if (marked && marked.length > 0) {
    const s = sources.find((src) => src.id === highlight!.source)!;
    const i = trackAt(marked, f);
    ghosts.push({
      x: marked.x[i],
      y: marked.y[i],
      mode: MODES[marked.mode[i]],
      facing: marked.facing[i],
      charge: marked.charge[i] / 255,
      color: s.color,
      alpha: 1,
      outline: true,
    });
  }
  return ghosts;
}

function windTrack(): Track | null {
  const marked = highlightedTrack();
  if (marked) return marked;
  for (const s of sources) if (s.visible && s.tracks.length > 0) return s.tracks[0];
  return null;
}

function updateStats(f: number, total: number): void {
  if (sources.length === 0) {
    statsEl.textContent = 'Wczytaj plik powtórek z listy powyżej.';
    return;
  }
  const seconds = (f / TICKS_PER_SECOND).toFixed(1);
  const lines = [`klatka ${f} / ${total}  (${seconds} s gry)`, ''];
  for (const s of sources) {
    if (!s.visible) continue;
    const now = new Map<number, number>();
    let finished = 0;
    let goals = 0;
    let top = 0;
    for (const t of s.tracks) {
      const i = trackAt(t, f);
      const screen = t.screen[i] + 1;
      now.set(screen, (now.get(screen) ?? 0) + 1);
      if (f >= t.length) finished++;
      if (t.reachedGoal && f >= t.length) goals++;
      top = Math.max(top, screen);
    }
    const spread = [...now.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([screen, n]) => `${screen}: ${n}`)
      .join('  ');
    const finalBest = Math.max(...s.tracks.map((t) => t.maxScreen));
    lines.push(
      `■ ${s.agent}`,
      `  epizody      ${s.tracks.length} (zakończone ${finished}, meta ${goals})`,
      `  teraz ekrany ${spread}`,
      `  teraz najwyżej ekran ${top} · w całym epizodzie maks. ${finalBest}`,
      '',
    );
  }
  const marked = highlightedTrack();
  if (marked) {
    const i = trackAt(marked, f);
    lines.push(
      'Wyróżniona postać',
      `  ziarno ${marked.seed}, decyzje ${marked.decisions}, klatki ${marked.length}`,
      `  ekran ${marked.screen[i] + 1}, wysokość ${marked.height[i]} px (najlepsza ${marked.bestHeight})`,
    );
  }
  statsEl.textContent = lines.join('\n');
}

function setSpeed(next: number): void {
  speed = next;
  speedSelect.value = String(next);
}

function changeSpeed(delta: number): void {
  const i = SPEEDS.indexOf(speed) + delta;
  if (i >= 0 && i < SPEEDS.length) setSpeed(SPEEDS[i]);
}

app.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  const btn = target.closest('button');
  if (!btn) return;
  btn.blur();
  if (btn.dataset.load) void loadPath(btn.dataset.load);
  if (btn.dataset.add) void loadPath(btn.dataset.add, false, true);
  if (btn.dataset.remove) {
    sources = sources.filter((s) => s.id !== Number(btn.dataset.remove));
    renderSources();
  }
  switch (btn.dataset.action) {
    case 'refresh':
      void refreshList();
      break;
    case 'open':
      fileInput.click();
      break;
    case 'play':
      playing = !playing;
      break;
    case 'restart':
      frame = 0;
      playing = true;
      break;
    case 'step':
      playing = false;
      frame = Math.min(Math.floor(frame) + 1, Math.max(0, maxLength() - 1));
      break;
  }
});

sourcesEl.addEventListener('change', (e) => {
  const box = e.target as HTMLInputElement;
  if (!box.dataset.visible) return;
  const source = sources.find((s) => s.id === Number(box.dataset.visible));
  if (source) source.visible = box.checked;
  seek.max = String(Math.max(0, maxLength() - 1));
});

fileInput.addEventListener('change', async () => {
  const file = fileInput.files?.[0];
  if (!file) return;
  try {
    await loadReplays(file.name, JSON.parse(await file.text()));
  } catch (error) {
    setMessage(`Błąd: ${error instanceof Error ? error.message : String(error)}`);
  }
  fileInput.value = '';
});

seek.addEventListener('input', () => {
  frame = Number(seek.value);
  playing = false;
});
speedSelect.addEventListener('change', () => {
  setSpeed(Number(speedSelect.value));
  speedSelect.blur();
});
cameraSelect.addEventListener('change', () => {
  cameraMode = cameraSelect.value as CameraMode;
  if (cameraMode === 'manual') manualScreen = chooseCamera(Math.floor(frame));
  cameraSelect.blur();
});
highlightSelect.addEventListener('change', () => {
  const [source, episode] = highlightSelect.value.split(':').map(Number);
  highlight = highlightSelect.value ? { source, episode } : null;
  if (highlight && cameraMode === 'best') {
    cameraMode = 'highlight';
    cameraSelect.value = 'highlight';
  }
  highlightSelect.blur();
});

window.addEventListener('keydown', (e) => {
  if ((e.target as HTMLElement).closest('input, select')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    playing = !playing;
  }
  if (e.code === 'KeyR') {
    frame = 0;
    playing = true;
  }
  if (e.code === 'KeyN') {
    playing = false;
    frame = Math.min(Math.floor(frame) + 1, Math.max(0, maxLength() - 1));
  }
  if (e.key === '+' || e.key === '=') changeSpeed(1);
  if (e.key === '-') changeSpeed(-1);
  if (e.code === 'PageUp' || e.code === 'PageDown') {
    e.preventDefault();
    if (cameraMode !== 'manual') manualScreen = chooseCamera(Math.floor(frame));
    cameraMode = 'manual';
    cameraSelect.value = 'manual';
    manualScreen = Math.max(0, Math.min(map.screens - 1, manualScreen + (e.code === 'PageUp' ? 1 : -1)));
  }
});

window.addEventListener('resize', () => renderer.resize());

async function pollNewest(): Promise<void> {
  if (!autoBox.checked) return;
  await refreshList();
  const newest = entries[0];
  if (!newest) return;
  const key = `${newest.path}@${newest.modified}`;
  if (key === lastAuto) return;
  lastAuto = key;
  await loadPath(newest.path, true, true);
}

autoBox.addEventListener('change', () => {
  lastAuto = '';
  autoBox.blur();
  void pollNewest();
});
setInterval(() => void pollNewest(), AUTO_POLL_MS);

let last = performance.now();

function loop(now: number): void {
  const elapsed = Math.min(now - last, MAX_FRAME_MS);
  last = now;
  const total = maxLength();
  if (playing && total > 0) {
    frame += (speed * elapsed) / STEP_MS;
    if (frame >= total - 1) {
      frame = total - 1;
      playing = false;
    }
  }
  const f = Math.max(0, Math.floor(frame));
  const cam = chooseCamera(f);
  const wt = windTrack();
  const wind = wt && map.wind[cam] ? windVelocity(trackAt(wt, f), wt.windOffset) : 0;
  renderer.drawScene({
    map,
    cam,
    tick: f,
    wind,
    ghosts: buildGhosts(f),
    hud: `ekran ${cam + 1}/${map.screens}   klatka ${f}/${total}   ×${speed}`,
    status: total === 0 ? 'wczytaj plik powtórek' : !playing ? (f >= total - 1 ? 'koniec' : 'pauza') : '',
  });
  if (document.activeElement !== seek) seek.value = String(f);
  playBtn.textContent = playing ? 'Pauza (Spacja)' : 'Wznów (Spacja)';
  updateStats(f, total);
  requestAnimationFrame(loop);
}

renderSources();
void refreshList();
requestAnimationFrame(loop);
