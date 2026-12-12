// Copies the Stockfish 19 "lite" WASM builds from node_modules into public/engine
// so they are served as static files next to the app (not committed to git).
import { copyFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let bin;
try {
  bin = join(dirname(require.resolve('stockfish/package.json')), 'bin');
} catch {
  console.warn('[copy-engine] stockfish package not installed yet; skipping');
  process.exit(0);
}
const out = new URL('../public/engine/', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
for (const f of [
  'stockfish-19-lite.js', 'stockfish-19-lite.wasm',
  'stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm',
]) {
  const src = join(bin, f);
  if (!existsSync(src)) { console.warn('[copy-engine] missing', src); continue; }
  copyFileSync(src, join(out, f));
}
console.log('[copy-engine] Stockfish 19 lite engines copied to public/engine/');
