import { describe, expect, it } from 'vitest';
import {
  BOUNCE,
  CAP_LEFT,
  CAP_RIGHT,
  GRAVITY,
  ICE_FRICTION,
  JUMP,
  MAX_FALL,
  SNOW_BOOST_POWER,
  SPEED,
  WALK_SPEED,
  WIND_PERIOD_SECONDS,
  WIND_PHASE_RATE,
  WIND_STRENGTH,
  f32,
} from '../src/core/constants.ts';
import { createWorld, stepWorld } from '../src/core/world.ts';
import { windVelocity } from '../src/core/wind.ts';
import { FLOOR, IDLE, LEFT, RIGHT, chargeAndJump, flatMap, foot, makeMap, makeWorld, run, runUntilLanded } from './helpers.ts';

function jumpPower(world: ReturnType<typeof makeWorld>): number | undefined {
  return world.events.find((e) => e.type === 'jump')?.value;
}

describe('start i chód', () => {
  it('postać startuje na podłodze', () => {
    const world = makeWorld(flatMap());
    expect(world.player.grounded).toBe(true);
    expect(foot(world)).toBe(FLOOR);
  });

  it('chód to 1,5 px na klatkę', () => {
    const world = makeWorld(flatMap());
    const x0 = world.player.x;
    run(world, RIGHT, 10);
    expect(world.player.vx).toBe(WALK_SPEED);
    expect(world.player.x - x0).toBeCloseTo(9 * WALK_SPEED, 5);
  });

  it('podczas ładowania nie da się chodzić', () => {
    const world = makeWorld(flatMap());
    const x0 = world.player.x;
    run(world, { move: 1, jump: 1 }, 10);
    expect(world.player.charging).toBe(true);
    expect(world.player.x).toBe(x0);
  });
});

describe('skok', () => {
  it('pełne ładowanie odpala skok samo, z mocą 1', () => {
    const world = makeWorld(flatMap());
    let ticks = 0;
    for (; ticks < 60 && jumpPower(world) === undefined; ticks++) stepWorld(world, { move: 0, jump: 1 });
    expect(ticks).toBe(36);
    expect(jumpPower(world)).toBe(1);
    expect(world.player.vy).toBe(JUMP);
  });

  it('trzymanie n klatek i puszczenie w klatce n+1 daje moc (n+1)/36', () => {
    for (const held of [1, 8, 17, 30]) {
      const world = makeWorld(flatMap());
      chargeAndJump(world, held, 0);
      const power = jumpPower(world)!;
      expect(power).toBeCloseTo((held + 1) / 36, 5);
      expect(world.player.vy).toBe(f32(JUMP * power));
      expect(world.player.vx).toBe(0);
    }
  });

  it('kierunek skoku daje vx = ±3,5', () => {
    const right = makeWorld(flatMap());
    chargeAndJump(right, 10, 1);
    expect(right.player.vx).toBe(SPEED);
    const left = makeWorld(flatMap());
    chargeAndJump(left, 10, -1);
    expect(left.player.vx).toBe(-SPEED);
  });

  it('kierunek z ostatnich 4 klatek ładowania liczy się, starszy już nie', () => {
    const recent = makeWorld(flatMap());
    run(recent, { move: -1, jump: 1 }, 2);
    run(recent, { move: 0, jump: 1 }, 2);
    run(recent, IDLE, 1);
    expect(recent.player.vx).toBe(-SPEED);

    const old = makeWorld(flatMap());
    run(old, { move: -1, jump: 1 }, 2);
    run(old, { move: 0, jump: 1 }, 3);
    run(old, IDLE, 1);
    expect(jumpPower(old)).toBeDefined();
    expect(old.player.vx).toBe(0);
  });

  it('trzymany przycisk po wylądowaniu nie ładuje – potrzebne nowe wciśnięcie', () => {
    const world = makeWorld(flatMap());
    run(world, { move: 0, jump: 1 }, 36);
    for (let i = 0; i < 300 && (i < 2 || !world.player.grounded); i++) stepWorld(world, { move: 0, jump: 1 });
    run(world, { move: 0, jump: 1 }, 5);
    expect(world.player.charging).toBe(false);
    run(world, IDLE, 1);
    run(world, { move: 0, jump: 1 }, 2);
    expect(world.player.charging).toBe(true);
  });

  it('prędkość spadania jest ograniczona do 10', () => {
    const world = createWorld(makeMap([{ blocks: [[0, FLOOR, 480, 32, 'normal']] }, {}, {}], { x: 231, y: -600 }), 1);
    let max = 0;
    run(world, IDLE, 200, (w) => (max = Math.max(max, w.player.vy)));
    expect(max).toBe(MAX_FALL);
  });
});

