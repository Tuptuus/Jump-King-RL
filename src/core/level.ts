import { T_ICE, T_SNOW, T_SOLID, SLOPE_TILE } from './collision.ts';
import { SCREEN_COLS, SCREEN_H, SCREEN_ROWS, TILE } from './constants.ts';
import type { Ending, GameLevel, LevelScreen, MapDef, Platform, Point, SurfaceType } from './types.ts';

const SURFACE_TILE: Record<SurfaceType, number> = { normal: T_SOLID, ice: T_ICE, snow: T_SNOW };

interface LevelOptions {
  start: Point;
  ending?: Ending | null;
}

export function mapFromLevel(level: GameLevel, name: string, options: LevelOptions): MapDef {
  const count = Math.max(...level.screens.map((s) => s.id));
  const tiles = new Uint8Array(count * SCREEN_ROWS * SCREEN_COLS);
  const wind: boolean[] = Array.from({ length: count }, () => false);
  const platforms: Platform[][] = Array.from({ length: count }, () => []);
  for (const screen of level.screens) {
    const index = screen.id - 1;
    const firstRow = (count - 1 - index) * SCREEN_ROWS;
    const top = -SCREEN_H * index;
    const fill = (x: number, y: number, w: number, h: number, code: number) => {
      for (let r = y / TILE; r < (y + h) / TILE; r++) {
        for (let c = x / TILE; c < (x + w) / TILE; c++) tiles[(firstRow + r) * SCREEN_COLS + c] = code;
      }
    };
    for (const [x, y, w, h, surface] of screen.blocks) {
      fill(x, y, w, h, SURFACE_TILE[surface]);
      platforms[index].push({ x, y: y + top, w, h, surface });
    }
    for (const [x, y, corner] of screen.slopes) {
      fill(x, y, TILE, TILE, SLOPE_TILE[corner]);
      platforms[index].push({ x, y: y + top, w: TILE, h: TILE, surface: 'normal', slope: corner });
    }
    wind[index] = screen.wind;
  }
  return { name, screens: count, tiles, wind, platforms, start: options.start, ending: options.ending ?? null };
}

export function serializeLevel(level: GameLevel): string {
  const screens = level.screens.map((s) => `    ${serializeScreen(s)}`);
  return [
    '{',
    `  "tile": ${level.tile},`,
    `  "screenWidth": ${level.screenWidth},`,
    `  "screenHeight": ${level.screenHeight},`,
    `  "screens": [\n${screens.join(',\n')}\n  ]`,
    '}',
    '',
  ].join('\n');
}

function serializeScreen(s: LevelScreen): string {
  return JSON.stringify({ id: s.id, wind: s.wind, blocks: s.blocks, slopes: s.slopes });
}
