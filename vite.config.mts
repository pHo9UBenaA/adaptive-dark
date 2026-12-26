import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

declare module 'vitest' {
  interface ProvidedContext {
    accessTraces: string[];
  }
}

function accessTraces(directory: string | undefined) {
  if (!directory) return [];
  return ['revokeTest', ...Array.from({ length: 8 }, (_, i) => `run-${i}`)].map((name) =>
    readFileSync(join(directory, `${name}.json`), 'utf8')
  );
}

export default defineConfig(({ mode }) => ({
  base: './',
  publicDir: 'src/assets',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
  optimizeDeps: { rolldownOptions: { transform: { jsx: { importSource: 'preact' } } } },
  build:
    mode === 'content'
      ? {
          emptyOutDir: false,
          copyPublicDir: false,
          lib: {
            entry: 'src/content.ts',
            name: 'AdaptiveDark',
            formats: ['iife'],
            fileName: () => 'content.js',
          },
        }
      : {
          rolldownOptions: {
            input: {
              popup: 'popup.html',
              options: 'options.html',
              background: 'src/background.ts',
            },
            output: { entryFileNames: '[name].js' },
          },
        },
  test: {
    maxWorkers: '50%',
    restoreMocks: true,
    unstubGlobals: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          include: ['test/node/**/*.test.{js,ts}'],
          benchmark: { include: ['test/bench/**/*.bench.{js,ts}'] },
        },
      },
      {
        extends: true,
        optimizeDeps: {
          include: ['fast-check', 'preact', 'preact/hooks', 'preact/jsx-dev-runtime'],
        },
        test: {
          name: 'browser',
          provide: { accessTraces: accessTraces(process.env.QUINT_TRACES) },
          include: ['test/browser/**/*.test.{js,ts}'],
          browser: {
            enabled: true,
            headless: true,
            provider: playwright(),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['{src,scripts}/**/*.{js,jsx,mjs,ts,tsx,mts}'],
      thresholds: { perFile: true, statements: 90, branches: 90, functions: 90, lines: 90 },
    },
  },
}));
