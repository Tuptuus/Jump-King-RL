import { describe, expect, it } from 'vitest';
import { createRng, nextInt } from '../src/core/rng.ts';
import type { MapDef } from '../src/core/types.ts';
import { stepWorld } from '../src/core/world.ts';
import { FIRST_JUMP, WAIT, WALK_LEFT, WALK_RIGHT, actionCount, actionInputs, decodeAction, jumpIndex } from '../src/env/actions.ts';
import { resolveConfig } from '../src/env/config.ts';
import { createEnv, episodeReplay, isDecisionPoint, resetEnv, stepEnv } from '../src/env/env.ts';
import { observationSize, playerCenterX, playerFoot } from '../src/env/observation.ts';
import { ledgesOf, nearestLedges } from '../src/env/platforms.ts';
import { MAIN_GAME_MAP } from '../src/maps/index.ts';
import { FLOOR, flatMap, makeMap, makeWorld } from './helpers.ts';

const CONFIG = resolveConfig();

function randomValidAction(mask: boolean[], rng: ReturnType<typeof createRng>): number {
  const valid = mask.flatMap((ok, i) => (ok ? [i] : []));
  return valid[nextInt(rng, valid.length)];
}

function withEnding(map: MapDef, x: number): MapDef {
  return { ...map, ending: { screen: 0, x } };
}

describe('akcje', () => {
  it('39 akcji: czekaj, chód w lewo i prawo, 3 kierunki × 12 poziomów skoku', () => {
    expect(actionCount(CONFIG)).toBe(39);
    expect(decodeAction(WAIT, CONFIG)).toEqual({ kind: 'wait' });
    expect(decodeAction(WALK_LEFT, CONFIG)).toEqual({ kind: 'walk', direction: -1 });
    expect(decodeAction(WALK_RIGHT, CONFIG)).toEqual({ kind: 'walk', direction: 1 });
    for (const direction of [-1, 0, 1] as const) {
      for (let level = 1; level <= 12; level++) {
        const action = decodeAction(jumpIndex(direction, level, CONFIG), CONFIG);
        expect(action).toMatchObject({ kind: 'jump', direction, level, chargeFrames: 3 * level });
      }
    }
    expect(() => decodeAction(39, CONFIG)).toThrow();
    expect(() => decodeAction(-1, CONFIG)).toThrow();
  });

  it('moc skoku poziomu k wynosi k/12, a kierunek daje vx = ±3,5 albo 0', () => {
    for (const direction of [-1, 0, 1] as const) {
      for (let level = 1; level <= 12; level++) {
        const world = makeWorld(flatMap());
        let power: number | undefined;
        for (const input of actionInputs(decodeAction(jumpIndex(direction, level, CONFIG), CONFIG), CONFIG)) {
          stepWorld(world, input);
          power ??= world.events.find((e) => e.type === 'jump')?.value;
        }
        expect(power, `k = ${level}`).toBeCloseTo(level / 12, 5);
        expect(Math.sign(world.player.vx)).toBe(direction);
      }
    }
  });

  it('inna liczba poziomów K zmienia liczbę akcji i moce', () => {
    const config = resolveConfig({ jumpLevels: 6 });
    expect(actionCount(config)).toBe(21);
    expect(decodeAction(jumpIndex(1, 1, config), config)).toMatchObject({ chargeFrames: 6, power: 1 / 6 });
    expect(() => resolveConfig({ jumpLevels: 0 })).toThrow();
  });
});

