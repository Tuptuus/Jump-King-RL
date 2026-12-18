import { PLAYER_W, SCREEN_H } from '../core/constants.ts';
import { createRng, nextFloat, nextInt } from '../core/rng.ts';
import type { Inputs, MapDef, PlayerState, World } from '../core/types.ts';
import { createWorld, heightOf, placePlayer, reachesEnding, stepWorld } from '../core/world.ts';
import { WAIT, actionInputs, actionMask, decodeAction } from './actions.ts';
import { type EnvConfig, resolveConfig } from './config.ts';
import { ledgesOf } from './platforms.ts';
import { observe } from './observation.ts';

const IDLE: Inputs = { move: 0, jump: 0 };
const GET_UP: Inputs = { move: 1, jump: 0 };
const START_SEED_SALT = 0x9e3779b9;
const START_ATTEMPTS = 200;

export interface EpisodeStats {
  decisions: number;
  frames: number;
  falls: number;
  lostHeight: number;
  screensLost: number;
  height: number;
  bestHeight: number;
  screen: number;
  maxScreen: number;
  invalidActions: number;
  reachedGoal: boolean;
}

export interface StepInfo extends EpisodeStats {
  stepFrames: number;
  invalidAction: boolean;
  stuck: boolean;
}

export interface ResetResult {
  observation: number[];
  mask: boolean[];
  info: EpisodeStats;
}

export interface StepResult {
  observation: number[];
  reward: number;
  terminated: boolean;
  truncated: boolean;
  mask: boolean[];
  info: StepInfo;
}

export interface Replay {
  format: 'jumpking-replay';
  version: 1;
  map: string;
  seed: number;
  config: EnvConfig;
  actions: number[];
}

export interface Env {
  map: MapDef;
  config: EnvConfig;
  world: World;
  seed: number;
  actions: number[];
  stats: EpisodeStats;
  noProgress: number;
  done: boolean;
  onFrame: ((world: World) => void) | null;
}

export function createEnv(map: MapDef, config: Partial<EnvConfig> = {}): Env {
  const resolved = resolveConfig(config);
  return {
    map,
    config: resolved,
    world: createWorld(map, 0),
    seed: 0,
    actions: [],
    stats: emptyStats(),
    noProgress: 0,
    done: true,
    onFrame: null,
  };
}

export function isDecisionPoint(player: PlayerState): boolean {
  return player.grounded && !player.splat && !player.charging && player.vy >= 0 && (player.onIce || player.vx === 0);
}

export function resetEnv(env: Env, seed: number): ResetResult {
  env.seed = seed >>> 0;
  env.world = createWorld(env.map, env.seed);
  env.actions = [];
  env.stats = emptyStats();
  env.noProgress = 0;
  if (env.config.start === 'randomScreen') placeRandomly(env);
  advance(env, IDLE);
  const { stuck } = settle(env);
  if (stuck) throw new Error(`Postać nie stanęła na podłożu po resecie (ziarno ${seed})`);
  env.stats.frames = 0;
  const height = heightOf(env.world);
  Object.assign(env.stats, { height, bestHeight: height, screen: env.world.player.screen + 1, maxScreen: env.world.player.screen + 1 });
  env.done = false;
  return { observation: observe(env.world, env.config), mask: actionMask(env.world.player, env.config), info: { ...env.stats } };
}

