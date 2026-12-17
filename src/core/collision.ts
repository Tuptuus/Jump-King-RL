import { PLAYER_H, PLAYER_W, SCREEN_COLS, SCREEN_H, SCREEN_ROWS, TILE, f32 } from './constants.ts';
import type { MapDef, SlopeCorner } from './types.ts';

export const T_EMPTY = 0;
export const T_SOLID = 1;
export const T_SLOPE_TL = 2;
export const T_SLOPE_TR = 3;
export const T_SLOPE_BL = 4;
export const T_SLOPE_BR = 5;
export const T_ICE = 6;
export const T_SNOW = 7;

export const CI_COLL = 1;
export const CI_BOX = 2;
export const CI_ICE = 4;
export const CI_SNOW = 8;
const CI_FLAGS = 255;
const SLOPE_SHIFT = 8;
const NORMAL_SHIFT = 12;
const FAR = 1 << 30;

export const SLOPE_TILE: Record<SlopeCorner, number> = {
  br: T_SLOPE_TL,
  bl: T_SLOPE_TR,
  tr: T_SLOPE_BL,
  tl: T_SLOPE_BR,
};

function normalize(x: number, y: number): [number, number] {
  const s = f32(f32(x * x) + f32(y * y));
  const inv = f32(1 / f32(Math.sqrt(s)));
  return [f32(x * inv), f32(y * inv)];
}

function tangentOf(n: [number, number]): [number, number] {
  const [tx, ty] = normalize(n[0], n[1]);
  return [ty, -tx];
}

const NORMALS: Record<number, [number, number]> = {
  [T_SLOPE_TL]: normalize(-1, -1),
  [T_SLOPE_TR]: normalize(1, -1),
  [T_SLOPE_BL]: normalize(-1, 1),
  [T_SLOPE_BR]: normalize(1, 1),
};

const TANGENTS: Record<number, [number, number]> = {
  [T_SLOPE_TL]: tangentOf(NORMALS[T_SLOPE_TL]),
  [T_SLOPE_TR]: tangentOf(NORMALS[T_SLOPE_TR]),
  [T_SLOPE_BL]: tangentOf(NORMALS[T_SLOPE_BL]),
  [T_SLOPE_BR]: tangentOf(NORMALS[T_SLOPE_BR]),
};

export function slopeOf(info: number): number {
  return (info >> SLOPE_SHIFT) & 15;
}

export function normalOf(info: number): number {
  return (info >> NORMAL_SHIFT) & 15;
}

export function dotNormal(vx: number, vy: number, code: number): number {
  const n = NORMALS[code];
  if (!n) return 0;
  return f32(f32(vx * n[0]) + f32(vy * n[1]));
}

export function composite(vx: number, vy: number, code: number): [number, number] {
  const t = TANGENTS[code];
  if (!t) return [0, 0];
  const d = f32(f32(vx * t[0]) + f32(vy * t[1]));
  return [f32(d * t[0]), f32(d * t[1])];
}

function offsetY(map: MapDef): number {
  return SCREEN_H * (map.screens - 1);
}

function inSpan(start: number, end: number, p: number): boolean {
  return start > end ? p > end && p < start : p > start && p < end;
}

function tdiv(a: number, b: number): number {
  const q = Math.floor(Math.abs(a) / Math.abs(b));
  return a < 0 !== b < 0 ? -q : q;
}

function linesCross(
  ax0: number,
  ay0: number,
  ax1: number,
  ay1: number,
  bx0: number,
  by0: number,
  bx1: number,
  by1: number,
): boolean {
  if (ax0 > ax1) [ax0, ay0, ax1, ay1] = [ax1, ay1, ax0, ay0];
  if (bx0 > bx1) [bx0, by0, bx1, by1] = [bx1, by1, bx0, by0];
  const av = ax0 === ax1;
  const bv = bx0 === bx1;
  if (av && bv) return false;
  const ak = av ? 0 : tdiv(ay1 - ay0, ax1 - ax0);
  const am = av ? 0 : f32(ay0 - f32(ak * ax0));
  const bk = bv ? 0 : tdiv(by1 - by0, bx1 - bx0);
  const bm = bv ? 0 : f32(by0 - f32(bk * bx0));
  if (av || bv) {
    const [nx0, nx1, nk, nm] = av ? [bx0, bx1, bk, bm] : [ax0, ax1, ak, am];
    const [vx, vy0, vy1] = av ? [ax0, ay0, ay1] : [bx0, by0, by1];
    if (!inSpan(nx0, nx1, vx)) return false;
    return inSpan(vy0, vy1, f32(f32(nk * vx) + nm));
  }
  if (ak === bk) return false;
  const xx = f32(f32(bm - am) / f32(ak - bk));
  return inSpan(ax0, ax1, xx) && inSpan(bx0, bx1, xx);
}

function rectContains(hx: number, hy: number, px: number, py: number): boolean {
  return hx <= px && px < hx + PLAYER_W && hy <= py && py < hy + PLAYER_H;
}

function edgeHitsBox(x0: number, y0: number, x1: number, y1: number, hx: number, hy: number): boolean {
  const r = hx + PLAYER_W;
  const b = hy + PLAYER_H;
  return (
    linesCross(x0, y0, x1, y1, hx, hy, r, hy) ||
    linesCross(x0, y0, x1, y1, r, hy, r, b) ||
    linesCross(x0, y0, x1, y1, r, b, hx, b) ||
    linesCross(x0, y0, x1, y1, hx, b, hx, hy)
  );
}

