import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // playground/ 의 테스트는 그쪽 설정으로 돈다. 여기서는 게이트 스크립트만 본다.
    include: ['scripts/**/*.test.mjs'],
    env: { TZ: 'UTC' },
    restoreMocks: true,
  },
});
