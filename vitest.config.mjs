import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests under playground/ run with that folder's own config. Only the gate scripts are tested here.
    include: ['scripts/**/*.test.mjs'],
    env: { TZ: 'UTC' },
    restoreMocks: true,
  },
});
