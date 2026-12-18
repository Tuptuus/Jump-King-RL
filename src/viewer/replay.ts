import { JUMP_TIME } from '../core/constants.ts';
import type { MapDef, PlayerMode } from '../core/types.ts';
import { heightOf } from '../core/world.ts';
import { type Replay, createEnv, resetEnv, stepEnv } from '../env/env.ts';

export interface ReplayFile {
  format: 'jumpking-replays';
  version: number;
  agent?: string;
  label?: string;
  episodes: Replay[];
}

export const MODES: PlayerMode[] = ['idle', 'walk', 'slide', 'charge', 'air', 'slope', 'splat'];

export interface Track {
  seed: number;
  windOffset: number;
  length: number;
  x: Int16Array;
  y: Int32Array;
  screen: Uint8Array;
  mode: Uint8Array;
  facing: Int8Array;
  charge: Uint8Array;
  height: Int32Array;
  maxScreen: number;
  bestHeight: number;
  reachedGoal: boolean;
  decisions: number;
}

export function parseReplayFile(data: unknown): ReplayFile {
  const file = data as Partial<ReplayFile>;
  if (file?.format !== 'jumpking-replays' || !Array.isArray(file.episodes)) {
    throw new Error('To nie jest plik powtórek (format jumpking-replays)');
  }
  return file as ReplayFile;
}

export function simulateReplay(replay: Replay, map: MapDef): Track {
  if (replay.map !== map.name) throw new Error(`Powtórka z mapy „${replay.map}”, a wczytana jest „${map.name}”`);
  const env = createEnv(map, replay.config);
  const x: number[] = [];
  const y: number[] = [];
  const screen: number[] = [];
  const mode: number[] = [];
  const facing: number[] = [];
  const charge: number[] = [];
  const height: number[] = [];
  env.onFrame = (world) => {
    const p = world.player;
    x.push(Math.trunc(p.x));
    y.push(Math.trunc(p.y));
    screen.push(p.screen);
    mode.push(MODES.indexOf(p.mode));
    facing.push(p.facing);
    charge.push(p.charging ? Math.round(Math.min(p.charge / JUMP_TIME, 1) * 255) : 0);
    height.push(heightOf(world));
  };
  resetEnv(env, replay.seed);
  for (const action of replay.actions) {
    if (env.done) break;
    stepEnv(env, action);
  }
  env.onFrame = null;
  return {
    seed: replay.seed,
    windOffset: env.world.windOffset,
    length: x.length,
    x: Int16Array.from(x),
    y: Int32Array.from(y),
    screen: Uint8Array.from(screen),
    mode: Uint8Array.from(mode),
    facing: Int8Array.from(facing),
    charge: Uint8Array.from(charge),
    height: Int32Array.from(height),
    maxScreen: env.stats.maxScreen,
    bestHeight: env.stats.bestHeight,
    reachedGoal: env.stats.reachedGoal,
    decisions: env.stats.decisions,
  };
}
