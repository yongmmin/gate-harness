# 기존 레포에 넣기

이 하네스는 패키지로 설치하지 않는다. 스크립트와 워크플로를 복사해 넣고, 넣은 레포가 그 파일을 소유한다.

이 절차는 개발용 데모 앱에 복사해 `gates` 와 `build` 가 통과하는 것까지만 확인했다. 테스트와 CI 가 이미 있는 실제 레포에는 넣어 보지 않았다. 막히는 곳이 있으면 이 문서를 고친다.

## 전제

| 항목 | 이유 |
| --- | --- |
| Node 22, 루트에 `.nvmrc` | `actions/setup` 이 `.nvmrc` 로 Node 를 설치한다 |
| npm, `package-lock.json` | `actions/setup` 이 `npm ci` 를 부른다. pnpm · yarn 이면 `actions/setup/action.yml` 을 고친다 |
| unit test 는 Vitest | `check:tc` 가 Vitest 의 JSON 리포트를 읽는다. Jest 는 지원하지 않는다 |
| Playwright 설치 | `check:tc` 가 `playwright test --list` 를 부른다. 스펙이 하나도 없어도 되지만 패키지는 있어야 한다 |
| 기본 브랜치 `main` | `ci.yml`, `verify.yml` 에 적혀 있다. 다르면 고친다 |
| 백엔드 없이 뜨는 앱 | `verify.yml` 과 nightly 의 e2e 가 Playwright 설정의 `webServer` 로 앱을 띄운다. mock 앱이 없으면 이 둘은 빼고 시작한다 |

## 복사

넣을 레포의 루트에서 실행한다. `HARNESS` 는 이 레포를 받아 둔 경로다.

```bash
HARNESS=../gate-harness
mkdir -p scripts
cp "$HARNESS"/scripts/{checkTcCoverage,tcCoverage,changedTcIds,mutationSummary,metrics,weeklyMetrics}.mjs scripts/
cp -Rn "$HARNESS"/templates/. .
```

- 첫 `cp` 는 덮어쓴다. `scripts/` 의 여섯 파일은 하네스의 것이고, 하네스를 올릴 때 같은 명령으로 다시 복사한다. 같은 이름의 파일이 이미 있으면 먼저 옮겨 둔다.
- 둘째 `cp` 의 `-n` 은 이미 있는 파일을 덮어쓰지 않는다. `CODEOWNERS`, PR 템플릿, `.gitattributes` 처럼 원래 있던 파일은 건너뛰므로 내용을 손으로 합친다.
- `*.test.mjs` 는 복사하지 않는다. 스크립트의 테스트는 이 레포에서 돈다.

## npm 스크립트

워크플로는 npm 스크립트를 이름으로 부른다. `package.json` 에 아래 이름이 있어야 한다. 명령은 레포에 맞게 쓴다.

```json
{
  "typecheck": "tsc --noEmit",
  "lint": "eslint .",
  "lint:deps": "depcruise src test e2e scripts",
  "test": "vitest run --reporter=default --reporter=json --outputFile.json=reports/unit.json",
  "check:tc": "node scripts/checkTcCoverage.mjs",
  "gates": "npm run typecheck && npm run lint && npm run lint:deps && npm run test && npm run check:tc",
  "build": "next build",
  "test:mutation": "stryker run",
  "test:e2e": "playwright test",
  "test:smoke": "playwright test --grep @smoke"
}
```

`test` 는 JSON 리포트를 `tc.config.json` 의 `unitReport` 경로에 남겨야 한다. `check:tc` 는 그 파일이 없거나 소스보다 오래되면 실패한다.

필요한 devDependencies: `vitest`, `@playwright/test`, `dependency-cruiser`, `@stryker-mutator/core`, `@stryker-mutator/vitest-runner`.

## 레포에 맞게 고칠 곳

| 파일 | 고칠 것 |
| --- | --- |
| `tc.config.json` | `qa.md` 를 두는 폴더, unit 리포트 경로, 테스트가 있는 폴더, e2e 폴더 |
| `.github/CODEOWNERS` | `@your-github-id` 를 실제 계정이나 팀으로 |
| `.github/workflows/frontendGates.yml` | mutation job 의 경로(`src/utils`, `src/hooks`) |
| `stryker.config.json` | `mutate` 대상 |
| `.dependency-cruiser.cjs` | 폴더 규칙 전체. `src/app` · `components` · `hooks` · `utils` 배치를 전제로 한 예시다 |
| `.gitignore` | `reports/`, `.stryker-tmp/`, `playwright-report/`, `test-results/` 추가 |

설정으로 바꿀 수 없고 스크립트에 적혀 있는 것:

- `changedTcIds.mjs` 는 `src` 와 `e2e` 폴더의 변경만 본다.
- `mutationSummary.mjs` 는 `reports/mutation/mutation.json` 을 읽는다.
- `check:tc` 는 `*.test.ts` · `*.test.tsx` · `*.test.mjs` 만 unit test 파일로 본다.

## TC 를 쓴다

`docs/qa.example.md` 의 형식으로 `docs/{domain}/qa.md` 를 만든다. 테스트 제목은 `[TC ID]` 로 시작한다. `Verify` 값과 `check:tc` 가 막는 것은 [README](../README.md#verify-값)에 있다.

기존 테스트에는 TC ID 가 없으므로 처음에는 `qa.md` 에 적은 TC 만 대조된다. ID 가 없는 테스트는 그대로 돌고 `check:tc` 는 그것을 문제 삼지 않는다.

## GitHub 설정

워크플로 파일만으로는 머지가 막히지 않는다.

- 기본 브랜치 보호에서 `gates / static` · `gates / test` · `gates / build` 를 필수 체크로 지정한다. 이걸 하지 않으면 CI 가 빨개도 머지된다. reusable workflow 의 job 은 `호출한 job / job` 이름으로 보고된다. 실제 이름은 첫 실행 뒤 PR 의 체크 목록에서 확인한다.
- "Require review from Code Owners" 를 켠다.
- 배포 시스템이 배포 성공 시 `repository_dispatch`(`event_type: stage-deployed`, `client_payload.url`, `client_payload.sha`)를 보내게 연결한다. e2e 결과로 승격을 막으려면 배포 시스템이 그 실행의 결론을 조회하게 하는 연결도 필요하다.
- 라벨 `leak:stage`, `leak:prod` 를 만든다. 다음 단계로 샌 버그의 수정 PR 에 붙이고 PR 템플릿의 Leak note 를 채운다.

## 넣은 뒤 확인

1. `npm run gates` 가 통과한다.
2. `qa.md` 에 `Verify` 가 `unit` 인 TC 행을 하나 추가하고 테스트는 넣지 않는다. `npm run test && npm run check:tc` 가 종료 코드 1 로 실패해야 한다.
3. PR 을 열어 체크 이름을 확인하고 브랜치 보호에 지정한다.

운영은 [operating.md](operating.md)에 있다.
