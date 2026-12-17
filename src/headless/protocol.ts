import type { MapDef } from '../core/types.ts';
import { actionCount } from '../env/actions.ts';
import type { EnvConfig } from '../env/config.ts';
import { type Env, createEnv, episodeReplay, resetEnv, stepEnv } from '../env/env.ts';
import { observationSize } from '../env/observation.ts';
import { MAIN_GAME_MAP, TEST_MAP } from '../maps/index.ts';

export const PROTOCOL_VERSION = 1;

const MAPS: Record<string, MapDef> = { main: MAIN_GAME_MAP, test: TEST_MAP };

export type Request =
  | { cmd: 'init'; map?: string; config?: Partial<EnvConfig> }
  | { cmd: 'reset'; seed: number }
  | { cmd: 'step'; action: number }
  | { cmd: 'replay' }
  | { cmd: 'close' };

export interface Session {
  env: Env | null;
}

export function createSession(): Session {
  return { env: null };
}

function maskBits(mask: boolean[]): string {
  return mask.map((ok) => (ok ? '1' : '0')).join('');
}

function requireEnv(session: Session): Env {
  if (!session.env) throw new Error('Najpierw wyślij init');
  return session.env;
}

export function handle(session: Session, request: Request): Record<string, unknown> {
  switch (request.cmd) {
    case 'init': {
      const name = request.map ?? 'main';
      const map = MAPS[name];
      if (!map) throw new Error(`Nieznana mapa: ${name}`);
      const env = createEnv(map, request.config ?? {});
      session.env = env;
      return {
        protocol: PROTOCOL_VERSION,
        map: map.name,
        observationSize: observationSize(env.config),
        actionCount: actionCount(env.config),
        config: env.config,
      };
    }
    case 'reset': {
      const { observation, mask, info } = resetEnv(requireEnv(session), request.seed);
      return { obs: observation, mask: maskBits(mask), info };
    }
    case 'step': {
      const r = stepEnv(requireEnv(session), request.action);
      return {
        obs: r.observation,
        reward: r.reward,
        terminated: r.terminated,
        truncated: r.truncated,
        mask: maskBits(r.mask),
        info: r.info,
      };
    }
    case 'replay':
      return { replay: episodeReplay(requireEnv(session)) };
    case 'close':
      return { closed: true };
    default:
      throw new Error(`Nieznana komenda: ${(request as { cmd?: unknown }).cmd}`);
  }
}

export function handleLine(session: Session, line: string): { response: string; close: boolean } {
  let close = false;
  let payload: Record<string, unknown>;
  try {
    const request = JSON.parse(line) as Request;
    close = request.cmd === 'close';
    payload = handle(session, request);
  } catch (error) {
    payload = { error: error instanceof Error ? error.message : String(error) };
  }
  return { response: JSON.stringify(payload), close };
}
