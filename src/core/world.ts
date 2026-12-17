import { CI_BOX, CI_COLL, CI_ICE, CI_SNOW, checkCollision, composite, dotNormal, normalOf, slopeOf } from './collision.ts';
import {
  AIR_CHARGE_LIMIT,
  BOUNCE,
  CAP_LEFT,
  CAP_RIGHT,
  DT,
  GRAVITY,
  ICE_FRICTION,
  ICE_WALK_ACCEL,
  JUMP,
  JUMP_TIME,
  MAX_FALL,
  PLAYER_H,
  PLAYER_W,
  SCREEN_H,
  SNOW_BOOST_POWER,
  SNOW_MIN_POWER,
  SPEED,
  SPLAT_TIME,
  TILE,
  WALK_SPEED,
  WIND_PERIOD_SECONDS,
  f32,
} from './constants.ts';
import { createRng, nextFloat } from './rng.ts';
import type { Inputs, MapDef, MoveInput, PlayerMode, PlayerState, Point, World, WorldEventType } from './types.ts';
import { windVelocity } from './wind.ts';

const MAX_PIXEL_STEPS = 4096;
const REST_SPEED = 0.01;
const NO_INPUT: Inputs = { move: 0, jump: 0 };

export function createWorld(map: MapDef, seed: number): World {
  const rng = createRng(seed);
  const windOffset = nextFloat(rng) * WIND_PERIOD_SECONDS;
  const player = createPlayer(map, map.start.x, map.start.y);
  const world: World = {
    tick: 0,
    map,
    seed,
    rng,
    player,
    windOffset,
    wind: windVelocity(0, windOffset),
    maxHeight: 0,
    reachedGoal: false,
    events: [],
  };
  world.maxHeight = heightOf(world);
  return world;
}

function cloneWorld(world: World): World {
  const player = { ...world.player, directions: [...world.player.directions] };
  return { ...world, rng: { ...world.rng }, player, events: [] };
}