describe('kolizje', () => {
  it('ściana odbija z połową prędkości', () => {
    const world = makeWorld(flatMap('normal', { blocks: [[304, 200, 16, 128, 'normal']] }));
    chargeAndJump(world, 10, 1);
    let vxAfter: number | null = null;
    run(world, IDLE, 60, (w) => {
      if (vxAfter === null && w.events.some((e) => e.type === 'bounce')) vxAfter = w.player.vx;
    });
    expect(vxAfter).toBe(f32(SPEED * -BOUNCE));
  });

  it('sufit zeruje vy i połowi vx', () => {
    const world = makeWorld(flatMap('normal', { blocks: [[160, 240, 200, 16, 'normal']] }));
    chargeAndJump(world, 20, 1);
    let state: { vx: number; vy: number } | null = null;
    run(world, IDLE, 60, (w) => {
      if (state === null && w.events.some((e) => e.type === 'headHit')) state = { vx: w.player.vx, vy: w.player.vy };
    });
    expect(state).toEqual({ vx: f32(SPEED * BOUNCE), vy: GRAVITY });
  });

  it('bez ścian pozycja x jest ograniczona do [−9, 471] (środek hitboxa na ekranie)', () => {
    const world = makeWorld(flatMap());
    run(world, RIGHT, 400);
    expect(world.player.x).toBe(CAP_RIGHT);
    run(world, LEFT, 400);
    expect(world.player.x).toBe(CAP_LEFT);
  });
});

describe('splat', () => {
  it('lądowanie przy maks. prędkości kładzie postać na 0,5 s i trzeba wstać klawiszem', () => {
    const map = makeMap([{ blocks: [[0, FLOOR, 480, 32, 'normal']] }, {}], { x: 231, y: -300 });
    const world = createWorld(map, 1);
    const events = runUntilLanded(world);
    expect(events).toContain('splat');
    expect(world.player.mode).toBe('splat');
    const x0 = world.player.x;
    run(world, RIGHT, 25);
    expect(world.player.x).toBe(x0);
    run(world, IDLE, 10);
    expect(world.player.splatDone).toBe(true);
    const getUp = run(world, RIGHT, 1);
    expect(getUp).toContain('getUp');
    expect(world.player.x).toBe(x0);
    run(world, RIGHT, 3);
    expect(world.player.x).toBeGreaterThan(x0);
  });

  it('zwykły skok nie kończy się splatem', () => {
    const world = makeWorld(flatMap());
    chargeAndJump(world, 35, 0);
    expect(runUntilLanded(world)).not.toContain('splat');
  });
});

describe('lód', () => {
  it('po lądowaniu prędkość maleje o 0,1 na klatkę', () => {
    const world = makeWorld(flatMap('ice'));
    chargeAndJump(world, 10, 1);
    runUntilLanded(world);
    const speeds = [world.player.vx];
    run(world, IDLE, 5, (w) => speeds.push(w.player.vx));
    for (let i = 1; i < speeds.length; i++) expect(speeds[i - 1] - speeds[i]).toBeCloseTo(ICE_FRICTION, 5);
  });

  it('chód dodaje 0,2, tarcie odejmuje 0,1 – rozpędzanie o 0,1 na klatkę do 1,5', () => {
    const world = makeWorld(flatMap('ice'));
    const speeds: number[] = [];
    run(world, RIGHT, 20, (w) => speeds.push(w.player.vx));
    expect(speeds[0]).toBeCloseTo(0.2, 5);
    expect(speeds[1]).toBeCloseTo(0.3, 5);
    expect(speeds.at(-1)).toBeCloseTo(WALK_SPEED, 5);
  });
});

