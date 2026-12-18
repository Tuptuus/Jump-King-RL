import { PLAYER_H, PLAYER_W, SCREEN_H, SCREEN_W, SNOW_MIN_POWER, WIND_STRENGTH } from '../core/constants.ts';
import type { MapDef, Platform, PlayerMode, Point, SurfaceType, World } from '../core/types.ts';
import { chargeRatio, heightOf, screenTop } from '../core/world.ts';

export interface RenderView {
  showHitbox: boolean;
  prediction: Point[];
  lastPath: Point[];
  status: string;
}

export interface Figure {
  x: number;
  y: number;
  w: number;
  h: number;
  mode: PlayerMode;
  facing: number;
  charging: boolean;
  surface: SurfaceType | null;
}

export interface Ghost {
  x: number;
  y: number;
  mode: PlayerMode;
  facing: number;
  charge: number;
  color: string;
  alpha: number;
  outline: boolean;
}

export interface Scene {
  map: MapDef;
  cam: number;
  tick: number;
  wind: number;
  ghosts: Ghost[];
  hud: string;
  status: string;
}

export interface Renderer {
  resize(): void;
  draw(world: World, view: RenderView): void;
  drawScene(scene: Scene): void;
  toWorld(clientX: number, clientY: number): Point;
}

interface WindParticle {
  x: number;
  y: number;
  speed: number;
  length: number;
}

const VIEW_W = SCREEN_W;
const VIEW_H = SCREEN_H;
const WIND_PARTICLES = 80;
const WIND_PARTICLE_SPEED = 7;

const SURFACE_COLORS: Record<SurfaceType, { fill: string; edge: string }> = {
  normal: { fill: '#6f6253', edge: '#9a8a74' },
  ice: { fill: '#7fc8e8', edge: '#d4f2ff' },
  snow: { fill: '#e8edf3', edge: '#ffffff' },
};

