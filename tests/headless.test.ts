import { describe, expect, it } from 'vitest';
import { createSession, handleLine } from '../src/headless/protocol.ts';

function send(session: ReturnType<typeof createSession>, request: unknown) {
  return JSON.parse(handleLine(session, JSON.stringify(request)).response);
}

describe('protokół trybu headless', () => {
  it('init zwraca rozmiar obserwacji, liczbę akcji i konfigurację', () => {
    const session = createSession();
    const hello = send(session, { cmd: 'init', config: { jumpLevels: 6 } });
    expect(hello).toMatchObject({ protocol: 1, map: 'Jump King', observationSize: 41, actionCount: 21 });
    expect(hello.config.jumpLevels).toBe(6);
  });

  it('reset i step zwracają obserwację, maskę jako ciąg bitów, nagrodę i flagi', () => {
    const session = createSession();
    send(session, { cmd: 'init' });
    const reset = send(session, { cmd: 'reset', seed: 7 });
    expect(reset.obs).toHaveLength(41);
    expect(reset.mask).toMatch(/^[01]{39}$/);
    const step = send(session, { cmd: 'step', action: 0 });
    expect(step).toMatchObject({ reward: -0.01, terminated: false, truncated: false });
    expect(step.info.decisions).toBe(1);
    expect(send(session, { cmd: 'replay' }).replay).toMatchObject({ seed: 7, actions: [0] });
  });

  it('błędy wracają jako odpowiedź z polem error, sesja działa dalej', () => {
    const session = createSession();
    expect(send(session, { cmd: 'reset', seed: 1 }).error).toMatch(/init/);
    expect(JSON.parse(handleLine(session, 'nie json').response).error).toBeDefined();
    send(session, { cmd: 'init' });
    send(session, { cmd: 'reset', seed: 1 });
    expect(send(session, { cmd: 'step', action: 99 }).error).toMatch(/akcji/);
    expect(send(session, { cmd: 'step', action: 0 }).info.decisions).toBe(1);
    expect(send(session, { cmd: 'init', map: 'brak' }).error).toMatch(/mapa/);
  });

  it('close kończy sesję', () => {
    const session = createSession();
    expect(handleLine(session, JSON.stringify({ cmd: 'close' })).close).toBe(true);
  });
});
