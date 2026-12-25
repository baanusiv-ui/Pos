import { defineConfig } from 'vitest/config';

/**
 * Frontend unit & integration tests (excludes backend-only SQL rehearsal suites).
 * Backend SQL rehearsal suites are preserved intact in vitest.backend.config.ts
 * and run separately via `npm run test:backend-rehearsal`.
 */
export default defineConfig({
  test: {
    exclude: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.git/**',
      'src/services/pos-exchange-tick.test.ts',
      'src/services/pos-sql-exchange-rehearsal.test.ts',
      'src/__tests__/posSqlCheckoutRehearsal.test.ts',
    ],
  },
});