export function createRenderer(canvas: HTMLCanvasElement, container: HTMLElement): Renderer {
  const ctx = canvas.getContext('2d')!;
  let pixelScale = 1;
  let lastCamY = 0;
  let lastTick = 0;
  const particles: WindParticle[] = Array.from({ length: WIND_PARTICLES }, () => ({
    x: Math.random() * VIEW_W,
    y: Math.random() * VIEW_H,
    speed: 0.6 + Math.random() * 0.8,
    length: 4 + Math.random() * 10,
  }));

  function resize(): void {
    const fit = Math.min(container.clientWidth / VIEW_W, container.clientHeight / VIEW_H);
    const scale = fit >= 1 ? Math.floor(fit) : Math.max(fit, 0.25);
    const dpr = window.devicePixelRatio || 1;
    pixelScale = scale * dpr;
    canvas.style.width = `${VIEW_W * scale}px`;
    canvas.style.height = `${VIEW_H * scale}px`;
    canvas.width = Math.round(VIEW_W * pixelScale);
    canvas.height = Math.round(VIEW_H * pixelScale);
  }

  function beginScreen(map: MapDef, cam: number, wind: number, goalLit: boolean): number {
    const camY = screenTop(cam);
    lastCamY = camY;
    ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = `hsl(${225 - cam * 18}, 28%, ${13 + (cam % 5) * 2}%)`;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    ctx.save();
    ctx.translate(0, -camY);

    if (map.wind[cam]) {
      ctx.fillStyle = `rgba(140, 180, 255, ${0.04 + 0.08 * Math.abs(wind / WIND_STRENGTH)})`;
      ctx.fillRect(0, camY, VIEW_W, VIEW_H);
    }

    if (map.ending && map.ending.screen === cam) {
      ctx.fillStyle = goalLit ? 'rgba(255, 215, 90, 0.3)' : 'rgba(255, 215, 90, 0.1)';
      ctx.fillRect(map.ending.x, camY, VIEW_W - map.ending.x, VIEW_H);
    }

    for (const plat of map.platforms[cam] ?? []) {
      const c = SURFACE_COLORS[plat.surface];
      if (plat.slope) {
        drawSlope(plat, c.fill);
        continue;
      }
      ctx.fillStyle = c.fill;
      ctx.fillRect(plat.x, plat.y, plat.w, plat.h);
      ctx.fillStyle = c.edge;
      ctx.fillRect(plat.x, plat.y, plat.w, 2);
    }
    return camY;
  }

  function drawScene(scene: Scene): void {
    const { map, cam } = scene;
    const camY = beginScreen(map, cam, scene.wind, false);
    const top = camY - PLAYER_H;
    const bottom = camY + VIEW_H;
    for (const g of scene.ghosts) {
      if (g.y < top || g.y > bottom) continue;
      const figure: Figure = {
        x: g.x,
        y: g.y,
        w: PLAYER_W,
        h: PLAYER_H,
        mode: g.mode,
        facing: g.facing,
        charging: g.charge > 0,
        surface: null,
      };
      ctx.globalAlpha = g.alpha;
      drawPlayer(figure, g.charge, g.color);
      if (g.outline) {
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.strokeRect(g.x - 1.5, g.y - 4.5, PLAYER_W + 3, PLAYER_H + 6);
      }
    }
    ctx.globalAlpha = 1;
    if (map.wind[cam]) drawWind(scene.tick, scene.wind, camY);
    else lastTick = scene.tick;
    ctx.restore();
    drawTopBar(scene.hud, scene.status);
    if (map.wind.some(Boolean)) drawWindGauge(scene.wind);
  }

  function draw(world: World, view: RenderView): void {
    const map = world.map;
    const p = world.player;
    const cam = p.screen;
    const camY = beginScreen(map, cam, world.wind, world.reachedGoal);
    const windy = map.wind[cam] ?? false;

    if (view.lastPath.length > 1) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(view.lastPath[0].x, view.lastPath[0].y);
      for (const pt of view.lastPath) ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
    }

    ctx.fillStyle = '#ffe066';
    view.prediction.forEach((pt, i) => {
      if (i % 2 === 0 || i === view.prediction.length - 1) ctx.fillRect(pt.x - 1, pt.y - 1, 2, 2);
    });

    drawPlayer(p, chargeRatio(world));
    if (windy) drawWind(world.tick, world.wind, camY);
    else lastTick = world.tick;

    if (view.showHitbox) {
      ctx.strokeStyle = '#00ff88';
      ctx.lineWidth = 1 / pixelScale;
      ctx.strokeRect(Math.trunc(p.x), Math.trunc(p.y), p.w, p.h);
    }

    ctx.restore();
    drawHud(world, cam + 1, map.screens, view.status);
  }

  function drawWind(tick: number, wind: number, camY: number): void {
    const ticks = Math.min(Math.max(tick - lastTick, 0), 10);
    lastTick = tick;
    const strength = wind / WIND_STRENGTH;
    const dir = Math.sign(strength);
    const mag = Math.abs(strength);

    for (const pt of particles) {
      pt.x += strength * pt.speed * WIND_PARTICLE_SPEED * ticks;
      pt.y += 0.15 * pt.speed * ticks;
      const span = VIEW_W + 2 * pt.length;
      if (pt.x > VIEW_W + pt.length || pt.x < -pt.length) {
        pt.x -= Math.sign(pt.x) * span;
        pt.y = Math.random() * VIEW_H;
      }
      if (pt.y > VIEW_H) pt.y -= VIEW_H;
    }

    ctx.strokeStyle = `rgba(220, 235, 255, ${0.12 + 0.45 * mag})`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const pt of particles) {
      const len = 1 + pt.length * mag;
      const y = Math.round(camY + pt.y) + 0.5;
      ctx.moveTo(pt.x, y);
      ctx.lineTo(pt.x - dir * len, y);
    }
    ctx.stroke();
  }

  function toWorld(clientX: number, clientY: number): Point {
    const r = canvas.getBoundingClientRect();
    return {
      x: ((clientX - r.left) / r.width) * VIEW_W,
      y: ((clientY - r.top) / r.height) * VIEW_H + lastCamY,
    };
  }

  function drawSlope(plat: Platform, fill: string): void {
    const { x, y, w, h } = plat;
    const corners: Record<NonNullable<Platform['slope']>, [number, number][]> = {
      bl: [[x, y], [x, y + h], [x + w, y + h]],
      br: [[x + w, y], [x + w, y + h], [x, y + h]],
      tl: [[x, y], [x + w, y], [x, y + h]],
      tr: [[x, y], [x + w, y], [x + w, y + h]],
    };
    const points = corners[plat.slope!];
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (const [px, py] of points.slice(1)) ctx.lineTo(px, py);
    ctx.closePath();
    ctx.fill();
  }

  function drawPlayer(p: Figure, charge: number, color?: string): void {
    const x = Math.trunc(p.x);
    const squash = Math.round(charge * 5) + (p.mode === 'splat' ? 8 : 0);
    const y = Math.trunc(p.y) + squash;
    const h = p.h - squash;

    ctx.fillStyle = color ?? (p.mode === 'splat' ? '#8c3b31' : '#d9503f');
    ctx.fillRect(x, y, p.w, h);
    ctx.fillStyle = '#f2c14e';
    ctx.fillRect(x + 3, y - 3, p.w - 6, 3);
    ctx.fillStyle = '#ffffff';
    const eyeX = p.facing > 0 ? x + p.w - 6 : x + 2;
    ctx.fillRect(eyeX, y + Math.min(6, h - 5), 4, 4);

    if (p.charging) {
      const barW = p.w + 8;
      const barX = x - 4;
      const barY = Math.trunc(p.y) - 10;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
      ctx.fillRect(barX, barY, barW, 4);
      ctx.fillStyle = `hsl(${120 - charge * 120}, 80%, 55%)`;
      ctx.fillRect(barX, barY, barW * charge, 4);
      if (p.surface === 'snow') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(barX + Math.round(barW * SNOW_MIN_POWER), barY - 1, 1, 6);
      }
    }
  }

  function drawTopBar(text: string, status: string): void {
    ctx.font = '10px ui-monospace, monospace';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fillRect(0, 0, VIEW_W, 16);
    ctx.fillStyle = '#e6e9ef';
    ctx.fillText(text, 4, 3);
    if (status) {
      ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
      const w = ctx.measureText(status).width + 10;
      ctx.fillRect((VIEW_W - w) / 2, 22, w, 15);
      ctx.fillStyle = '#ffd166';
      ctx.fillText(status, (VIEW_W - w) / 2 + 5, 25);
    }
  }

  function drawWindGauge(wind: number): void {
    const s = wind / WIND_STRENGTH;
    const cx = VIEW_W - 50;
    const cy = 8;
    ctx.fillStyle = '#e6e9ef';
    ctx.fillText('wiatr', cx - 44, 3);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
    ctx.lineWidth = 1;
    ctx.strokeRect(cx - 30, cy - 4, 60, 8);
    if (s === 0) return;
    const len = s * 28;
    ctx.fillStyle = '#9cc4ff';
    ctx.fillRect(Math.min(cx, cx + len), cy - 2, Math.abs(len), 4);
    const tip = cx + len;
    const dir = Math.sign(len);
    ctx.beginPath();
    ctx.moveTo(tip + dir * 4, cy);
    ctx.lineTo(tip, cy - 4);
    ctx.lineTo(tip, cy + 4);
    ctx.closePath();
    ctx.fill();
  }

  function drawHud(world: World, screen: number, screens: number, status: string): void {
    const best = Math.round(world.maxHeight);
    drawTopBar(`ekran ${screen}/${screens}   wys. ${heightOf(world)}   maks. ${best}`, status);
    if (world.map.wind.some(Boolean)) drawWindGauge(world.wind);

    if (world.reachedGoal) {
      ctx.font = 'bold 20px ui-monospace, monospace';
      ctx.fillStyle = '#f2c14e';
      const text = 'META!';
      ctx.fillText(text, (VIEW_W - ctx.measureText(text).width) / 2, VIEW_H / 2 - 10);
    }
  }

  resize();
  return { resize, draw, drawScene, toWorld };
}
