import { PLAYER_W, SCREEN_H, SCREEN_W, SPEED, WIND_STRENGTH } from '../core/constants.ts';
import type { SurfaceType, World } from '../core/types.ts';
import { windPhase, windVelocity } from '../core/wind.ts';
import { heightOf } from '../core/world.ts';
import type { EnvConfig } from './config.ts';
import { nearestLedges } from './platforms.ts';

const SURFACE_ORDER: SurfaceType[] = ['normal', 'ice', 'snow'];
const BASE_SIZE = 11;
const PLATFORM_SIZE = 6;
const LIMIT = 2;

export function observationSize(config: EnvConfig): number {
  return BASE_SIZE + PLATFORM_SIZE * config.nearbyPlatforms;
}

export function playerCenterX(world: World): number {
  return Math.trunc(world.player.x) + PLAYER_W / 2;
}

export function playerFoot(world: World): number {
  return Math.trunc(world.player.y) + world.player.h;
}

function oneHot(surface: SurfaceType | null): number[] {
  return SURFACE_ORDER.map((s) => (s === surface ? 1 : 0));
}

function clip(v: number): number {
  return Math.max(-LIMIT, Math.min(LIMIT, v));
}

export function observe(world: World, config: EnvConfig): number[] {
  const p = world.player;
  const map = world.map;
  const windy = map.wind[p.screen] ?? false;
  const phase = windPhase(world.tick, world.windOffset) * 2 * Math.PI;
  const x = playerCenterX(world);
  const foot = playerFoot(world);
  const obs = [
    x / SCREEN_W,
    (heightOf(world) - SCREEN_H * p.screen) / SCREEN_H,
    map.screens > 1 ? p.screen / (map.screens - 1) : 0,
    p.vx / SPEED,
    ...oneHot(p.surface),
    windy ? 1 : 0,
    windy ? windVelocity(world.tick, world.windOffset) / WIND_STRENGTH : 0,
    windy ? Math.sin(phase) : 0,
    windy ? Math.cos(phase) : 0,
  ];
  const ledges = nearestLedges(map, x, foot, config.nearbyPlatforms);
  for (let i = 0; i < config.nearbyPlatforms; i++) {
    const ledge = ledges[i];
    if (!ledge) {
      obs.push(0, 0, 0, 0, 0, 0);
      continue;
    }
    obs.push(
      clip(((ledge.x0 + ledge.x1) / 2 - x) / SCREEN_W),
      clip((foot - ledge.y) / SCREEN_H),
      (ledge.x1 - ledge.x0) / SCREEN_W,
      ...oneHot(ledge.surface),
    );
  }
  return obs.map((v) => clip(v));
}
