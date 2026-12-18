import { describe, expect, it } from 'vitest';
import { createRng, nextInt } from '../src/core/rng.ts';
import { createEnv, episodeReplay, resetEnv, stepEnv } from '../src/env/env.ts';
import { MAIN_GAME_MAP } from '../src/maps/index.ts';
import { parseReplayFile, simulateReplay } from '../src/viewer/replay.ts';
import { flatMap } from './helpers.ts';

function playRandom(seed: number) {
  const env = createEnv(MAIN_GAME_MAP);
  let { mask } = resetEnv(env, seed);
  const rng = createRng(seed);
  while (!env.done) {
    const valid = mask.flatMap((ok, i) => (ok ? [i] : []));
    mask = stepEnv(env, valid[nextInt(rng, valid.length)]).mask;
  }
  return env;
}

describe('podgląd powtórek', () => {
  it('ślad z powtórki kończy się tam, gdzie oryginalny epizod', () => {
    const env = playRandom(5);
    const track = simulateReplay(episodeReplay(env), MAIN_GAME_MAP);
    const last = track.length - 1;
    expect(track.x[last]).toBe(Math.trunc(env.world.player.x));
    expect(track.y[last]).toBe(Math.trunc(env.world.player.y));
    expect(track.maxScreen).toBe(env.stats.maxScreen);
    expect(track.bestHeight).toBe(env.stats.bestHeight);
    expect(track.decisions).toBe(env.stats.decisions);
    expect(track.length).toBeGreaterThan(env.stats.decisions);
  });

  it('odrzuca zły format pliku i powtórkę z innej mapy', () => {
    expect(() => parseReplayFile({ episodes: [] })).toThrow();
    expect(parseReplayFile({ format: 'jumpking-replays', version: 1, episodes: [] }).episodes).toEqual([]);
    const replay = episodeReplay(playRandom(6));
    expect(() => simulateReplay(replay, flatMap())).toThrow(/mapy/);
  });
});
