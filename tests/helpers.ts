import { mapFromLevel } from '../src/core/level.ts';
import type { Inputs, LevelBlock, LevelScreen, LevelSlope, MapDef, MoveInput, Point, SurfaceType, World, WorldEventType } from '../src/core/types.ts';
import { createWorld, stepWorld } from '../src/core/world.ts';

export const IDLE: Inputs = { move: 0, jump: 0 };
export const RIGHT: Inputs = { move: 1, jump: 0 };
export const LEFT: Inputs = { move: -1, jump: 0 };
export const START: Point = { x: 231, y: 302 };
export const FLOOR = 328;

export interface ScreenSpec {
  blocks?: LevelBlock[];
  slopes?: LevelSlope[];
  wind?: boolean;
}

export function makeMap(screens: ScreenSpec[], start: Point = START): MapDef {
  const level: LevelScreen[] = screens.map((s, i) => ({
    id: i + 1,
    wind: s.wind ?? false,
    blocks: s.blocks ?? [],
    slopes: s.slopes ?? [],
  }));
  return mapFromLevel({ tile: 8, screenWidth: 480, screenHeight: 360, screens: level }, 'test', { start });
}

export function flatMap(surface: SurfaceType = 'normal', extra: ScreenSpec = {}, start: Point = START): MapDef {
  return makeMap([{ ...extra, blocks: [[0, FLOOR, 480, 32, surface], ...(extra.blocks ?? [])] }], start);
}

export function makeWorld(map: MapDef, seed = 1): World {
  const world = createWorld(map, seed);
  world.windOffset = 0;
  for (let i = 0; i < 10 && !world.player.grounded; i++) stepWorld(world, IDLE);
  return world;
}

export function run(world: World, inputs: Inputs, ticks: number, onStep?: (world: World) => void): WorldEventType[] {
  const events: WorldEventType[] = [];
  for (let i = 0; i < ticks; i++) {
    stepWorld(world, inputs);
    events.push(...world.events.map((e) => e.type));
    onStep?.(world);
  }
  return events;
}

export function runUntilLanded(world: World, maxTicks = 2000, onStep?: (world: World) => void): WorldEventType[] {
  const events: WorldEventType[] = [];
  for (let i = 0; i < maxTicks; i++) {
    stepWorld(world, IDLE);
    events.push(...world.events.map((e) => e.type));
    onStep?.(world);
    if (world.player.grounded) break;
  }
  return events;
}

export function chargeAndJump(world: World, held: number, move: MoveInput): WorldEventType[] {
  const events = run(world, { move, jump: 1 }, held);
  if (!events.includes('jump')) events.push(...run(world, { move, jump: 0 }, 1));
  return events;
}

export function foot(world: World): number {
  return Math.trunc(world.player.y) + world.player.h;
}

export function centerX(world: World): number {
  return Math.trunc(world.player.x) + world.player.w / 2;
}
