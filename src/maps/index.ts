import { mapFromLevel } from '../core/level.ts';
import type { GameLevel } from '../core/types.ts';
import data from './jumpking.json' with { type: 'json' };

export const JUMP_KING_LEVEL = data as unknown as GameLevel;

export const MAIN_GAME_MAP = mapFromLevel(JUMP_KING_LEVEL, 'Jump King', {
  start: { x: 231, y: 302 },
  ending: { screen: 42, x: 336 },
});
