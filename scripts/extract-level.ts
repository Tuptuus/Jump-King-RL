import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serializeLevel } from '../src/core/level.ts';
import type { GameLevel, LevelBlock, LevelScreen, LevelSlope, SlopeCorner, SurfaceType } from '../src/core/types.ts';

const TILE = 8;
const COLS = 60;
const ROWS = 45;
const GRID = 13;
const LAST_SCREEN = 43;
const OUT = new URL('../src/maps/jumpking.json', import.meta.url);

type Kind = SurfaceType | 'slope' | 'wind' | 'fake' | 'teleport';

interface Cell {
  kind: Kind;
  arg: number;
}

interface Texture {
  width: number;
  height: number;
  data: Uint8Array;
}

const SURFACES: ReadonlySet<Kind> = new Set<Kind>(['normal', 'ice', 'snow']);
const SLOPE_EDGE: ReadonlySet<Kind> = new Set<Kind>(['normal', 'ice', 'snow', 'fake', 'slope']);

const content = process.argv[2];
if (!content) {
  console.error('Użycie: npm run extract-level -- "<folder Content z Jump Kinga>"');
  process.exit(1);
}

const level = readTexture(join(content, 'level.xnb'));
if (level.width !== COLS * GRID || level.height !== ROWS * GRID) {
  throw new Error(`Nieoczekiwany rozmiar level.xnb: ${level.width}×${level.height}`);
}

const unknown = new Map<string, number>();
const ambiguous: string[] = [];

function readTexture(path: string): Texture {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 3) !== 'XNB') throw new Error(`${path} nie jest plikiem XNB`);
  if (b[5] & 0xc0) throw new Error(`${path} jest skompresowany`);
  for (let off = 10; off + 20 <= b.length; off++) {
    const width = b.readInt32LE(off + 4);
    const height = b.readInt32LE(off + 8);
    const mips = b.readInt32LE(off + 12);
    const size = b.readInt32LE(off + 16);
    if (width > 0 && height > 0 && mips === 1 && size === width * height * 4 && off + 20 + size === b.length) {
      return { width, height, data: b.subarray(off + 20) };
    }
  }
  throw new Error(`Nie rozpoznano tekstury w ${path}`);
}

function classify(r: number, g: number, b: number, a: number): Cell | null {
  if (a === 0) return null;
  const key = `${r},${g},${b}`;
  switch (key) {
    case '0,0,0':
      return { kind: 'normal', arg: 0 };
    case '0,255,255':
      return { kind: 'ice', arg: 0 };
    case '255,255,0':
      return { kind: 'snow', arg: 0 };
    case '255,0,0':
      return { kind: 'slope', arg: 0 };
    case '128,128,128':
      return { kind: 'fake', arg: 0 };
    case '0,255,0':
      return { kind: 'wind', arg: 0 };
  }
  if (g === 0 && b === 255 && r > 0) return { kind: 'teleport', arg: r };
  unknown.set(key, (unknown.get(key) ?? 0) + 1);
  return null;
}

function cellAt(screen: number, x: number, y: number): Cell | null {
  let s = screen;
  let row = y;
  while (row < 0) {
    s++;
    row += ROWS;
  }
  while (row >= ROWS) {
    s--;
    row -= ROWS;
  }
  if (x < 0 || x >= COLS) return { kind: 'normal', arg: 0 };
  if (s < 1 || s > LAST_SCREEN) return null;
  const i = s - 1;
  const px = Math.floor(i / GRID) * COLS + x;
  const py = (i % GRID) * ROWS + row;
  const o = (py * level.width + px) * 4;
  const d = level.data;
  return classify(d[o], d[o + 1], d[o + 2], d[o + 3]);
}

function isEdge(screen: number, x: number, y: number): boolean {
  const cell = cellAt(screen, x, y);
  return cell !== null && SLOPE_EDGE.has(cell.kind);
}

function mergeRects(cells: (Cell | null)[][], accept: ReadonlySet<Kind>): { x: number; y: number; w: number; h: number; cell: Cell }[] {
  const used = cells.map((row) => row.map(() => false));
  const same = (a: Cell | null, b: Cell) => a !== null && a.kind === b.kind && a.arg === b.arg;
  const rects = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      const cell = cells[y][x];
      if (!cell || used[y][x] || !accept.has(cell.kind)) continue;
      let w = 1;
      while (x + w < COLS && !used[y][x + w] && same(cells[y][x + w], cell)) w++;
      let h = 1;
      while (y + h < ROWS) {
        let full = true;
        for (let k = 0; k < w && full; k++) full = !used[y + h][x + k] && same(cells[y + h][x + k], cell);
        if (!full) break;
        h++;
      }
      for (let dy = 0; dy < h; dy++) for (let dx = 0; dx < w; dx++) used[y + dy][x + dx] = true;
      rects.push({ x, y, w, h, cell });
    }
  }
  return rects;
}

function slopeCorner(screen: number, x: number, y: number): SlopeCorner | null {
  const right = isEdge(screen, x + 1, y);
  const left = isEdge(screen, x - 1, y);
  const below = isEdge(screen, x, y + 1);
  const above = isEdge(screen, x, y - 1);
  if (right && below) return 'br';
  if (left && below) return 'bl';
  if (right && above) return 'tr';
  if (left && above) return 'tl';
  ambiguous.push(`ekran ${screen} (${x}, ${y})`);
  return null;
}

function extractScreen(id: number): LevelScreen {
  const cells: (Cell | null)[][] = [];
  for (let y = 0; y < ROWS; y++) {
    const row: (Cell | null)[] = [];
    for (let x = 0; x < COLS; x++) row.push(cellAt(id, x, y));
    cells.push(row);
  }

  const blocks: LevelBlock[] = mergeRects(cells, SURFACES).map((r) => [
    r.x * TILE,
    r.y * TILE,
    r.w * TILE,
    r.h * TILE,
    r.cell.kind as SurfaceType,
  ]);
  const slopes: LevelSlope[] = [];
  let wind = false;
  cells.forEach((row, y) =>
    row.forEach((cell, x) => {
      const corner = cell?.kind === 'slope' ? slopeCorner(id, x, y) : null;
      if (corner) slopes.push([x * TILE, y * TILE, corner]);
      if (cell?.kind === 'wind') wind = true;
    }),
  );
  return { id, wind, blocks, slopes };
}

const screens: LevelScreen[] = [];
for (let id = 1; id <= LAST_SCREEN; id++) screens.push(extractScreen(id));

const result: GameLevel = { tile: TILE, screenWidth: COLS * TILE, screenHeight: ROWS * TILE, screens };
const text = serializeLevel(result);
writeFileSync(OUT, text);

const count = (f: (s: LevelScreen) => number) => screens.reduce((sum, s) => sum + f(s), 0);
console.log(`Zapisano ${OUT.pathname} (${(text.length / 1024).toFixed(0)} KB)`);
console.log(`ekrany: ${screens.length}, bloki: ${count((s) => s.blocks.length)}, skosy: ${count((s) => s.slopes.length)}`);
console.log(`ekrany z wiatrem: ${screens.filter((s) => s.wind).map((s) => s.id).join(', ') || 'brak'}`);
if (unknown.size > 0) console.warn('Nieznane kolory:', Object.fromEntries(unknown));
if (ambiguous.length > 0) console.warn(`Skosy bez pary sąsiadów, pominięte (${ambiguous.length}):`, ambiguous.slice(0, 20));