describe('krok środowiska', () => {
  it('reset stawia postać na podłodze startowej w punkcie decyzyjnym', () => {
    const env = createEnv(MAIN_GAME_MAP);
    const { observation, mask, info } = resetEnv(env, 1);
    expect(isDecisionPoint(env.world.player)).toBe(true);
    expect(playerFoot(env.world)).toBe(328);
    expect(observation).toHaveLength(observationSize(env.config));
    expect(observation).toHaveLength(41);
    expect(mask.every(Boolean)).toBe(true);
    expect(info).toMatchObject({ decisions: 0, screen: 1, falls: 0 });
  });

  it('czekaj trwa 10 klatek i nie rusza postaci; nagroda to koszt kroku', () => {
    const env = createEnv(flatMap());
    resetEnv(env, 1);
    const x = env.world.player.x;
    const result = stepEnv(env, WAIT);
    expect(result.info.stepFrames).toBe(10);
    expect(env.world.player.x).toBe(x);
    expect(result.reward).toBeCloseTo(-0.01, 10);
  });

  it('chód to 8 klatek z kierunkiem i klatka zatrzymania: 12 px na zwykłym podłożu', () => {
    const env = createEnv(flatMap());
    resetEnv(env, 1);
    const x = playerCenterX(env.world);
    expect(stepEnv(env, WALK_RIGHT).info.stepFrames).toBe(9);
    expect(env.world.player.vx).toBe(0);
    expect(playerCenterX(env.world)).toBe(x + 12);
    stepEnv(env, WALK_LEFT);
    stepEnv(env, WALK_LEFT);
    expect(playerCenterX(env.world)).toBe(x - 12);
  });

  it('skok trwa do lądowania i kończy się w punkcie decyzyjnym', () => {
    const env = createEnv(flatMap());
    resetEnv(env, 1);
    const x = playerCenterX(env.world);
    const result = stepEnv(env, jumpIndex(1, 6, CONFIG));
    expect(result.info.stepFrames).toBeGreaterThan(18);
    expect(isDecisionPoint(env.world.player)).toBe(true);
    expect(playerCenterX(env.world)).toBeGreaterThan(x + 50);
    expect(result.info.height).toBe(result.info.bestHeight);
  });

  it('na śniegu maska blokuje chód i skoki o mocy ≤ 0,2; akcja zabroniona działa jak czekaj', () => {
    const env = createEnv(flatMap('snow'));
    const { mask } = resetEnv(env, 1);
    expect(mask[WAIT]).toBe(true);
    expect(mask[WALK_LEFT]).toBe(false);
    expect(mask[WALK_RIGHT]).toBe(false);
    for (const direction of [-1, 0, 1] as const) {
      expect(mask[jumpIndex(direction, 1, CONFIG)]).toBe(false);
      expect(mask[jumpIndex(direction, 2, CONFIG)]).toBe(false);
      for (let level = 3; level <= 12; level++) expect(mask[jumpIndex(direction, level, CONFIG)]).toBe(true);
    }
    const x = env.world.player.x;
    const result = stepEnv(env, WALK_RIGHT);
    expect(result.info.invalidAction).toBe(true);
    expect(result.info.invalidActions).toBe(1);
    expect(result.info.stepFrames).toBe(10);
    expect(env.world.player.x).toBe(x);
  });

  it('upadek z wyższej platformy liczy się jako upadek, utracona wysokość wchodzi do nagrody', () => {
    const map = flatMap('normal', { blocks: [[200, 200, 80, 16, 'normal']] }, { x: 231, y: 174 });
    const env = createEnv(map);
    resetEnv(env, 1);
    expect(playerFoot(env.world)).toBe(200);
    let result = stepEnv(env, WALK_RIGHT);
    for (let i = 0; i < 10 && playerFoot(env.world) === 200; i++) result = stepEnv(env, WALK_RIGHT);
    expect(playerFoot(env.world)).toBe(FLOOR);
    expect(result.info.falls).toBe(1);
    expect(result.info.lostHeight).toBe(128);
    expect(result.reward).toBeCloseTo(-128 / 360 - 0.01, 6);
  });

  it('twarde lądowanie: postać wstaje sama i następny skok działa', () => {
    const map = makeMap([{ blocks: [[0, FLOOR, 480, 32, 'normal']] }, {}], { x: 231, y: -300 });
    const env = createEnv(map);
    resetEnv(env, 1);
    expect(env.world.player.splat).toBe(false);
    expect(isDecisionPoint(env.world.player)).toBe(true);
    const x = playerCenterX(env.world);
    stepEnv(env, jumpIndex(1, 6, CONFIG));
    expect(playerCenterX(env.world)).toBeGreaterThan(x + 50);
  });

  it('dotarcie do mety kończy epizod (terminated) z nagrodą za metę', () => {
    const env = createEnv(withEnding(flatMap(), 336));
    resetEnv(env, 1);
    let result = stepEnv(env, WALK_RIGHT);
    for (let i = 0; i < 20 && !result.terminated; i++) result = stepEnv(env, WALK_RIGHT);
    expect(result.terminated).toBe(true);
    expect(result.truncated).toBe(false);
    expect(result.info.reachedGoal).toBe(true);
    expect(result.reward).toBeCloseTo(10 - 0.01, 6);
    expect(() => stepEnv(env, WAIT)).toThrow();
  });

  it('brak postępu przez N_s decyzji przerywa epizod (truncated)', () => {
    const env = createEnv(flatMap(), { noProgressLimit: 5 });
    resetEnv(env, 1);
    const results = Array.from({ length: 5 }, () => stepEnv(env, WAIT));
    expect(results.slice(0, 4).every((r) => !r.truncated)).toBe(true);
    expect(results[4].truncated).toBe(true);
    expect(results[4].terminated).toBe(false);
  });

  it('limit decyzji T_max przerywa epizod (truncated)', () => {
    const env = createEnv(flatMap(), { maxDecisions: 3 });
    resetEnv(env, 1);
    expect(stepEnv(env, WAIT).truncated).toBe(false);
    expect(stepEnv(env, WAIT).truncated).toBe(false);
    expect(stepEnv(env, WAIT).truncated).toBe(true);
  });

  it('zbyt długa makroakcja jest przerywana', () => {
    const env = createEnv(flatMap(), { maxMacroFrames: 10 });
    resetEnv(env, 1);
    const result = stepEnv(env, jumpIndex(0, 12, CONFIG));
    expect(result.info.stuck).toBe(true);
    expect(result.truncated).toBe(true);
  });
});

