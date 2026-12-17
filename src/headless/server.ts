import { createInterface } from 'node:readline';
import { createSession, handleLine } from './protocol.ts';

const session = createSession();
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });

lines.on('line', (line) => {
  if (line.trim() === '') return;
  const { response, close } = handleLine(session, line);
  process.stdout.write(response + '\n');
  if (close) lines.close();
});

lines.on('close', () => process.stdout.write('', () => process.exit(0)));
