import { defineConfig } from 'vitest/config';

/**
 * Backend-only SQL rehearsal test suites (preserved verbatim, never suppressed).
 * Executed separately from frontend CI via `npm run test:backend-rehearsal`.
 */
export default defineConfig({
  test: {
    include: [
      'src/services/pos-exchange-tick.test.ts',
      'src/services/pos-sql-exchange-rehearsal.test.ts',
      'src/__tests__/posSqlCheckoutRehearsal.test.ts',
    ],
  },
});