describe('obserwacja i platformy', () => {
  it('platformy mapy głównej leżą w jej granicach, podłoga startowa jest najbliższa', () => {
    const ledges = ledgesOf(MAIN_GAME_MAP);
    expect(ledges.length).toBeGreaterThan(100);
    for (const l of ledges) {
      expect(l.x0).toBeGreaterThanOrEqual(0);
      expect(l.x1).toBeLessThanOrEqual(480);
      expect(l.screen).toBeGreaterThanOrEqual(0);
      expect(l.screen).toBeLessThan(43);
    }
    const [first] = nearestLedges(MAIN_GAME_MAP, 240, 328, 5);
    expect(first.y).toBe(328);
    expect(first.x0).toBeLessThanOrEqual(240);
    expect(first.x1).toBeGreaterThanOrEqual(240);
  });

  it('wiatr w obserwacji tylko na wietrznych ekranach', () => {
    const calm = createEnv(flatMap());
    const windy = createEnv(flatMap('normal', { wind: true }));
    const a = resetEnv(calm, 3).observation;
    const b = resetEnv(windy, 3).observation;
    expect(a.slice(7, 11)).toEqual([0, 0, 0, 0]);
    expect(b[7]).toBe(1);
    expect(Math.hypot(b[9], b[10])).toBeCloseTo(1, 5);
  });
});

describe('determinizm i powtórki', () => {
  function play(seed: number, steps: number, partial = {}) {
    const env = createEnv(MAIN_GAME_MAP, partial);
    let { mask } = resetEnv(env, seed);
    const rng = createRng(seed * 31 + 7);
    const observations: number[][] = [];
    for (let i = 0; i < steps && !env.done; i++) {
      const result = stepEnv(env, randomValidAction(mask, rng));
      mask = result.mask;
      observations.push(result.observation);
    }
    return { env, observations };
  }

  it('to samo ziarno i te same akcje dają identyczny przebieg', () => {
    for (const seed of [1, 2]) {
      const a = play(seed, 300);
      const b = play(seed, 300);
      expect(a.observations).toEqual(b.observations);
      expect(a.env.stats).toEqual(b.env.stats);
    }
  });

  it('powtórka odtwarza epizod co do klatki', () => {
    const { env } = play(4, 300);
    const replay = episodeReplay(env);
    const copy = createEnv(MAIN_GAME_MAP, replay.config);
    resetEnv(copy, replay.seed);
    for (const action of replay.actions) stepEnv(copy, action);
    expect(copy.stats).toEqual(env.stats);
    expect(copy.world.tick).toBe(env.world.tick);
    expect(JSON.stringify(copy.world.player)).toBe(JSON.stringify(env.world.player));
  });

  it('losowe epizody na mapie głównej przechodzą bez błędów, obserwacje są skończone i w zakresie', () => {
    for (const seed of [10, 11, 12]) {
      const { observations } = play(seed, 500);
      for (const obs of observations) {
        expect(obs.every((v) => Number.isFinite(v) && Math.abs(v) <= 2)).toBe(true);
      }
    }
  });

  it('start z losowego ekranu: różne ekrany, zawsze w punkcie decyzyjnym, deterministycznie', () => {
    const env = createEnv(MAIN_GAME_MAP, { start: 'randomScreen' });
    const screens = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      const { info } = resetEnv(env, seed);
      expect(isDecisionPoint(env.world.player)).toBe(true);
      expect(env.world.reachedGoal).toBe(false);
      screens.add(info.screen);
    }
    expect(screens.size).toBeGreaterThan(10);
    const first = resetEnv(env, 7).observation;
    expect(resetEnv(env, 7).observation).toEqual(first);
  });
});

describe('stałe akcji', () => {
  it('pierwszy skok ma numer 3', () => {
    expect(FIRST_JUMP).toBe(3);
    expect(jumpIndex(-1, 1, CONFIG)).toBe(3);
    expect(jumpIndex(1, 12, CONFIG)).toBe(38);
  });
});
