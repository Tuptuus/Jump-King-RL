import { mapFromLevel } from '../core/level.ts';
import type { GameLevel, LevelBlock, LevelSlope } from '../core/types.ts';
import data from './jumpking.json' with { type: 'json' };

export const JUMP_KING_LEVEL = data as unknown as GameLevel;

const START = { x: 231, y: 302 };

export const MAIN_GAME_MAP = mapFromLevel(JUMP_KING_LEVEL, 'Jump King', {
  start: START,
  ending: { screen: 42, x: 336 },
});

const rampSlopes: LevelSlope[] = [0, 1, 2, 3, 4, 5].map((k) => [232 + 8 * k, 64 + 8 * k, 'bl']);
const rampFill: LevelBlock[] = [0, 1, 2, 3, 4].map((k) => [232 + 8 * k, 72 + 8 * k, 8, 40 - 8 * k, 'normal']);

const TEST_LEVEL: GameLevel = {
  tile: 8,
  screenWidth: 480,
  screenHeight: 360,
  screens: [
    {
      id: 1,
      wind: false,
      blocks: [
        [0, 328, 280, 32, 'normal'],
        [280, 328, 200, 32, 'ice'],
        [24, 256, 88, 16, 'normal'],
        [168, 200, 24, 128, 'normal'],
        [328, 248, 120, 16, 'snow'],
      ],
      slopes: [],
    },
    {
      id: 2,
      wind: false,
      blocks: [
        [24, 296, 96, 16, 'normal'],
        [328, 288, 112, 16, 'ice'],
        [152, 224, 72, 16, 'normal'],
        [232, 112, 56, 8, 'normal'],
        ...rampFill,
      ],
      slopes: rampSlopes,
    },
    {
      id: 3,
      wind: true,
      blocks: [
        [32, 296, 96, 16, 'normal'],
        [256, 248, 104, 16, 'ice'],
        [40, 160, 96, 16, 'normal'],
        [328, 120, 112, 16, 'snow'],
        [160, 64, 120, 16, 'normal'],
      ],
      slopes: [],
    },
  ],
};

export const TEST_MAP = mapFromLevel(TEST_LEVEL, 'Plansza testowa', { start: START });
