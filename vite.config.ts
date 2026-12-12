import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Cross-origin isolation lets the multi-threaded Stockfish WASM use SharedArrayBuffer.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  plugins: [preact()],
  base: './',
  server: { headers: isolation },
  preview: { headers: isolation },
  build: {
    target: 'es2022',
    cssCodeSplit: true,
    modulePreload: { polyfill: false },
  },
});
