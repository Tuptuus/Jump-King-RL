import type { PlayerMode, SurfaceType, World, WorldEvent, WorldEventType } from '../core/types.ts';
import { windPhase } from '../core/wind.ts';
import { chargeRatio, heightOf, screenOf } from '../core/world.ts';
import type { JumpStats } from './jumpTracker.ts';

export interface PanelActions {
  reset(seed: number): void;
  selectMap(index: number): void;
  goToScreen(screen: number): void;
  togglePause(): void;
  step(): void;
  toggleRecording(): void;
  replay(): void;
}

export interface PanelOptions {
  showTrajectory: boolean;
  showLastPath: boolean;
  showHitbox: boolean;
}

export interface PanelState {
  paused: boolean;
  recording: boolean;
  recordedFrames: number;
  replaying: boolean;
  jump: JumpStats | null;
}

export interface Panel {
  readonly options: PanelOptions;
  seed(): number;
  update(world: World, state: PanelState): void;
  log(events: WorldEvent[]): void;
  clearLog(): void;
}

const MODE_LABELS: Record<PlayerMode, string> = {
  idle: 'stoi',
  walk: 'chodzi',
  slide: 'ślizga się',
  charge: 'ładuje',
  air: 'w locie',
  slope: 'zsuwa się',
  splat: 'splat',
};

const SURFACE_LABELS: Record<SurfaceType, string> = {
  normal: 'zwykłe',
  ice: 'lód',
  snow: 'śnieg',
};

const EVENT_LABELS: Record<WorldEventType, string> = {
  jump: 'skok',
  land: 'lądowanie',
  bounce: 'odbicie od ściany',
  headHit: 'uderzenie głową',
  slope: 'zjazd po skosie',
  splat: 'splat',
  getUp: 'wstaje',
  fall: 'spadek na niższy ekran',
  snowFail: 'za słaby skok na śniegu',
  goal: 'meta',
};

const MAX_LOG = 14;

interface LogEntry {
  type: WorldEventType;
  tick: number;
  value?: number;
  count: number;
}

