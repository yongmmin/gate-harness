# gate-harness

QA 시트(`qa.md`)의 TC 한 행마다 테스트가 있어야 머지되게 하는 게이트 묶음. 기존 프론트엔드 레포에 스크립트와 워크플로를 복사해 넣어 쓴다. PR 마다 도는 게이트, 매일 밤 도는 검사, 매주 쌓이는 측정, 그리고 그 결과로 게이트를 고쳐 가는 절차까지를 한 묶음으로 담았다.

AI 에이전트가 코드를 쓰는 속도가 사람이 확인하는 속도를 넘으면 병목은 QA 로 옮겨 간다. 그리고 에이전트가 쓴 테스트는 쉽게 통과한다. 이 하네스는 그 상황을 전제로 세 가지를 정한다.

1. **원본은 `qa.md` 하나.** TC 마다 고정 ID 와 검증 방법(`Verify`)을 적는다. unit test, e2e, 에이전트 검증이 모두 같은 TC 를 본다.
2. **테스트는 기능 PR 안에서.** TC 에 적힌 종류의 테스트가 없으면 CI 가 실패한다. 머지된 뒤에 따로 채우지 않는다.
3. **테스트가 진짜 검사하는지도 검사한다.** mutation test 가 코드를 일부러 망가뜨려, 통과만 하고 아무것도 검증하지 않는 테스트를 찾는다.

