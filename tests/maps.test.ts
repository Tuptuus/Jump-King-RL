import { describe, expect, it } from 'vitest';
import { CI_COLL, T_ICE, T_SLOPE_TL, T_SOLID, checkCollision } from '../src/core/collision.ts';
import { createRng, nextFloat, nextInt } from '../src/core/rng.ts';
import type { Inputs, MoveInput, World } from '../src/core/types.ts';
import { createWorld, placePlayer, screenOf, standingSpot, stepWorld } from '../src/core/world.ts';
import { JUMP_KING_LEVEL, MAIN_GAME_MAP, TEST_MAP } from '../src/maps/index.ts';
import { IDLE, foot, makeMap, makeWorld, run } from './helpers.ts';

describe('budowa mapy', () => {
  it('ekrany leżą jeden nad drugim, kafelki odpowiadają blokom i skosom', () => {
    const map = makeMap([
      { blocks: [[0, 328, 480, 32, 'normal']], slopes: [[8, 320, 'br']] },
      { blocks: [[96, 200, 40, 8, 'ice']], wind: true },
    ]);
    expect(map.screens).toBe(2);
    expect(map.wind).toEqual([false, true]);
    const tile = (row: number, col: number) => map.tiles[row * 60 + col];
    expect(tile(45 + 41, 0)).toBe(T_SOLID);
    expect(tile(45 + 40, 1)).toBe(T_SLOPE_TL);
    expect(tile(25, 12)).toBe(T_ICE);
    expect(map.platforms[1]).toContainEqual({ x: 96, y: -160, w: 40, h: 8, surface: 'ice' });
  });

  it('poniżej pierwszego ekranu jest pełna podłoga', () => {
    const map = makeMap([{}]);
    expect(checkCollision(map, 0, 231, 360) & CI_COLL).toBeTruthy();
    expect(checkCollision(map, 0, 231, 300) & CI_COLL).toBeFalsy();
  });
});

describe('Jump King', () => {
  it('43 ekrany, wiatr na 26–32', () => {
    expect(MAIN_GAME_MAP.screens).toBe(43);
    const windy = JUMP_KING_LEVEL.screens.filter((s) => s.wind).map((s) => s.id);
    expect(windy).toEqual([26, 27, 28, 29, 30, 31, 32]);
  });

  it('start jak w oryginale: (231, 302), na podłodze ekranu 1', () => {
    const world = createWorld(MAIN_GAME_MAP, 1);
    expect(world.player.x).toBe(231);
    run(world, IDLE, 3);
    expect(world.player.grounded).toBe(true);
    expect(foot(world)).toBe(328);
    expect(screenOf(world)).toBe(1);
  });

  it('na każdy ekran da się przenieść postać tak, by na nim stała', () => {
    const world = makeWorld(MAIN_GAME_MAP);
    for (let screen = 1; screen <= 43; screen++) {
      const spot = standingSpot(world, screen);
      expect(spot, `ekran ${screen}`).not.toBeNull();
      expect(placePlayer(world, spot!.x, spot!.y)).toBe(true);
      expect(world.player.grounded).toBe(true);
      expect(screenOf(world)).toBe(screen);
      run(world, IDLE, 5);
      expect(world.player.grounded, `ekran ${screen}`).toBe(true);
      expect(screenOf(world), `ekran ${screen}`).toBe(screen);
    }
  });

  it('nie da się postawić postaci w ścianie', () => {
    const world = makeWorld(MAIN_GAME_MAP);
    const x0 = world.player.x;
    expect(placePlayer(world, 60, 260)).toBe(false);
    expect(world.player.x).toBe(x0);
  });

  it('meta: stanie na ekranie 43 ze środkiem hitboxa na x ≥ 336', () => {
    const world = makeWorld(MAIN_GAME_MAP);
    const top = -360 * 42;
    let placed = false;
    for (let f = top + 360; f > top && !placed; f -= 8) {
      for (let cx = 340; cx < 470 && !placed; cx += 2) {
        placed = placePlayer(world, cx, f) && world.player.grounded;
      }
    }
    expect(placed).toBe(true);
    stepWorld(world, IDLE);
    expect(world.reachedGoal).toBe(true);
    expect(world.events.map((e) => e.type)).toContain('goal');
  });

  it('upuszczona nad skosem podłogowym postać zjeżdża, nie wchodzi w bloki i ląduje', () => {
    const map = MAIN_GAME_MAP;
    let tested = 0;
    let landed = 0;
    for (let cam = 0; cam < map.screens; cam++) {
      for (const tile of map.platforms[cam]) {
        if (tile.slope !== 'bl' && tile.slope !== 'br') continue;
        const world = makeWorld(map);
        const cx = tile.slope === 'bl' ? tile.x + 2 + 9 : tile.x + 6 - 9;
        if (!placePlayer(world, cx, tile.y - 4)) continue;
        tested++;
        let inside = false;
        for (let t = 0; t < 900 && !(t > 1 && world.player.grounded); t++) {
          stepWorld(world, IDLE);
          const p = world.player;
          if (checkCollision(map, p.screen, Math.trunc(p.x), Math.trunc(p.y)) & CI_COLL) inside = true;
        }
        expect(inside, `skos (${tile.x}, ${tile.y})`).toBe(false);
        if (world.player.grounded) landed++;
      }
    }
    expect(tested).toBeGreaterThan(300);
    expect(landed / tested).toBeGreaterThan(0.95);
  });
});

describe('plansza testowa', () => {
  it('postać startuje na podłodze', () => {
    const world = makeWorld(TEST_MAP);
    expect(world.player.grounded).toBe(true);
    expect(foot(world)).toBe(328);
  });
});

describe('determinizm', () => {
  function randomInputs(seed: number, count: number): Inputs[] {
    const rng = createRng(seed);
    const result: Inputs[] = [];
    while (result.length < count) {
      const move = (nextInt(rng, 3) - 1) as MoveInput;
      const jump = nextFloat(rng) < 0.4 ? 1 : 0;
      const hold = 1 + nextInt(rng, 40);
      for (let i = 0; i < hold; i++) result.push({ move, jump });
    }
    return result.slice(0, count);
  }

  function simulate(seed: number, inputs: Inputs[]): World {
    const world = createWorld(MAIN_GAME_MAP, seed);
    for (const input of inputs) stepWorld(world, input);
    return world;
  }

  it('ta sama mapa, ziarno i wejścia dają identyczny stan', () => {
    for (const seed of [1, 2, 3]) {
      const inputs = randomInputs(seed * 7, 5000);
      const a = simulate(seed, inputs);
      const b = simulate(seed, inputs);
      expect(JSON.stringify(a.player)).toBe(JSON.stringify(b.player));
      expect(a.tick).toBe(b.tick);
    }
  });

  it('ziarno zmienia fazę wiatru', () => {
    expect(createWorld(MAIN_GAME_MAP, 1).windOffset).not.toBe(createWorld(MAIN_GAME_MAP, 2).windOffset);
  });

  it('losowa gra nie kończy się w bloku', () => {
    const world = simulate(5, randomInputs(99, 20000));
    const p = world.player;
    expect(checkCollision(MAIN_GAME_MAP, p.screen, Math.trunc(p.x), Math.trunc(p.y)) & CI_COLL).toBe(0);
  });
});
