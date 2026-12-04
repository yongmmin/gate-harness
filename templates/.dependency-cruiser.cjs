/** 폴더 사이 import 규칙. 문서가 아니라 이 파일이 원본이다. */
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
      comment: 'index.ts 로 다시 내보내지 않는다. 모듈 파일을 직접 import 한다.',
      severity: 'error',
      from: { path: '^(src|test)/' },
      to: { path: '^(src|test)/.*/index\\.(ts|tsx)$' },
    },
    {
      name: 'utils-are-pure',
      comment: 'src/utils 는 순수 함수만 둔다. React, 상태, UI 를 import 하지 않는다.',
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
      comment: 'hooks, store, types, constants 는 components 를 import 하지 않는다.',
      severity: 'error',
      from: { path: '^src/(hooks|store|types|constants)/', pathNot: TEST_FILE },
      to: { path: '^src/components/' },
    },
    {
      name: 'no-cross-route-imports',
      comment: '한 라우트 전용 코드는 다른 라우트에서 import 하지 않는다. 공유할 거면 src/components 등으로 올린다.',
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
      comment: 'mock 진입점(MockWorker)과 테스트 파일만 test/ 를 import 한다.',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [TEST_FILE, '^src/components/common/MockWorker\\.tsx$'],
      },
      to: { path: '^test/' },
    },
    {
      name: 'e2e-is-black-box',
      comment: 'e2e 는 브라우저로만 앱을 본다. src 를 import 하면 stage 에서 같은 스펙을 돌릴 수 없다.',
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
