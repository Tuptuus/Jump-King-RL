export type SurfaceType = 'normal' | 'ice' | 'snow';

export type MoveInput = -1 | 0 | 1;

export interface Inputs {
  move: MoveInput;
  jump: 0 | 1;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type SlopeCorner = 'bl' | 'br' | 'tl' | 'tr';

export interface Platform extends Rect {
  surface: SurfaceType;
  slope?: SlopeCorner;
}

export interface Ending {
  screen: number;
  x: number;
}

export interface MapDef {
  name: string;
  screens: number;
  tiles: Uint8Array;
  wind: boolean[];
  platforms: Platform[][];
  start: Point;
  ending: Ending | null;
}

export type LevelBlock = [x: number, y: number, w: number, h: number, surface: SurfaceType];
export type LevelSlope = [x: number, y: number, corner: SlopeCorner];

export interface LevelScreen {
  id: number;
  wind: boolean;
  blocks: LevelBlock[];
  slopes: LevelSlope[];
}

export interface GameLevel {
  tile: number;
  screenWidth: number;
  screenHeight: number;
  screens: LevelScreen[];
}

export type PlayerMode = 'idle' | 'walk' | 'slide' | 'charge' | 'air' | 'slope' | 'splat';

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  lvx: number;
  lvy: number;
  w: number;
  h: number;
  grounded: boolean;
  knocked: boolean;
  onIce: boolean;
  onSnow: boolean;
  surface: SurfaceType | null;
  screen: number;
  lastScreen: number;
  windLatch: boolean;
  jumpHeld: boolean;
  canJump: boolean;
  charging: boolean;
  charge: number;
  airCharge: number;
  airStage: 0 | 1;
  directions: MoveInput[];
  wasGrounded: boolean;
  splat: boolean;
  splatTime: number;
  splatDone: boolean;
  airTicks: number;
  facing: -1 | 1;
  mode: PlayerMode;
}

export type WorldEventType =
  | 'jump'
  | 'land'
  | 'bounce'
  | 'headHit'
  | 'slope'
  | 'splat'
  | 'getUp'
  | 'fall'
  | 'snowFail'
  | 'goal';

export interface WorldEvent {
  type: WorldEventType;
  tick: number;
  value?: number;
}

export interface Rng {
  state: number;
}

export interface World {
  tick: number;
  map: MapDef;
  seed: number;
  rng: Rng;
  player: PlayerState;
  windOffset: number;
  wind: number;
  maxHeight: number;
  reachedGoal: boolean;
  events: WorldEvent[];
}