export function createPanel(root: HTMLElement, actions: PanelActions, maps: string[]): Panel {
  const options: PanelOptions = { showTrajectory: true, showLastPath: true, showHitbox: false };
  const entries: LogEntry[] = [];

  root.innerHTML = `
    <h1>Jump King – prototyp</h1>
    <p class="hint"><a href="/viewer.html">Podgląd powtórek agentów →</a></p>
    <section>
      <h2>Sterowanie</h2>
      <div class="buttons">
        <button data-action="reset">Reset (R)</button>
        <button data-action="pause">Pauza (P)</button>
        <button data-action="step">Klatka (N)</button>
      </div>
      <div class="buttons">
        <button data-action="record">Nagrywaj</button>
        <button data-action="replay">Odtwórz</button>
      </div>
      <label class="row">Mapa <select id="map">${maps.map((name, i) => `<option value="${i}">${name}</option>`).join('')}</select></label>
      <div class="row">Ekran <input type="number" id="screen" value="1" min="1" step="1">
        <button class="inline" data-action="goto">Przenieś</button></div>
      <label class="row">Ziarno <input type="number" id="seed" value="1" step="1"></label>
      <label class="check"><input type="checkbox" data-option="showTrajectory"> podgląd trajektorii przy ładowaniu</label>
      <label class="check"><input type="checkbox" data-option="showLastPath"> ślad ostatniego skoku</label>
      <label class="check"><input type="checkbox" data-option="showHitbox"> hitbox</label>
      <p class="hint">← → / A D – chód · Spacja / ↑ / W – trzymaj, by ładować, puść, by skoczyć</p>
      <p class="hint">PgUp / PgDn – ekran wyżej / niżej · klik na planszy – przenieś postać w to miejsce</p>
    </section>
    <section>
      <h2>Stan</h2>
      <pre id="state"></pre>
    </section>
    <section>
      <h2>Ostatni skok</h2>
      <pre id="jump">brak</pre>
    </section>
    <section>
      <h2>Zdarzenia</h2>
      <pre id="events"></pre>
    </section>
  `;

  const seedInput = root.querySelector<HTMLInputElement>('#seed')!;
  const screenInput = root.querySelector<HTMLInputElement>('#screen')!;
  const goToScreen = () => {
    const screen = Number.parseInt(screenInput.value, 10);
    if (Number.isFinite(screen)) actions.goToScreen(screen);
    screenInput.blur();
  };
  screenInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') goToScreen();
  });
  const mapSelect = root.querySelector<HTMLSelectElement>('#map')!;
  mapSelect.addEventListener('change', () => {
    actions.selectMap(Number(mapSelect.value));
    mapSelect.blur();
  });
  const stateEl = root.querySelector<HTMLPreElement>('#state')!;
  const jumpEl = root.querySelector<HTMLPreElement>('#jump')!;
  const eventsEl = root.querySelector<HTMLPreElement>('#events')!;
  const pauseBtn = root.querySelector<HTMLButtonElement>('[data-action="pause"]')!;
  const recordBtn = root.querySelector<HTMLButtonElement>('[data-action="record"]')!;
  const replayBtn = root.querySelector<HTMLButtonElement>('[data-action="replay"]')!;

  root.querySelectorAll<HTMLInputElement>('[data-option]').forEach((box) => {
    const key = box.dataset.option as keyof PanelOptions;
    box.checked = options[key];
    box.addEventListener('change', () => {
      options[key] = box.checked;
      box.blur();
    });
  });

  root.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest('button');
    if (!btn) return;
    btn.blur();
    switch (btn.dataset.action) {
      case 'reset':
        actions.reset(readSeed());
        break;
      case 'pause':
        actions.togglePause();
        break;
      case 'step':
        actions.step();
        break;
      case 'record':
        actions.toggleRecording();
        break;
      case 'replay':
        actions.replay();
        break;
      case 'goto':
        goToScreen();
        break;
    }
  });

  function readSeed(): number {
    const value = Number.parseInt(seedInput.value, 10);
    return Number.isFinite(value) ? value : 1;
  }

  function update(world: World, state: PanelState): void {
    const p = world.player;
    const screens = world.map.screens;
    screenInput.max = String(screens);
    const charge = p.charging ? `${(chargeRatio(world) * 100).toFixed(0)}% (${(p.charge * 1000).toFixed(0)} ms)` : '—';
    const splat = p.splat ? (p.splatDone ? 'leży – wstań klawiszem' : `${(p.splatTime * 1000).toFixed(0)} ms`) : '—';
    stateEl.textContent = [
      line('tick', String(world.tick)),
      line('ekran', `${screenOf(world)} / ${screens}`),
      line('tryb', MODE_LABELS[p.mode]),
      line('pozycja', `x ${p.x.toFixed(2)}  y ${p.y.toFixed(2)}`),
      line('prędkość', `vx ${signed(p.vx, 3)}  vy ${signed(p.vy, 3)}`),
      line('podłoże', p.surface ? SURFACE_LABELS[p.surface] : '—'),
      line('ładowanie', charge),
      line('splat', splat),
      line('wiatr', `${signed(world.wind, 3)}  faza ${windPhase(world.tick, world.windOffset).toFixed(2)}`),
      line('zatrzask', p.windLatch ? 'tak (wiatr działa)' : 'nie'),
      line('wysokość', `${heightOf(world)} px (maks. ${world.maxHeight.toFixed(0)})`),
      line('meta', world.reachedGoal ? 'tak' : 'nie'),
    ].join('\n');

    const j = state.jump;
    jumpEl.textContent = j
      ? [
          line('naładowanie', `${(j.chargeRatio * 100).toFixed(0)}%`),
          line('wzniesienie', `${j.rise.toFixed(1)} px`),
          line('szczyt po', `${j.peakFrame} klatkach`),
          line('dystans', `${j.distance.toFixed(1)} px`),
          line('czas lotu', `${j.airFrames} klatek`),
          line('odbicia', String(j.bounces)),
          line('zmiana wys.', `${signed(j.heightGain, 1)} px`),
        ].join('\n')
      : 'brak';

    pauseBtn.textContent = state.paused ? 'Wznów (P)' : 'Pauza (P)';
    recordBtn.textContent = state.recording ? `Stop (${state.recordedFrames})` : 'Nagrywaj';
    recordBtn.classList.toggle('active', state.recording);
    replayBtn.classList.toggle('active', state.replaying);
  }

  function log(events: WorldEvent[]): void {
    if (events.length === 0) return;
    for (const e of events) {
      const lastEntry = entries[0];
      if (lastEntry && lastEntry.type === e.type) {
        lastEntry.count++;
        lastEntry.tick = e.tick;
        lastEntry.value = e.value;
        continue;
      }
      entries.unshift({ ...e, count: 1 });
    }
    entries.length = Math.min(entries.length, MAX_LOG);
    eventsEl.textContent = entries.map(formatEntry).join('\n');
  }

  function clearLog(): void {
    entries.length = 0;
    eventsEl.textContent = '';
  }

  return { options, seed: readSeed, update, log, clearLog };
}

function formatEntry(e: LogEntry): string {
  let text = `#${e.tick}  ${EVENT_LABELS[e.type]}`;
  if (e.type === 'jump' && e.value !== undefined) text += ` ${(e.value * 100).toFixed(0)}%`;
  if (e.type === 'snowFail' && e.value !== undefined) text += ` (${(e.value * 100).toFixed(0)}%)`;
  if (e.type === 'land' && e.value !== undefined) text += ` vy=${e.value.toFixed(2)}`;
  if (e.count > 1) text += ` ×${e.count}`;
  return text;
}

function line(label: string, value: string): string {
  return `${label.padEnd(12)}${value}`;
}

function signed(value: number, digits: number): string {
  const text = value.toFixed(digits);
  return value >= 0 ? `+${text}` : text;
}

