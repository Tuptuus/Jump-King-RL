export const f32 = Math.fround;

export const TICKS_PER_SECOND = 60;
export const TARGET_ELAPSED_SECONDS = 0.017;
export const DT = f32(1 / 60);

export const TILE = 8;
export const SCREEN_W = 480;
export const SCREEN_H = 360;
export const SCREEN_COLS = 60;
export const SCREEN_ROWS = 45;

export const PLAYER_W = 18;
export const PLAYER_H = 26;

export const GRAVITY = f32(0.2571429);
export const JUMP = f32(-8.742858);
export const SPEED = f32(3.5);
export const MAX_FALL = f32(10);
export const JUMP_TIME = f32(0.6);
export const WALK_SPEED = f32(1.5);
export const BOUNCE = f32(0.5);
export const ICE_FRICTION = f32(0.1);
export const ICE_WALK_ACCEL = f32(ICE_FRICTION * f32(2));
export const AIR_CHARGE_LIMIT = f32(1 / 30);
export const SPLAT_TIME = f32(0.5);
export const SNOW_MIN_POWER = f32(0.2);
export const SNOW_BOOST_POWER = f32(0.3);

export const WIND_PHASE_RATE = f32(0.48124886);
export const WIND_STRENGTH = f32(0.1);
export const WIND_PERIOD_SECONDS = (2 * Math.PI) / WIND_PHASE_RATE;

export const CAP_LEFT = f32(-PLAYER_W / 2);
export const CAP_RIGHT = SCREEN_W - Math.floor(PLAYER_W / 2);