코드를 쓰고 리뷰하는 쪽은 다루지 않는다. 그건 [review-harness](https://github.com/yongmmin/review-harness) 같은 에이전트 하네스의 일이고, 이 하네스는 누가 어떻게 썼든 레포에 들어오는 변경에 똑같이 걸리는 검사를 맡는다. 리뷰는 읽어야 아는 문제를, 게이트는 매번 같은 답이 나와야 하는 문제를 본다.

이 레포에는 앱 코드가 없다. 게이트 본체(`scripts/`)와 도입하는 레포에 복사할 파일(`templates/`)만 있다. 넣는 법은 [docs/adopting.md](docs/adopting.md)에 있다.

아래의 예시와 수치는 개발할 때 쓴 데모 앱에서 나온 것이다. 위성 근접 통과(conjunction) 목록에 DCA(최근접 거리) 범위 필터를 붙인 Next.js 화면 하나이고 데이터는 전부 가짜다. 그 앱은 로컬 시험대(`playground/`)로만 쓰고 레포에는 넣지 않았다.

## 변경이 지나는 길

```mermaid
flowchart LR
  TC["TC<br/>docs/**/qa.md"] --> IMPL["Implement<br/>npm run gates"]
  IMPL --> PR["PR<br/>ci.yml · verify.yml"]
  PR --> MERGE["Merge<br/>reviewer approval"]
  MERGE --> DEPLOY["Deploy<br/>postDeploy.yml"]
  DEPLOY --> PROD["Production"]
  PR -. fail .-> IMPL
  DEPLOY -. fail .-> IMPL
  NIGHTLY["Nightly<br/>nightly.yml"] -. issue .-> IMPL
  WEEKLY["Weekly<br/>weekly.yml"] -. "pick one gate to fix" .-> PR
```

빠르고 싼 검사를 앞에, 느리고 비싼 검사를 뒤에 둔다.

| 단계 | 잡는 것 | 놓치면 |
| --- | --- | --- |
| TC | 요구사항 오해, 빠진 경우 | 코드와 테스트가 틀린 기준으로 같이 통과한다 |
| Implement (로컬 gates) | 타입, lint, import 규칙, 로직 회귀, 테스트 없는 TC | PR 에서 같은 실패를 몇 분 뒤에 본다 |
| PR | 위와 같은 검사를 깨끗한 환경에서 + 빌드, 아무것도 검증하지 않는 테스트, 바뀐 TC 의 화면 동작(mock) | 기본 브랜치에 섞여 원인 PR 을 찾기 어려워진다 |
| Deploy | 실제 API 연동, 환경 차이, 기능 사이의 회귀 | 사용자가 먼저 발견한다 |
| Nightly | PR 예산으로 못 도는 전체 mutation, flaky test | 테스트가 조금씩 썩는다 |
| Weekly | 어느 단계가 다음 단계로 문제를 흘리는지 | 약한 게이트가 계속 약한 채로 남는다 |

## TC 에서 테스트까지

데모 앱의 `docs/conjunction/qa.md` 의 한 행:

| TC ID | Test Steps | Expected Result | Verify |
| --- | --- | --- | --- |
| `TC-conjunction-search-dca-range` | DCA min 0.5, max 5 입력 → Search | 그 범위로 목록을 다시 요청한다. **경계값 포함** | `unit, e2e` |

이 ID 가 테스트 제목에 그대로 들어간다.

```ts
// src/utils/conjunction/dcaRange.test.ts
it('[TC-conjunction-search-dca-range] accepts min equal to max because bounds are inclusive', () => {
  expect(parseDcaRange('5', '5')).toEqual({ ok: true, range: { minKm: 5, maxKm: 5 } });
});

// e2e/conjunction.spec.ts
test('[TC-conjunction-search-dca-range] the DCA filter narrows the list to the range', async ({ page }) => {
  await page.getByLabel('DCA min (km)').fill('0.5');
  // ...
});
```

`npm run check:tc`(`scripts/checkTcCoverage.mjs`)가 둘을 대조한다. 테스트 쪽은 소스의 글자를 읽지 않고 러너에게 묻는다. unit 은 `npm run test` 가 남긴 Vitest JSON 리포트(실제로 실행된 테스트와 상태), e2e 는 `playwright test --list`(수집된 테스트 목록)를 본다.

아래는 `Verify` 가 `unit` 인 TC 를 추가하고, 테스트는 전부 skip 된 형태로만 넣었을 때의 실제 출력이다. 종료 코드는 1 이다.

```
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("[TC-conjunction-new-thing] matches **/a.ts")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("suite [TC-conjunction-new-thing] inside")
```

첫 줄은 `it.skip.each`, 둘째 줄은 `describe.skip` 안의 테스트다.

### Verify 값

| 값 | 확인하는 주체 | 필요한 것 |
| --- | --- | --- |
| `unit` | Vitest | `src/**/*.test.ts(x)` 에 이 ID 의 테스트 |
| `e2e` | Playwright | `e2e/*.spec.ts` 에 이 ID 의 테스트 |
| `smoke` | Playwright | 제목에 `@smoke` 가 붙은 e2e 테스트. `npm run test:smoke` 로 따로 돈다 |
| `agent` | 검증 에이전트 | 테스트 없음. 스크립트로 만들기 어려운 화면(3D 등)용 |
| `manual (사유)` | 사람 | 테스트 없음. 사유가 없으면 실패 |

그 밖에 막는 것:

- 같은 ID 가 두 번 나옴, ID 형식 오류, 알 수 없는 `Verify` 값, TC 표에 `Verify` 칸이 없음
- 실행되지 않는 테스트를 TC 의 테스트로 세는 것. unit 은 실행 결과를 보므로 `it.skip`, `it.todo`, `describe.skip`, `it.skip.each`, 반복문 안의 skip 이 모두 걸린다. e2e 는 PR 에서 목록만 보므로 선언 시점에 정해지는 skip(`test.skip('제목', …)`, `test.fixme`, `test.describe.skip`, 파일 범위의 `test.skip(true)`)만 걸린다. 주석이나 문자열 속의 ID 는 러너가 테스트로 수집하지 않으므로 세지 않는다
- 테스트 제목의 ID 가 `qa.md` 에 없음
- 표 중간의 빈 줄이나 줄 앞의 `|` 누락으로 TC 표에서 떨어져 나간 TC 행, `TC-ID` 같은 헤더 오타. 조용히 빠뜨리지 않고 실패시킨다
- TC 가 한 건도 읽히지 않는 `qa.md`
- 지금의 소스와 맞지 않는 unit 리포트(로컬에서 `check:tc` 만 따로 돌릴 때 해당. 내용이 안 바뀌어도 입력 디렉터리에 파일이 생겼다 지워지면 걸리는데, `npm run test` 를 다시 돌리면 된다): 소스·테스트·`vitest.config.ts` 보다 오래됨, 디스크의 테스트 파일과 리포트의 파일 목록이 다름(삭제된 파일, `include`/`exclude` 로 빠진 파일), 실패한 실행의 리포트

PR 에서 못 잡고 nightly 가 잡는 것:

- Playwright 에서 실행 중에 정해지는 skip: 훅 안의 `test.skip()`, describe 범위의 조건 콜백 `test.skip(({ browserName }) => …)`, 테스트 본문 안의 `test.skip()`. 그리고 `test.fail`. 목록에는 정상 테스트로 나온다. nightly 는 e2e 를 실제로 돌린 뒤 그 결과 리포트로 같은 대조를 다시 한다(`checkTcCoverage.mjs --e2e-report`). PR 에 브라우저를 띄우는 필수 체크를 두지 않으려고 고른 타협이고, 그만큼 하루까지 늦게 드러난다

어디서도 잡지 못하는 것:

- 본문이 빈 테스트, 단정이 없는 테스트, Vitest 의 `it.fails`. 러너는 통과로 보고한다. 이쪽은 mutation test 가 맡는다
- ID 는 다른데 같은 동작인 TC, 서로 모순되는 TC 처럼 뜻을 읽어야 하는 문제

처음에는 소스를 정규식으로 읽었다. 리뷰를 받을 때마다 우회 경로가 나왔고, 고친 정규식이 다시 새 구멍과 오탐을 만들어서 러너 리포트 대조로 바꿨다. 경과는 [docs/worklog.md](docs/worklog.md)에 있다.

## 게이트

`npm run gates` 가 로컬에서 도는 검사이고, CI 는 같은 npm 스크립트를 job 으로 나눠 부른다. 에이전트 규칙에는 "끝내기 전에 `npm run gates`" 한 줄이면 된다. `gates` 에 단계를 추가하면 `frontendGates.yml` 에도 추가해야 한다.

| 게이트 | 명령 | 잡는 것 | CI |
| --- | --- | --- | --- |
| Typecheck | `npm run typecheck` | 타입 오류. mock 응답도 앱의 타입으로 검사된다 | blocking |
| Lint | `npm run lint` | `console.log`, 미사용 변수, React hooks 규칙 | blocking |
| Deps | `npm run lint:deps` | 레이어 역참조, 라우트 간 import, 배럴, 순환 | blocking |
| Unit test | `npm run test` | 로직 회귀 | blocking |
| TC coverage | `npm run check:tc` | 테스트 없는 TC, `qa.md` 에 없는 ID | blocking |
| Build | `npm run build` | 빌드 실패 | blocking |
| Mutation | `npm run test:mutation` | 통과하지만 아무것도 검증하지 않는 테스트 | advisory. PR 은 바뀐 소스와, 바뀐 테스트의 옆 소스만. 살아남은 변형을 job summary 에 적는다 |
| Changed-TC e2e | `verify.yml` | 건드린 TC 의 화면 동작, mock 앱 기준 | advisory |
| Full e2e | `postDeploy.yml` | 배포된 서버에서의 전체 시나리오 | 승격 판단의 근거. 배포 시스템과의 연결은 직접 해야 한다 |

로컬에서 통과해도 CI 에서 다시 돌리는 이유: 로컬 검사는 안 돌리고 올릴 수 있고, 커밋하지 않은 파일에 기대는 경우가 있고, 그사이 기본 브랜치에 들어온 변경과 합친 결과를 봐야 한다. 이 하네스는 git hook 을 넣지 않았다.

## 밤과 주 단위로 도는 것

| 주기 | 워크플로 | 하는 일 | 결과 |
| --- | --- | --- | --- |
| 매일 밤 | `nightly.yml` | 전체 mutation(80% 하한선), unit 5회와 e2e 5회 반복으로 flaky test 탐지, e2e 실행 결과로 TC 대조를 다시 | 실패하면 "Nightly failed" 이슈 |
| 매주 월요일 | `weekly.yml` | 지난 7일의 PR 과 워크플로 실행 기록 집계 | "Weekly metrics" 이슈에 댓글 |

주간 측정은 단계마다 "여기서 잡았어야 할 것이 다음 단계로 샌 횟수"를 잰다: 그 주에 열린 PR 의 CI 첫 실행 실패율, `leak:stage` · `leak:prod` 라벨이 붙은 수정 PR, verify 가 시간 제한에 끊긴 횟수, 실패한 밤, PR 리드타임과 수정 요청 횟수. 따로 측정 도구를 두지 않고 GitHub 에 이미 남는 기록을 `gh api` 로 읽는다(`scripts/weeklyMetrics.mjs`). 사람이 손으로 남기는 것은 leak 라벨과 PR 템플릿의 Leak note 한 줄뿐이다.

테스트 개수, 커버리지, mutation score 의 상승은 재지 않는다. 그 숫자를 보고 매주 무엇을 하는지, advisory 를 blocking 으로 올리는 조건, 다음에 넣을 만한 게이트는 [docs/operating.md](docs/operating.md)에 적었다.

## PR 의 advisory 검사

`verify.yml` 이 보는 "건드린 TC"는 diff 의 추가 줄에 ID 가 적힌 TC, 바뀐 테스트 파일의 TC, 바뀐 소스 파일 옆 테스트 파일(`x.ts` → `x.test.ts`)의 TC 다. 옆에 테스트가 없는 파일만 바뀐 PR 은 잡지 못하고, PR 하나에 5건까지만 본다.

### 규칙은 문서가 아니라 검사 도구에

문장으로 적어 둔 규칙은 사람도 에이전트도 어긴다. import 규칙은 `.dependency-cruiser.cjs` 가 원본이다. `templates/.dependency-cruiser.cjs` 는 `src/app` · `components` · `hooks` · `utils` 배치를 전제로 한 예시이므로 레포의 배치에 맞게 고쳐 쓴다.

| 규칙 | 내용 |
| --- | --- |
| `no-circular` | 순환 import 금지 |
| `no-barrels` | `index.ts` 를 거쳐 import 하지 않는다 |
| `utils-are-pure` | `src/utils` 는 React, 상태, UI 를 import 하지 않는다 |
| `state-does-not-import-ui` | `src/hooks` · `store` · `types` · `constants` 는 `src/components` 를 import 하지 않는다 |
| `no-cross-route-imports` | `src/app/{route}` 는 다른 라우트 폴더를 import 하지 않는다 |
| `shared-does-not-import-routes` | `src/components` 등 공유 코드는 `src/app` 을 import 하지 않는다 |
| `src-does-not-import-test` | mock 진입점 하나와 테스트 파일만 `test/` 를 import 한다 |
| `e2e-is-black-box` | `e2e/` 는 `src` 를 import 하지 않는다. 그래야 같은 스펙이 배포된 서버에서도 돈다 |

```
error utils-are-pure: src/utils/conjunction/bad.ts → src/components/conjunction/ConjunctionSearch.tsx
x 1 dependency violations (1 errors, 0 warnings).
```

## mock 앱

하네스에 들어 있지 않고 도입하는 레포가 갖춰야 하는 것이다. `verify.yml` 과 nightly 의 e2e 는 백엔드 없이 뜨는 앱을 전제로 한다. 아래는 데모 앱에서 쓴 방식이다.

`npm run dev:mock` 은 unit test 가 쓰는 MSW 핸들러(`test/msw/handlers/`)를 브라우저 Service Worker 로 켠다. 백엔드와 계정 없이 고정 데이터로 앱이 뜨므로 에이전트가 직접 눌러 보며 e2e 를 쓸 수 있고, PR 의 e2e 가 이 앱을 대상으로 돈다.

같은 e2e 스펙이 mock 앱과 배포된 서버 양쪽에서 돈다(`E2E_BASE_URL` 로 전환). 그래서 단정은 "보이는 모든 행이 범위 안"처럼 데이터에 기대지 않게 쓰고, 고정 데이터에만 맞는 단정은 mock 일 때만 건다.

mock 이 꺼진 빌드에는 MSW 와 고정 데이터가 들어가지 않는다. `next.config.ts` 가 빌드 시점에 mock 진입 모듈을 빈 대체 모듈로 바꾼다(빌드 산출물에서 고정 데이터 문자열을 검색해 확인). `public/mockServiceWorker.js` 파일 자체는 정적 파일이라 배포에 포함된다. 이 alias 는 Turbopack 설정이라 `next build --webpack` 은 지원하지 않는다(빌드가 실패한다).

mock 의 한계는 분명하다. mock 응답이 실제 API 와 다르면 PR 의 검사는 전부 통과한다. 그 차이는 배포 후 전체 e2e 가 잡는다. 게이트 하나로는 전부 잡히지 않는다.

## mutation test 가 실제로 찾은 것

데모 앱과 스크립트의 테스트를 쓴 뒤 `npm run test:mutation` 을 처음 돌렸을 때 점수는 92.31% 였고, 살아남은 변형 중 아래는 실제 빈틈이었다.

| 살아남은 변형 | 뜻 | 조치 |
| --- | --- | --- |
| `body.every(isConjunction)` → `body.some(...)` | 응답에 잘못된 행이 섞여 있어도 통과한다는 것을 아무 테스트도 보지 않았다 | 정상 행과 잘못된 행이 섞인 응답 테스트 추가 |
| `input.trim()` → `input` | 공백만 입력하면 열린 경계가 아니라 0 이 되는 회귀를 잡지 못한다 | 공백 입력 테스트 추가 |
| `headers: { Accept: ... }` → `{}` | 요청 헤더를 아무도 확인하지 않았다 | 헤더와 abort 테스트 추가 |
| `split(/\r?\n/)` → `split(/\r\n/)` | 스크립트 테스트가 CRLF 입력만 썼다 | LF 입력 테스트 추가 |

보강 직후 98.22% 였고, 이후 스크립트가 늘어난 뒤의 점수는 96.80% (변형 625개 중 kill 605, 생존 19, 커버리지 없음 1)다. 남은 것은 `null > 5` 가 어차피 false 라서 조건을 지워도 결과가 같은 식의 동치 변형이 대부분이다. 그래서 점수 100% 를 목표로 두지 않고, 점수를 성과 지표로도 쓰지 않는다. 숫자는 에이전트가 쉽게 올릴 수 있다. 쓰는 방법은 "살아남은 변형을 읽고 실제 빈틈인지 판단한다"이고, `scripts/mutationSummary.mjs` 가 그 목록을 CI 의 job summary 에 적는다. 점수는 nightly 에서 80% 하한선으로만 쓴다.

## 구조

```
scripts/                   게이트 본체. 도입하는 레포의 scripts/ 로 복사한다
  checkTcCoverage.mjs      qa.md ↔ 러너가 보고한 테스트 대조 (CLI)
  tcCoverage.mjs           위의 순수 함수
  changedTcIds.mjs         브랜치가 건드린 TC → Playwright --grep 패턴
  mutationSummary.mjs      살아남은 변형 요약, 점수 하한선
  metrics.mjs              주간 측정의 순수 함수
  weeklyMetrics.mjs        GitHub 기록을 읽어 주간 측정 출력, 이슈에 게시
  *.test.mjs               스크립트 자신의 unit test. 복사하지 않는다
templates/                 도입하는 레포의 루트에 그대로 복사한다
  .github/
    workflows/
      ci.yml               PR 게이트. frontendGates.yml 을 호출만 한다
      frontendGates.yml    게이트의 내용 (reusable workflow)
      verify.yml           바뀐 TC 의 e2e 를 mock 앱에서 (advisory)
      postDeploy.yml       배포 후 전체 e2e (repository_dispatch)
      nightly.yml          전체 mutation + flaky test 탐지
      weekly.yml           주간 측정을 이슈 댓글로
    actions/setup/         Node + npm ci
    CODEOWNERS             qa.md 와 고위험 경로는 지정 리뷰어 필수
    pull_request_template.md
  tc.config.json           check:tc 가 읽는 경로 설정
  .dependency-cruiser.cjs  import 규칙 예시
  stryker.config.json      mutation 대상 예시
  .gitattributes           qa.md 를 union merge 로
  docs/qa.example.md       TC 표 형식 예시
docs/
  adopting.md              기존 레포에 넣는 법
  operating.md             주간 루프, 게이트를 추가하고 올리는 기준, 다음 후보
  worklog.md               만들면서 각 단계가 실제로 잡은 것
.github/workflows/ci.yml   이 레포 자신의 CI. 스크립트의 unit test 만 돈다
playground/                git 제외. 하네스를 설치해 보는 로컬 데모 앱
```

`templates/.github/` 의 워크플로는 이 레포에서 실행되지 않는다. 앱이 없으므로 여기 `.github/` 에 두면 전부 실패한다.

## 사용

기존 레포에 넣는 절차는 [docs/adopting.md](docs/adopting.md)에 있다. 요약하면 `scripts/*.mjs`(테스트 제외)와 `templates/` 의 내용을 복사하고, 워크플로가 부르는 npm 스크립트를 맞추고, 레포의 배치에 맞게 설정 몇 곳을 고친다. 워크플로 파일만으로는 머지가 막히지 않으므로 브랜치 보호 설정도 같이 한다.

도입하는 레포의 전제: Node 22, npm, Vitest, Playwright, 기본 브랜치 `main`. Jest 는 지원하지 않는다.

이 레포 자체를 고칠 때:

```bash
npm ci
npm test                # 게이트 스크립트의 unit test
npm run test:mutation   # 스크립트의 mutation test
```

## 검증한 것과 하지 않은 것

아래는 구조를 나누기 전, 데모 앱과 스크립트가 한 레포에 있던 상태에서 확인한 것이다.

| 항목 | 상태 |
| --- | --- |
| `npm run gates`, `npm run build` | 로컬에서 통과 확인 (Node 22) |
| unit test 91건(스크립트 53건 포함), e2e 2건(mock 앱, Chromium) | 로컬에서 통과 확인 |
| `check:tc`, dependency-cruiser 가 위반을 막는 것 | 위반을 일부러 만들어 실패 확인 (위 출력, [worklog](docs/worklog.md)) |
| mock 이 꺼진 빌드에 고정 데이터가 없는 것 | 빌드 산출물 검색으로 확인 |
| mutation test | 로컬에서 실행. 96.80% |
| 주간 측정 | 집계 함수는 unit test. CLI 는 가짜 `gh` 로만 확인했다(페이지 넘김, 403 에서 실패, 이슈 찾기와 게시). 고쳐 쓰기 전 버전은 실제 GitHub 기록을 읽어 표를 냈지만, 지금 버전은 실제 API 응답으로 돌려 보지 못했다 |
| `templates/.github/` 의 워크플로 6개 | YAML 파싱만 확인. Actions 에서 한 번도 돌지 않았다. 필수 체크 이름도 미확인 |
| `postDeploy.yml` 의 배포 서버 대상 e2e | 대상 서버가 없어 실행하지 않았다 |

구조를 나눈 뒤에 다시 확인한 것:

| 항목 | 상태 |
| --- | --- |
| 스크립트의 unit test 53건, mutation test | 이 레포 루트에서 통과 확인. mutation 96.41% (변형 501개 중 483개 탐지) |
| [docs/adopting.md](docs/adopting.md) 의 복사 명령 | 데모 앱에 그대로 실행해 `gates`(unit 38건, TC 4건 연결)와 `build` 통과 확인. e2e 는 다시 돌리지 못했다 |
| 기존 레포에 넣는 절차 | 테스트와 CI 가 이미 있는 실제 레포에는 넣어 보지 않았다 |

만들지 않은 것: OpenAPI 에서 타입을 생성해 mock 을 검사하는 게이트, 겹치거나 모순되는 TC 를 찾는 야간 검사, 운영 오류를 이슈로 잇는 연결. 넣을 근거가 되는 신호와 함께 [docs/operating.md](docs/operating.md)에 후보로 적었다. 에이전트가 구현하고 리뷰하는 흐름은 범위 밖이다.

TC ID 로 머지를 막는 방식(`check:tc`)은 독자 설계다. 큰 팀의 관행으로 확인하지 못했고 효과를 잰 자료도 없다. 이 구조가 다른 방식보다 낫다는 측정도 없다. 확인한 것은 각 게이트가 의도한 종류의 문제를 실제로 막는다는 것까지다. 만드는 동안 어느 단계가 무엇을 잡았는지는 [docs/worklog.md](docs/worklog.md) 에 적었다.

## 확인한 버전

Node 22 · Vitest 5.1 · Playwright 1.65 · Stryker 10.1 · dependency-cruiser 18.9 · MSW 3.0 · Next.js 16.5 (데모 앱)
