import { T_EMPTY, T_ICE, T_SNOW, T_SOLID } from '../core/collision.ts';
import { PLAYER_H, SCREEN_COLS, SCREEN_H, SCREEN_ROWS, TILE } from '../core/constants.ts';
import type { MapDef, SurfaceType } from '../core/types.ts';

export interface Ledge {
  x0: number;
  x1: number;
  y: number;
  surface: SurfaceType;
  screen: number;
}

const HEADROOM_TILES = Math.ceil(PLAYER_H / TILE);
const SURFACES: Record<number, SurfaceType> = { [T_SOLID]: 'normal', [T_ICE]: 'ice', [T_SNOW]: 'snow' };
const cache = new WeakMap<MapDef, Ledge[]>();

export function ledgesOf(map: MapDef): Ledge[] {
  const cached = cache.get(map);
  if (cached) return cached;
  const ledges = extractLedges(map);
  cache.set(map, ledges);
  return ledges;
}

function extractLedges(map: MapDef): Ledge[] {
  const rows = map.screens * SCREEN_ROWS;
  const offset = (map.screens - 1) * SCREEN_H;
  const tile = (r: number, c: number) => (r < 0 ? T_EMPTY : map.tiles[r * SCREEN_COLS + c]);
  const standable = (r: number, c: number): SurfaceType | null => {
    const surface = SURFACES[tile(r, c)];
    if (!surface) return null;
    for (let k = 1; k <= HEADROOM_TILES; k++) if (tile(r - k, c) !== T_EMPTY) return null;
    return surface;
  };
  const ledges: Ledge[] = [];
  for (let r = 0; r < rows; r++) {
    let c = 0;
    while (c < SCREEN_COLS) {
      const surface = standable(r, c);
      if (!surface) {
        c++;
        continue;
      }
      const start = c;
      while (c < SCREEN_COLS && standable(r, c) === surface) c++;
      ledges.push({
        x0: start * TILE,
        x1: c * TILE,
        y: r * TILE - offset,
        surface,
        screen: map.screens - 1 - Math.floor(r / SCREEN_ROWS),
      });
    }
  }
  return ledges;
}

export function ledgeDistance(ledge: Ledge, x: number, foot: number): number {
  const dx = x < ledge.x0 ? ledge.x0 - x : x > ledge.x1 ? x - ledge.x1 : 0;
  const dy = foot - ledge.y;
  return Math.hypot(dx, dy);
}

export function nearestLedges(map: MapDef, x: number, foot: number, count: number): Ledge[] {
  const best: { ledge: Ledge; distance: number }[] = [];
  for (const ledge of ledgesOf(map)) {
    const distance = ledgeDistance(ledge, x, foot);
    if (best.length === count && distance >= best[count - 1].distance) continue;
    let i = best.length;
    while (i > 0 && best[i - 1].distance > distance) i--;
    best.splice(i, 0, { ledge, distance });
    if (best.length > count) best.pop();
  }
  return best.map((b) => b.ledge);
}
