import type { Inputs, MoveInput } from '../core/types.ts';

const LEFT = ['ArrowLeft', 'KeyA'];
const RIGHT = ['ArrowRight', 'KeyD'];
const JUMP = ['Space', 'ArrowUp', 'KeyW'];
const GAME_KEYS = new Set([...LEFT, ...RIGHT, ...JUMP, 'ArrowDown']);

export interface Keyboard {
  read(): Inputs;
  peek(): Inputs;
  dispose(): void;
}

export function isTextField(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement && (target.type === 'number' || target.type === 'text');
}

export function createKeyboard(target: Window): Keyboard {
  const down = new Set<string>();
  const tapped = new Set<string>();

  const onDown = (e: KeyboardEvent) => {
    if (isTextField(e.target)) return;
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    down.add(e.code);
    tapped.add(e.code);
  };
  const onUp = (e: KeyboardEvent) => {
    down.delete(e.code);
  };
  const onBlur = () => {
    down.clear();
    tapped.clear();
  };

  target.addEventListener('keydown', onDown);
  target.addEventListener('keyup', onUp);
  target.addEventListener('blur', onBlur);

  function peek(): Inputs {
    const held = (codes: string[]) => codes.some((c) => down.has(c) || tapped.has(c));
    const left = held(LEFT);
    const right = held(RIGHT);
    const move: MoveInput = left === right ? 0 : left ? -1 : 1;
    return { move, jump: held(JUMP) ? 1 : 0 };
  }

  return {
    read(): Inputs {
      const inputs = peek();
      tapped.clear();
      return inputs;
    },
    peek,
    dispose() {
      target.removeEventListener('keydown', onDown);
      target.removeEventListener('keyup', onUp);
      target.removeEventListener('blur', onBlur);
    },
  };
}