describe('śnieg', () => {
  it('nie da się chodzić', () => {
    const world = makeWorld(flatMap('snow'));
    const x0 = world.player.x;
    run(world, RIGHT, 30);
    expect(world.player.x).toBe(x0);
  });

  it('skok o mocy ≤ 0,2 nie startuje', () => {
    const world = makeWorld(flatMap('snow'));
    const events = chargeAndJump(world, 6, 0);
    expect(events).toContain('snowFail');
    expect(events).not.toContain('jump');
    run(world, IDLE, 3);
    expect(world.player.grounded).toBe(true);
  });

  it('skok o mocy między 0,2 a 0,3 jest podbijany do 0,3', () => {
    const world = makeWorld(flatMap('snow'));
    chargeAndJump(world, 7, 0);
    expect(jumpPower(world)).toBe(SNOW_BOOST_POWER);
    expect(world.player.vy).toBe(f32(JUMP * SNOW_BOOST_POWER));
  });
});

describe('wiatr', () => {
  it('przebieg: pełna siła ±0,1, okres ok. 13 s zegara gry', () => {
    expect(windVelocity(0, 0)).toBe(WIND_STRENGTH);
    expect(windVelocity(0, Math.PI / WIND_PHASE_RATE)).toBeCloseTo(-WIND_STRENGTH, 4);
    expect(windVelocity(0, 2)).toBeCloseTo(windVelocity(0, 2 + WIND_PERIOD_SECONDS), 3);
    for (let t = 0; t < 2000; t += 7) expect(Math.abs(windVelocity(t, 0))).toBeLessThanOrEqual(WIND_STRENGTH);
  });

  it('na zwykłym podłożu przesuwa stojącą postać o bieżący podmuch na klatkę', () => {
    const world = makeWorld(flatMap('normal', { wind: true }));
    const x0 = world.player.x;
    run(world, IDLE, 60);
    expect(world.player.x - x0).toBeCloseTo(60 * WIND_STRENGTH, 1);
    expect(world.player.grounded).toBe(true);
  });

  it('na śniegu nie działa', () => {
    const world = makeWorld(flatMap('snow', { wind: true }));
    const x0 = world.player.x;
    run(world, IDLE, 60);
    expect(world.player.x).toBe(x0);
  });

  it('w locie znosi postać, która wystartowała z wietrznego ekranu', () => {
    const world = makeWorld(flatMap('normal', { wind: true }));
    const x0 = world.player.x;
    chargeAndJump(world, 10, 0);
    runUntilLanded(world);
    expect(world.player.x - x0).toBeGreaterThan(15);
  });

  it('nie działa, dopóki postać nie stanie na wietrznym ekranie (zatrzask)', () => {
    const world = createWorld(flatMap('normal', { wind: true }, { x: 231, y: 100 }), 1);
    world.windOffset = 0;
    const x0 = world.player.x;
    runUntilLanded(world);
    expect(world.player.x).toBe(x0);
    run(world, IDLE, 20);
    expect(world.player.x).toBeGreaterThan(x0);
  });
});

describe('kamera', () => {
  it('spadek na niższy ekran przełącza kamerę i zgłasza zdarzenie', () => {
    const map = makeMap([{ blocks: [[0, FLOOR, 480, 32, 'normal']] }, {}], { x: 231, y: -100 });
    const world = createWorld(map, 1);
    expect(world.player.screen).toBe(1);
    const events = runUntilLanded(world);
    expect(events).toContain('fall');
    expect(world.player.screen).toBe(0);
  });
});
