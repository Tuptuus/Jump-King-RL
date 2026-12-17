import { TARGET_ELAPSED_SECONDS, WIND_PERIOD_SECONDS, WIND_PHASE_RATE, WIND_STRENGTH, f32 } from './constants.ts';

function windClock(tick: number, offset: number): number {
  const seconds = tick * TARGET_ELAPSED_SECONDS + offset;
  const ms = Math.floor(seconds * 1000 + 0.5);
  return f32(ms / 1000);
}

export function windVelocity(tick: number, offset: number): number {
  const phase = f32(windClock(tick, offset) * WIND_PHASE_RATE);
  let wave = f32(Math.sin(phase));
  wave = f32(Math.cos(phase)) > 0 ? f32(f32(wave * 2) + 1) : f32(f32(wave * 2) - 1);
  wave = Math.min(1, Math.max(-1, wave));
  return f32(wave * WIND_STRENGTH);
}

export function windPhase(tick: number, offset: number): number {
  const t = windClock(tick, offset) % WIND_PERIOD_SECONDS;
  return t / WIND_PERIOD_SECONDS;
}
