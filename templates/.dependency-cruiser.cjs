/** Import rules between folders. This file is the source of truth, not the docs. */
const TEST_FILE = '\\.(test|spec)\\.(ts|tsx|mjs)$';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true },
    },
    {
      name: 'no-barrels',
      comment: 'No re-exporting through index.ts. Import the module file directly.',
      severity: 'error',
      from: { path: '^(src|test)/' },
      to: { path: '^(src|test)/.*/index\\.(ts|tsx)$' },
    },
    {
      name: 'utils-are-pure',
      comment: 'src/utils holds pure functions only. It does not import React, state or UI.',
      severity: 'error',
      from: { path: '^src/utils/', pathNot: TEST_FILE },
      to: {
        path: [
          '^src/(components|hooks|store|app)/',
          'node_modules/(react|react-dom|next|@tanstack)/',
        ],
      },
    },
    {
      name: 'state-does-not-import-ui',
      comment: 'hooks, store, types and constants do not import components.',
      severity: 'error',
      from: { path: '^src/(hooks|store|types|constants)/', pathNot: TEST_FILE },
      to: { path: '^src/components/' },
    },
    {
      name: 'no-cross-route-imports',
      comment: 'Code that belongs to one route is not imported from another route. To share it, move it up to src/components or similar.',
      severity: 'error',
      from: { path: '^src/app/([^/]+)/' },
      to: { path: '^src/app/[^/]+/', pathNot: '^src/app/$1/' },
    },
    {
      name: 'shared-does-not-import-routes',
      severity: 'error',
      from: { path: '^src/(components|hooks|store|utils|types|constants)/' },
      to: { path: '^src/app/' },
    },
    {
      name: 'src-does-not-import-test',
      comment: 'Only the mock entry point (MockWorker) and test files import from test/.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [TEST_FILE, '^src/components/common/MockWorker\\.tsx$'],
      },
      to: { path: '^test/' },
    },
    {
      name: 'e2e-is-black-box',
      comment: 'e2e sees the app through the browser only. Importing src would stop the same specs from running against stage.',
      severity: 'error',
      from: { path: '^e2e/' },
      to: { path: '^(src|test)/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    exclude: { path: '^(\\.next|reports|\\.stryker-tmp|public)/' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};