export function stepWorld(world: World, inputs: Inputs): void {
  const p = world.player;
  const map = world.map;
  world.events = [];
  world.wind = windVelocity(world.tick, world.windOffset);
  if (world.reachedGoal) {
    world.tick++;
    return;
  }
  if (map.ending && reachesEnding(world)) {
    world.reachedGoal = true;
    emit(world, 'goal');
    world.tick++;
    return;
  }

  const d = inputs.move;
  const jump = inputs.jump === 1;
  const prevCam = p.screen;
  let { x, y, vx, vy, lvx, lvy } = p;
  let onGround = p.grounded;
  let knocked = p.knocked;
  let onIce = p.onIce;
  let onSnow = p.onSnow;
  let cam = p.screen;
  let touchedSlope = false;

  const windy = map.wind[cam] ?? false;
  if (!windy) p.windLatch = false;
  else if (onGround || p.lastScreen > cam) p.windLatch = true;
  if (!onSnow && p.windLatch && windy) vx = f32(vx + world.wind);
  p.lastScreen = cam;
  lvx = vx;
  lvy = vy;

  if (checkCollision(map, cam, trunc(x), trunc(y)) & CI_COLL) {
    x = f32(x + vx);
    y = f32(y + vy);
  } else {
    x = f32(x + vx);
    if (x < CAP_LEFT) x = CAP_LEFT;
    if (x > CAP_RIGHT) x = CAP_RIGHT;

    let touchedXSlope = false;
    let info = checkCollision(map, cam, trunc(x), trunc(y));
    if (info & CI_COLL) {
      x = trunc(x);
      const step = vx > 0 ? 1 : -1;
      let next = info;
      for (let i = 0; i < MAX_PIXEL_STEPS; i++) {
        info = next;
        x -= step;
        next = checkCollision(map, cam, trunc(x), trunc(y));
        if (!(next & CI_COLL)) break;
      }
      if (slopeOf(info) === 0) {
        vx = f32(vx * -BOUNCE);
        knocked = true;
        emit(world, 'bounce', step);
      } else {
        touchedXSlope = true;
        touchedSlope = true;
        if (onGround && Math.abs(vx) <= WALK_SPEED && vy > 0) vx = 0;
        else if (dotNormal(lvx, lvy, normalOf(info)) < 0) [vx, vy] = composite(vx, vy, normalOf(info));
      }
    }

    if (onGround && vy > 0) y = f32(y + 1);
    y = f32(y + vy);

    const stepY = vy > 0 ? 1 : -1;
    let touchY = false;
    onSnow = false;
    info = checkCollision(map, cam, trunc(x), trunc(y));
    if (info & CI_COLL) {
      touchY = true;
      onIce = (info & CI_ICE) !== 0;
      y = trunc(y);
      let next = info;
      for (let i = 0; i < MAX_PIXEL_STEPS; i++) {
        info = next;
        y -= stepY;
        next = checkCollision(map, cam, trunc(x), trunc(y));
        if (!(next & CI_COLL)) break;
      }
      const slope = slopeOf(info);
      const normal = normalOf(info);
      if (stepY > 0) {
        let sloped = slope !== 0;
        onGround = true;
        if (sloped) {
          onGround = false;
          if (dotNormal(lvx, lvy, normal) < 0) {
            [vx, vy] = composite(vx, vy, normal);
            knocked = true;
            touchedSlope = true;
          } else {
            sloped = false;
          }
        }
        if (!sloped) {
          knocked = false;
          if (info & CI_SNOW) onSnow = true;
        }
      } else {
        emit(world, 'headHit');
        if (slope === 0) {
          vx = f32(vx * BOUNCE);
        } else if (dotNormal(lvx, lvy, normal) < 0) {
          vy = composite(vx, vy, normal)[1];
          vx = f32(vx * BOUNCE);
        }
      }
      if (slope === 0 || vy <= 0 || onGround) vy = 0;
    } else {
      onGround = false;
      onIce = false;
    }

    vy = f32(vy + GRAVITY);
    if (vy > MAX_FALL) vy = MAX_FALL;
    if (onIce) vx = moveTowards(vx, 0, ICE_FRICTION);

    if (touchedXSlope && !touchY && stepY > 0 && !knocked) {
      vx = f32(vx * -BOUNCE);
      knocked = true;
    }
  }
  if (touchedSlope) emit(world, 'slope');

  if (jump && !p.jumpHeld) p.canJump = true;
  if (!jump) p.canJump = false;
  p.jumpHeld = jump;
  const ground = onGround;
  const consecutive = p.wasGrounded;
  let runJump = false;

  if (ground) {
    let fail: 'running' | 'success' | 'failure' = 'failure';
    if (p.splat) {
      if (!consecutive) {
        if (!onIce) vx = 0;
        emit(world, 'splat');
        p.splatTime = 0;
      }
      fail = 'running';
    } else if (lvy === MAX_FALL) {
      p.splat = true;
      p.splatTime = 0;
      p.splatDone = false;
      p.charging = false;
      p.charge = 0;
      if (!onIce) vx = 0;
      emit(world, 'splat');
      fail = 'running';
    }
    if (fail === 'running') {
      if (!onIce) vx = 0;
      if (!p.splatDone && onGround) {
        p.splatTime = f32(p.splatTime + DT);
        if (p.splatTime >= SPLAT_TIME) p.splatDone = true;
      }
      if (p.splatDone && (jump || d !== 0)) {
        p.splat = false;
        p.splatTime = 0;
        p.splatDone = false;
        fail = 'success';
        emit(world, 'getUp');
      }
    }
    if (fail === 'failure') runJump = true;
  } else if (p.airStage === 0) {
    if (p.charging) {
      p.airCharge = f32(p.airCharge + DT);
      if (p.airCharge >= AIR_CHARGE_LIMIT) p.airStage = 1;
      runJump = true;
    } else {
      p.airStage = 1;
    }
  } else if (p.charging) {
    p.charging = false;
    p.charge = 0;
  }

  let jumpState: 'running' | 'success' | 'failure' = 'failure';
  if (runJump) {
    if (!p.charging) {
      p.charge = 0;
      p.directions = [0, 0, 0, 0];
    }
    p.directions = [d, p.directions[0], p.directions[1], p.directions[2]];
    let go = true;
    if (p.charge === 0) {
      go = p.canJump;
      p.canJump = false;
    }
    if (!go) {
      p.charging = false;
    } else {
      if (p.charge === 0 && jump && !onIce) vx = 0;
      if (!onIce && onGround) vx = 0;
      p.charge = f32(p.charge + DT);
      if (p.charge >= JUMP_TIME || !jump) {
        let power = Math.min(f32(p.charge / JUMP_TIME), 1);
        const direction = d !== 0 ? d : (p.directions.find((dir) => dir !== 0) ?? 0);
        p.charging = false;
        jumpState = 'success';
        let doJump = true;
        if (onSnow && power < SNOW_BOOST_POWER) {
          if (!(power > SNOW_MIN_POWER)) doJump = false;
          else power = SNOW_BOOST_POWER;
        }
        if (doJump) {
          vy = f32(JUMP * power);
          vx = f32(vx + f32(direction * SPEED));
          if (vx < -SPEED) vx = -SPEED;
          if (vx > SPEED) vx = SPEED;
          if (direction !== 0) p.facing = direction;
          p.charge = 0;
          p.directions = [0, 0, 0, 0];
          emit(world, 'jump', power);
        } else {
          emit(world, 'snowFail', power);
        }
      } else {
        jumpState = 'running';
        p.charging = true;
      }
    }
  }
  if (ground && runJump && jumpState === 'failure') {
    const target = f32(d * WALK_SPEED);
    if (onSnow) {
      vx = 0;
    } else if (onIce) {
      if (target !== 0 && (Math.sign(target) !== Math.sign(vx) || Math.abs(target) > Math.abs(vx))) {
        vx = moveTowards(vx, target, ICE_WALK_ACCEL);
      }
    } else {
      vx = target;
    }
    if (d !== 0) p.facing = d;
  }
  if (ground) {
    p.airStage = 0;
    p.airCharge = 0;
  }
  p.wasGrounded = ground;

  const cameraTarget = -Math.floor(f32((trunc(y) + PLAYER_H / 2) / SCREEN_H));
  if (cameraTarget !== cam) {
    if (onGround) cam = clampScreen(map, cameraTarget);
    else if (vy !== 0 && Math.sign(cameraTarget - cam) === Math.sign(-vy) && !(vy < 0 && Math.abs(vy) < 3)) {
      cam = clampScreen(map, cameraTarget);
    }
  }
  if (cam < prevCam) emit(world, 'fall', prevCam - cam);

  if (onGround) {
    if (p.airTicks > 0) emit(world, 'land', lvy);
    p.airTicks = 0;
  } else {
    p.airTicks++;
  }

  Object.assign(p, { x, y, vx, vy, lvx, lvy, knocked, onIce, onSnow, screen: cam, grounded: onGround });
  p.surface = onGround ? (onSnow ? 'snow' : onIce ? 'ice' : 'normal') : null;
  p.mode = resolveMode(p, d, touchedSlope);
  world.tick++;
  const height = heightOf(world);
  if (height > world.maxHeight) world.maxHeight = height;
}