export function stepEnv(env: Env, action: number): StepResult {
  if (env.done) throw new Error('Epizod zakończony – wywołaj resetEnv');
  const config = env.config;
  const world = env.world;
  decodeAction(action, config);
  const invalidAction = !actionMask(world.player, config)[action];
  env.actions.push(action);
  const executed = invalidAction ? WAIT : action;
  const before = heightOf(world);
  const framesBefore = env.stats.frames;

  for (const input of actionInputs(decodeAction(executed, config), config)) {
    if (world.reachedGoal) break;
    advance(env, input);
  }
  const { stuck } = settle(env);
  if (!world.reachedGoal && reachesEnding(world)) world.reachedGoal = true;

  const after = heightOf(world);
  const stats = env.stats;
  stats.decisions++;
  if (invalidAction) stats.invalidActions++;
  const loss = Math.max(0, before - after);
  stats.lostHeight += loss;
  if (loss > config.fallThreshold) stats.falls++;
  const previousBest = stats.bestHeight;
  if (after > stats.bestHeight) {
    stats.bestHeight = after;
    env.noProgress = 0;
  } else {
    env.noProgress++;
  }
  stats.height = after;
  stats.screen = world.player.screen + 1;
  stats.maxScreen = Math.max(stats.maxScreen, stats.screen);
  stats.reachedGoal = world.reachedGoal;

  const terminated = world.reachedGoal;
  const truncated = !terminated && (stuck || stats.decisions >= config.maxDecisions || env.noProgress >= config.noProgressLimit);
  env.done = terminated || truncated;

  return {
    observation: observe(world, config),
    reward: rewardFor(config, before, after, previousBest, stats.bestHeight, terminated),
    terminated,
    truncated,
    mask: actionMask(world.player, config),
    info: { ...stats, stepFrames: stats.frames - framesBefore, invalidAction, stuck },
  };
}

export function episodeReplay(env: Env): Replay {
  return {
    format: 'jumpking-replay',
    version: 1,
    map: env.map.name,
    seed: env.seed,
    config: { ...env.config },
    actions: [...env.actions],
  };
}

function rewardFor(
  config: EnvConfig,
  before: number,
  after: number,
  previousBest: number,
  best: number,
  goal: boolean,
): number {
  const phi = (h: number) => h / SCREEN_H;
  let shaping: number;
  switch (config.reward) {
    case 'progress':
      shaping = phi(after) - phi(before);
      break;
    case 'potential':
      shaping = config.gamma * phi(after) - phi(before);
      break;
    case 'newMax':
      shaping = phi(best) - phi(previousBest);
      break;
  }
  return shaping + (goal ? config.goalReward : 0) - config.stepCost;
}

function advance(env: Env, input: Inputs): void {
  stepWorld(env.world, input);
  env.onFrame?.(env.world);
  env.stats.frames++;
  for (const event of env.world.events) {
    if (event.type === 'fall') env.stats.screensLost += event.value ?? 1;
  }
}

function settle(env: Env): { stuck: boolean } {
  const world = env.world;
  let frames = 0;
  while (!world.reachedGoal && !isDecisionPoint(world.player)) {
    if (frames >= env.config.maxMacroFrames) return { stuck: true };
    const p = world.player;
    advance(env, p.splat && p.splatDone ? GET_UP : IDLE);
    frames++;
  }
  return { stuck: false };
}

function placeRandomly(env: Env): void {
  const rng = createRng(env.seed ^ START_SEED_SALT);
  const world = env.world;
  const ledges = ledgesOf(env.map).filter((l) => l.x1 - l.x0 >= PLAYER_W);
  for (let attempt = 0; attempt < START_ATTEMPTS; attempt++) {
    const screen = nextInt(rng, env.map.screens);
    const candidates = ledges.filter((l) => l.screen === screen);
    if (candidates.length === 0) continue;
    const ledge = candidates[nextInt(rng, candidates.length)];
    const cx = ledge.x0 + PLAYER_W / 2 + nextFloat(rng) * (ledge.x1 - ledge.x0 - PLAYER_W);
    if (!placePlayer(world, cx, ledge.y) || !world.player.grounded || reachesEnding(world)) continue;
    world.player.jumpHeld = false;
    return;
  }
  throw new Error(`Nie udało się wylosować pozycji startowej (ziarno ${env.seed})`);
}

function emptyStats(): EpisodeStats {
  return {
    decisions: 0,
    frames: 0,
    falls: 0,
    lostHeight: 0,
    screensLost: 0,
    height: 0,
    bestHeight: 0,
    screen: 1,
    maxScreen: 1,
    invalidActions: 0,
    reachedGoal: false,
  };
}
