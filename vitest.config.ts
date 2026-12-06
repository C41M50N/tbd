import { varlockVitePlugin } from '@varlock/vite-integration';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// A dedicated Vitest config so tests run against React's client build. The
// production Vite config includes the TanStack Start plugin, which enables the
// `react-server` resolution condition and nulls React's hooks dispatcher under
// Vitest, making it impossible to render any hook-based component in a test.
// varlock is kept so modules that read `ENV` at import time initialize cleanly.
const config = defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  plugins: [viteReact(), varlockVitePlugin()],
  test: {
    setupFiles: ['./src/test/setup.ts'],
    restoreMocks: true,
    unstubGlobals: true,
  },
});

export default config;
