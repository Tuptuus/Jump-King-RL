import type { Point, World } from '../core/types.ts';

export interface JumpStats {
  chargeRatio: number;
  rise: number;
  peakFrame: number;
  distance: number;
  airFrames: number;
  bounces: number;
  heightGain: number;
}

export interface JumpTracker {
  readonly path: Point[];
  readonly last: JumpStats | null;
  update(world: World): void;
  reset(): void;
}

interface ActiveJump {
  start: Point;
  minY: number;
  peakFrame: number;
  frames: number;
  bounces: number;
  ratio: number;
}

export function createJumpTracker(): JumpTracker {
  let path: Point[] = [];
  let last: JumpStats | null = null;
  let active: ActiveJump | null = null;
  let prev: Point | null = null;

  return {
    get path() {
      return path;
    },
    get last() {
      return last;
    },
    update(world: World) {
      const p = world.player;
      const foot = { x: p.x + p.w / 2, y: p.y + p.h };
      const jumpEvent = world.events.find((e) => e.type === 'jump');
      if (jumpEvent) {
        const start = prev ?? foot;
        active = { start, minY: start.y, peakFrame: 0, frames: 0, bounces: 0, ratio: jumpEvent.value ?? 0 };
        path = [start];
      }
      if (active) {
        active.frames++;
        path.push(foot);
        if (foot.y < active.minY) {
          active.minY = foot.y;
          active.peakFrame = active.frames;
        }
        active.bounces += world.events.filter((e) => e.type === 'bounce').length;
        if (world.events.some((e) => e.type === 'land')) {
          last = {
            chargeRatio: active.ratio,
            rise: active.start.y - active.minY,
            peakFrame: active.peakFrame,
            distance: Math.abs(foot.x - active.start.x),
            airFrames: active.frames,
            bounces: active.bounces,
            heightGain: active.start.y - foot.y,
          };
          active = null;
        }
      }
      prev = foot;
    },
    reset() {
      path = [];
      last = null;
      active = null;
      prev = null;
    },
  };
}
