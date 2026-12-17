import './style.css';
import { TICKS_PER_SECOND } from './core/constants.ts';
import type { Inputs, MapDef, MoveInput, World } from './core/types.ts';
import { createWorld, placePlayer, predictJump, screenOf, standingSpot, stepWorld } from './core/world.ts';
import { createJumpTracker } from './debug/jumpTracker.ts';
import { createPanel, type PanelActions } from './debug/panel.ts';
import { createKeyboard, isTextField } from './input/keyboard.ts';
import { MAIN_GAME_MAP, TEST_MAP } from './maps/index.ts';
import { createRenderer } from './render/renderer.ts';

const MAPS: MapDef[] = [MAIN_GAME_MAP, TEST_MAP];

const STEP_MS = 1000 / TICKS_PER_SECOND;
const MAX_FRAME_MS = 250;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <main class="layout">
    <section class="stage"><canvas id="game"></canvas></section>
    <aside class="panel" id="panel"></aside>
  </main>
`;

const canvas = app.querySelector<HTMLCanvasElement>('#game')!;
const stage = app.querySelector<HTMLElement>('.stage')!;
const keyboard = createKeyboard(window);
const renderer = createRenderer(canvas, stage);
const tracker = createJumpTracker();

let seed = 1;
let map = MAPS[0];
let world: World = createWorld(map, seed);
let paused = false;
let pendingSteps = 0;
let recording: Inputs[] | null = null;
let recorded: Inputs[] = [];
let replay: { inputs: Inputs[]; index: number } | null = null;

function resetWorld(nextSeed: number): void {
  seed = nextSeed;
  world = createWorld(map, seed);
  tracker.reset();
  panel.clearLog();
}

const actions: PanelActions = {
  reset(nextSeed) {
    replay = null;
    recording = null;
    resetWorld(nextSeed);
  },
  selectMap(index) {
    map = MAPS[index];
    actions.reset(panel.seed());
  },
  goToScreen(screen) {
    const spot = standingSpot(world, screen);
    if (spot) teleport(spot.x, spot.y);
  },
  togglePause() {
    paused = !paused;
  },
  step() {
    paused = true;
    pendingSteps++;
  },
  toggleRecording() {
    if (recording) {
      recorded = recording;
      recording = null;
      return;
    }
    replay = null;
    resetWorld(panel.seed());
    recording = [];
  },
  replay() {
    if (recording || recorded.length === 0) return;
    resetWorld(seed);
    replay = { inputs: recorded, index: 0 };
  },
};

const panel = createPanel(
  app.querySelector<HTMLElement>('#panel')!,
  actions,
  MAPS.map((m) => m.name),
);

function teleport(x: number, foot: number): boolean {
  if (!placePlayer(world, x, foot)) return false;
  replay = null;
  recording = null;
  tracker.reset();
  return true;
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const at = renderer.toWorld(e.clientX, e.clientY);
  for (let lift = 0; lift <= world.player.h; lift += 2) {
    if (teleport(at.x, at.y - lift)) return;
  }
});

function nextInputs(): Inputs {
  if (replay) {
    const inputs = replay.inputs[replay.index++];
    if (replay.index >= replay.inputs.length) replay = null;
    return inputs;
  }
  return keyboard.read();
}

function currentMove(): MoveInput {
  if (replay) return replay.inputs[replay.index]?.move ?? 0;
  return keyboard.peek().move;
}

function tick(): void {
  const inputs = nextInputs();
  recording?.push(inputs);
  stepWorld(world, inputs);
  tracker.update(world);
  panel.log(world.events);
}

function status(): string {
  if (recording) return `● nagrywanie ${recording.length}`;
  if (replay) return `▶ odtwarzanie ${replay.index}/${replay.inputs.length}`;
  if (paused) return 'pauza – N: następna klatka';
  return '';
}

window.addEventListener('keydown', (e) => {
  if (isTextField(e.target)) return;
  if (e.code === 'KeyN') actions.step();
  if (e.code === 'PageUp' || e.code === 'PageDown') {
    e.preventDefault();
    actions.goToScreen(screenOf(world) + (e.code === 'PageUp' ? 1 : -1));
  }
  if (e.repeat) return;
  if (e.code === 'KeyP') actions.togglePause();
  if (e.code === 'KeyR') actions.reset(panel.seed());
});

window.addEventListener('resize', () => renderer.resize());

let last = performance.now();
let accumulator = 0;

function frame(now: number): void {
  const elapsed = Math.min(now - last, MAX_FRAME_MS);
  last = now;
  if (paused) {
    accumulator = 0;
  } else {
    accumulator += elapsed;
    while (accumulator >= STEP_MS) {
      accumulator -= STEP_MS;
      tick();
    }
  }
  while (pendingSteps > 0) {
    pendingSteps--;
    tick();
  }

  renderer.draw(world, {
    showHitbox: panel.options.showHitbox,
    prediction: panel.options.showTrajectory ? predictJump(world, currentMove()) : [],
    lastPath: panel.options.showLastPath ? tracker.path : [],
    status: status(),
  });
  panel.update(world, {
    paused,
    recording: recording !== null,
    recordedFrames: recording?.length ?? recorded.length,
    replaying: replay !== null,
    jump: tracker.last,
  });
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
