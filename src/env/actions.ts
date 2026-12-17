import { JUMP_TIME, SNOW_MIN_POWER, TICKS_PER_SECOND } from '../core/constants.ts';
import type { Inputs, MoveInput, PlayerState } from '../core/types.ts';
import type { EnvConfig } from './config.ts';

export const WAIT = 0;
export const WALK_LEFT = 1;
export const WALK_RIGHT = 2;
export const FIRST_JUMP = 3;

const FULL_CHARGE_FRAMES = Math.round(JUMP_TIME * TICKS_PER_SECOND);
const JUMP_DIRECTIONS: MoveInput[] = [-1, 0, 1];

export type Action =
  | { kind: 'wait' }
  | { kind: 'walk'; direction: -1 | 1 }
  | { kind: 'jump'; direction: MoveInput; level: number; chargeFrames: number; power: number };

export function actionCount(config: EnvConfig): number {
  return FIRST_JUMP + JUMP_DIRECTIONS.length * config.jumpLevels;
}

export function chargeFramesFor(level: number, config: EnvConfig): number {
  return Math.max(1, Math.round((FULL_CHARGE_FRAMES * level) / config.jumpLevels));
}

export function decodeAction(index: number, config: EnvConfig): Action {
  if (!Number.isInteger(index) || index < 0 || index >= actionCount(config)) {
    throw new Error(`Niepoprawny numer akcji: ${index}`);
  }
  if (index === WAIT) return { kind: 'wait' };
  if (index === WALK_LEFT) return { kind: 'walk', direction: -1 };
  if (index === WALK_RIGHT) return { kind: 'walk', direction: 1 };
  const offset = index - FIRST_JUMP;
  const direction = JUMP_DIRECTIONS[Math.floor(offset / config.jumpLevels)];
  const level = (offset % config.jumpLevels) + 1;
  const chargeFrames = chargeFramesFor(level, config);
  return { kind: 'jump', direction, level, chargeFrames, power: chargeFrames / FULL_CHARGE_FRAMES };
}

export function jumpIndex(direction: MoveInput, level: number, config: EnvConfig): number {
  return FIRST_JUMP + JUMP_DIRECTIONS.indexOf(direction) * config.jumpLevels + (level - 1);
}

export function actionInputs(action: Action, config: EnvConfig): Inputs[] {
  switch (action.kind) {
    case 'wait':
      return Array.from({ length: config.waitFrames }, () => ({ move: 0, jump: 0 }));
    case 'walk':
      return Array.from({ length: config.walkFrames }, () => ({ move: action.direction, jump: 0 }));
    case 'jump': {
      const hold: Inputs[] = Array.from({ length: action.chargeFrames - 1 }, () => ({ move: action.direction, jump: 1 }));
      return [...hold, { move: action.direction, jump: 0 }];
    }
  }
}

export function actionMask(player: PlayerState, config: EnvConfig): boolean[] {
  const mask = Array.from({ length: actionCount(config) }, () => true);
  if (!player.onSnow) return mask;
  mask[WALK_LEFT] = false;
  mask[WALK_RIGHT] = false;
  for (let i = FIRST_JUMP; i < mask.length; i++) {
    const action = decodeAction(i, config);
    if (action.kind === 'jump' && !(action.power > SNOW_MIN_POWER)) mask[i] = false;
  }
  return mask;
}