export function chargeRatio(world: World): number {
  const p = world.player;
  return p.charging ? Math.min(p.charge / JUMP_TIME, 1) : 0;
}

export function heightOf(world: World): number {
  return SCREEN_H - (trunc(world.player.y) + PLAYER_H);
}

export function screenOf(world: World): number {
  return world.player.screen + 1;
}

export function screenTop(screen: number): number {
  return -SCREEN_H * screen;
}

export function predictJump(world: World, move: MoveInput, maxFrames = 300): Point[] {
  if (!world.player.charging || !world.player.grounded) return [];
  const sim = cloneWorld(world);
  stepWorld(sim, { move, jump: 0 });
  if (!sim.events.some((e) => e.type === 'jump')) return [];
  const points: Point[] = [centerOf(sim.player)];
  for (let i = 0; i < maxFrames; i++) {
    stepWorld(sim, NO_INPUT);
    points.push(centerOf(sim.player));
    if (sim.player.grounded || sim.reachedGoal) break;
  }
  return points;
}

function collides(map: MapDef, cam: number, x: number, y: number): boolean {
  return (checkCollision(map, cam, trunc(x), trunc(y)) & CI_COLL) !== 0;
}

export function placePlayer(world: World, centerX: number, foot: number): boolean {
  const map = world.map;
  const x = Math.round(centerX - PLAYER_W / 2);
  const y = Math.round(foot) - PLAYER_H;
  const cam = cameraScreen(map, y);
  if (x < CAP_LEFT || x > CAP_RIGHT || collides(map, cam, x, y)) return false;
  const p = createPlayer(map, x, y);
  p.facing = world.player.facing;
  p.jumpHeld = true;
  const info = checkCollision(map, cam, x, y + 1);
  if ((info & CI_COLL) && slopeOf(info) === 0) {
    Object.assign(p, {
      grounded: true,
      wasGrounded: true,
      vy: GRAVITY,
      onIce: (info & CI_ICE) !== 0,
      onSnow: (info & CI_SNOW) !== 0,
      mode: 'idle' satisfies PlayerMode,
    });
    p.surface = p.onSnow ? 'snow' : p.onIce ? 'ice' : 'normal';
  }
  world.player = p;
  world.reachedGoal = false;
  return true;
}