function slopeHits(code: number, cx: number, cy: number, hx: number, hy: number): boolean {
  if (!(cx < hx + PLAYER_W && hx < cx + TILE && cy < hy + PLAYER_H && hy < cy + TILE)) return false;
  let px: number, py: number, qx: number, qy: number, rx: number, ry: number;
  if (code === T_SLOPE_TL) [px, py, qx, qy, rx, ry] = [cx + 8, cy, cx + 8, cy + 8, cx, cy + 8];
  else if (code === T_SLOPE_TR) [px, py, qx, qy, rx, ry] = [cx, cy, cx + 8, cy + 8, cx, cy + 8];
  else [px, py, qx, qy, rx, ry] = [cx, cy, cx + 8, cy, cx, cy + 8];
  if (edgeHitsBox(px, py, qx, qy, hx, hy)) return true;
  if (edgeHitsBox(qx, qy, rx, ry, hx, hy)) return true;
  if (edgeHitsBox(rx, ry, px, py, hx, hy)) return true;
  return (
    rectContains(hx, hy, px, py) ||
    rectContains(hx, hy, qx, qy) ||
    rectContains(hx, hy, tdiv(px + qx, 2), tdiv(py + qy, 2)) ||
    rectContains(hx, hy, rx, ry) ||
    rectContains(hx, hy, tdiv(qx + rx, 2), tdiv(qy + ry, 2)) ||
    rectContains(hx, hy, tdiv(rx + px, 2), tdiv(ry + py, 2))
  );
}

function tryRows(map: MapDef, ra: number, rb: number, hx: number, hy: number, floorBelow: boolean): number {
  const nrows = map.screens * SCREEN_ROWS;
  const offy = offsetY(map);
  const gy = hy + offy;
  const r0 = Math.max(Math.floor(gy / TILE), ra);
  const r1 = Math.min(Math.floor((gy + PLAYER_H - 1) / TILE), rb);
  const c0 = Math.max(Math.floor(hx / TILE), 0);
  const c1 = Math.min(Math.floor((hx + PLAYER_W - 1) / TILE), SCREEN_COLS - 1);
  const centre = hx + Math.floor(PLAYER_W / 2);
  let flags = 0;
  let closest = -1;
  let closestSlope = 0;
  let boxRow = FAR;
  let slopeRow = FAR;
  let upperSlope = 0;
  for (let r = r0; r <= r1; r++) {
    if (r < 0) continue;
    if (r >= nrows) {
      if (floorBelow) {
        flags |= CI_COLL | CI_BOX;
        if (r < boxRow) boxRow = r;
      }
      continue;
    }
    const cy = r * TILE - offy;
    for (let c = c0; c <= c1; c++) {
      const t = map.tiles[r * SCREEN_COLS + c];
      if (t === T_EMPTY) continue;
      if (t === T_SOLID || t === T_ICE || t === T_SNOW) {
        flags |= CI_COLL | CI_BOX;
        if (t === T_ICE) flags |= CI_ICE;
        else if (t === T_SNOW) flags |= CI_SNOW;
        if (r < boxRow) boxRow = r;
      } else if (slopeHits(t, c * TILE, cy, hx, hy)) {
        flags |= CI_COLL;
        if (r < slopeRow) {
          slopeRow = r;
          upperSlope = t;
        }
        const dist = Math.abs(c * TILE + 4 - centre);
        if (closest < 0 || dist <= closest) {
          closest = dist;
          closestSlope = t;
        }
      }
    }
  }
  let slope = closestSlope;
  if (boxRow < FAR && upperSlope !== 0 && boxRow <= slopeRow && (upperSlope === T_SLOPE_TL || upperSlope === T_SLOPE_TR)) {
    slope = 0;
  }
  return flags | (slope << SLOPE_SHIFT) | (closestSlope << NORMAL_SHIFT);
}

function screenInfos(map: MapDef, cam: number, hx: number, hy: number): [number, number, number] {
  const nscr = map.screens;
  const gy = hy + offsetY(map);
  const r0 = Math.floor(gy / TILE);
  const r1 = Math.floor((gy + PLAYER_H - 1) / TILE);
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const scr = cam - 1 + k;
    if (scr < 0 || scr >= nscr) continue;
    const ra = (nscr - 1 - scr) * SCREEN_ROWS;
    const rb = scr === 0 ? FAR : ra + SCREEN_ROWS - 1;
    if (r1 < ra || r0 > rb) continue;
    out[k] = tryRows(map, ra, rb, hx, hy, scr === 0);
  }
  return out;
}

function merge(map: MapDef, cam: number, below: number, here: number, above: number): number {
  let hit = (here & CI_COLL) !== 0;
  let agg = here;
  for (let k = 0; k < 2; k++) {
    const i = k === 0 ? cam - 1 : cam + 1;
    if (i < 0 || i >= map.screens) continue;
    const info = k === 0 ? below : above;
    if ((info & CI_COLL) === 0) continue;
    if (!hit) {
      agg = info | (here & CI_FLAGS);
    } else {
      agg |= info & CI_FLAGS;
      const st = slopeOf(info);
      if (st !== 0) agg = (agg & ~(15 << SLOPE_SHIFT)) | (st << SLOPE_SHIFT);
    }
    hit = true;
  }
  return agg;
}

export function checkCollision(map: MapDef, cam: number, hx: number, hy: number): number {
  const [below, here, above] = screenInfos(map, cam, hx, hy);
  return merge(map, cam, below, here, above);
}
