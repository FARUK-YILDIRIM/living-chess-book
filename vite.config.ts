import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { localHelperPlugin } from './server/vitePlugin.ts';

export default defineConfig({
  plugins: [react(), localHelperPlugin()],
  resolve: {
    // pdf.js's modern build calls what only the newest browsers have, such as Math.sumPrecise, and
    // fails to open a PDF elsewhere. Its legacy build carries what it needs.
    // why: W-284B38
    alias: [{ find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' }],
  },
  clearScreen: false,
  server: { port: 5183, strictPort: true },
  // A few tests take over a second, and four times as long on GitHub's slowest machines.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