export function standingSpot(world: World, screen: number): Point | null {
  const map = world.map;
  if (screen < 1 || screen > map.screens) return null;
  const cam = screen - 1;
  const top = screenTop(cam);
  for (let foot = top + SCREEN_H; foot >= top + PLAYER_H + TILE; foot -= TILE) {
    for (let offset = 0; offset <= 240; offset += 4) {
      for (const cx of offset === 0 ? [240] : [240 - offset, 240 + offset]) {
        const x = cx - PLAYER_W / 2;
        const y = foot - PLAYER_H;
        if (collides(map, cam, x, y)) continue;
        const info = checkCollision(map, cam, x, y + 1);
        if ((info & CI_BOX) && slopeOf(info) === 0) return { x: cx, y: foot };
      }
    }
  }
  return null;
}

function createPlayer(map: MapDef, x: number, y: number): PlayerState {
  const screen = cameraScreen(map, y);
  return {
    x,
    y,
    vx: 0,
    vy: 0.26,
    lvx: 0,
    lvy: 0,
    w: PLAYER_W,
    h: PLAYER_H,
    grounded: false,
    knocked: false,
    onIce: false,
    onSnow: false,
    surface: null,
    screen,
    lastScreen: screen,
    windLatch: false,
    jumpHeld: false,
    canJump: false,
    charging: false,
    charge: 0,
    airCharge: 0,
    airStage: 0,
    directions: [0, 0, 0, 0],
    wasGrounded: false,
    splat: false,
    splatTime: 0,
    splatDone: false,
    airTicks: 0,
    facing: 1,
    mode: 'air',
  };
}

export function reachesEnding(world: World): boolean {
  const p = world.player;
  const ending = world.map.ending;
  if (!ending || !p.grounded || p.screen !== ending.screen) return false;
  return trunc(p.x) + PLAYER_W / 2 >= ending.x;
}

function cameraScreen(map: MapDef, y: number): number {
  return clampScreen(map, -Math.floor((trunc(y) + PLAYER_H / 2) / SCREEN_H));
}

function clampScreen(map: MapDef, screen: number): number {
  let cam = Math.min(screen, map.screens - 1);
  if (map.ending && cam === map.ending.screen + 1) cam--;
  return Math.max(cam, 0);
}

function resolveMode(p: PlayerState, move: MoveInput, onSlope: boolean): PlayerMode {
  if (p.splat) return 'splat';
  if (p.charging) return 'charge';
  if (!p.grounded) return onSlope ? 'slope' : 'air';
  if (p.onIce && Math.abs(p.vx) >= REST_SPEED && Math.sign(p.vx) !== move) return 'slide';
  return move !== 0 && Math.abs(p.vx) >= REST_SPEED ? 'walk' : 'idle';
}

function moveTowards(current: number, target: number, step: number): number {
  const diff = Math.min(Math.max(f32(target - current), -step), step);
  return f32(current + diff);
}

function trunc(v: number): number {
  return Math.trunc(v);
}

function centerOf(p: PlayerState): Point {
  return { x: trunc(p.x) + p.w / 2, y: trunc(p.y) + p.h / 2 };
}

function emit(world: World, type: WorldEventType, value?: number): void {
  world.events.push({ type, tick: world.tick, value });
}
