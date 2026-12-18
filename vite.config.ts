import { readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { type Plugin, defineConfig } from 'vite';

const ROOT = import.meta.dirname;
const RESULTS = resolve(ROOT, 'results');

function findReplayFiles(dir: string): { path: string; modified: number; size: number }[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.flatMap((name) => {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) return findReplayFiles(full);
    if (!name.endsWith('.json') || !name.includes('replays')) return [];
    return [{ path: relative(ROOT, full).replaceAll('\\', '/'), modified: stat.mtimeMs, size: stat.size }];
  });
}

function replayIndex(): Plugin {
  return {
    name: 'replay-index',
    configureServer(server) {
      server.middlewares.use('/api/replays', (_req, res) => {
        const files = findReplayFiles(RESULTS).sort((a, b) => b.modified - a.modified);
        res.setHeader('Content-Type', 'application/json');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(files));
      });
    },
  };
}

export default defineConfig({
  plugins: [replayIndex()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(ROOT, 'index.html'),
        viewer: resolve(ROOT, 'viewer.html'),
      },
    },
  },
});
