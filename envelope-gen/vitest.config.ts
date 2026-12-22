import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    // component tests opt into jsdom with a per-file pragma (see tests/component)
    globals: true,
    include: ['tests/unit/**/*.test.ts', 'tests/golden/**/*.test.ts', 'tests/component/**/*.test.tsx'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 120000,
  },
});
