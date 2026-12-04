# Worklog: 이 레포를 만들면서 각 단계가 잡은 것

> 이 기록은 데모 앱과 게이트 스크립트가 한 레포에 있던 때에 쓴 것이다. 지금 레포에는 게이트 본체만 있고, 아래에 나오는 `src/` · `test/` · `e2e/` · `docs/conjunction/` 은 레포에 넣지 않은 데모 앱의 경로다.

이 템플릿이 주장하는 흐름(TC → 구현 → gates → mutation → 분리된 검증)을 템플릿 자신에게 적용한 기록이다. 사례 하나이고 비교 대상이 없으므로 "이 방식이 낫다"의 근거는 아니다. 보여주는 것은 단계마다 잡는 문제의 종류가 달랐다는 것이다.

구현, 테스트, 리뷰는 AI 코딩 에이전트(Claude Code)가 했고, 설계와 범위 결정은 사람이 했다. 아래 수치와 출력은 전부 로컬(Node 22)에서 실제로 실행한 결과다.

## 순서

| # | 단계 | 한 일 | 결과 |
| --- | --- | --- | --- |
| 1 | 설계 | 단계별 검증, `Verify` 값, 게이트 목록, 폴더 규칙을 문서로 정함 | 구현 범위를 "AI 가 필요 없는 게이트 + mock 앱 + e2e + mutation"으로 자름 |
| 2 | TC | `docs/conjunction/qa.md` 에 TC 4건 작성 | 경계 포함 여부, 빈 입력, 요청 실패를 Expected Result 에 명시 |
| 3 | 구현 | 앱, MSW 핸들러, unit test, e2e, `checkTcCoverage` | 아래 "gates 가 잡은 것" |
| 4 | mock 앱 + e2e | `dev:mock` 을 띄워 Playwright 로 확인 | 아래 "e2e 가 잡은 것" |
| 5 | mutation | Stryker 전체 실행 | 92.31%. 아래 "mutation 이 잡은 것" |
| 6 | 분리된 리뷰 | 구현한 세션과 별개의 에이전트가 코드만 받아 리뷰. 우회 입력을 직접 만들어 실행 | Critical 2, Warning 8. 아래 "리뷰가 잡은 것" |
| 7 | 수정과 재검증 | 리뷰어의 우회 입력을 다시 넣어 막히는지 확인 | unit 71건, e2e 2건, mutation 97.87% |
| 8 | 수정에 대한 두 번째 리뷰 | 7번의 수정 커밋만 다시 리뷰 | Critical 1, Warning 5. 아래 "두 번째 리뷰가 잡은 것" |
| 9 | 수정과 재검증 | 같은 방식 | unit 78건, e2e 2건, mutation 96.67% |
| 10 | 세 번째 리뷰 | 9번의 수정 커밋만 리뷰. 범위를 "조용히 통과시키는 경로"와 실제로 걸릴 오탐으로 좁힘 | Critical 2, Warning 3. 아래 "세 번째 리뷰와 접근 변경" |
| 11 | 접근 변경 | 정규식 수정을 그만두고 러너 리포트 대조로 교체 | 세 번의 리뷰에서 나온 우회 입력을 전부 다시 넣어 확인 |
| 12 | 범위 재조정 | 에이전트 프롬프트 제거, 주간 측정과 운영 문서 추가 | unit 86건, e2e 2건, mutation 96.05% |
| 13 | 네 번째 리뷰와 수정 | 12번의 커밋만 리뷰. 같은 범위(조용한 통과, 오탐, 측정의 정의, 문서의 과장) | Critical 1, Warning 6. 아래 "네 번째 리뷰". 수정 뒤 unit 91건, mutation 96.80% |

## gates 가 잡은 것 (구현 중, 몇 초)

- **typecheck**: MSW 3 에서 `onUnhandledRequest` 옵션이 `onUnhandledFrame` 으로 바뀌어 있었다. 기억에 기대 쓴 코드를 타입이 막았다.
- **unit test**: 로딩 상태를 확인하는 테스트 하나가 틀린 단정이었다. `findByRole('status')` 는 로딩 문구에서 바로 resolve 되므로 건수 문구를 기다리지 않는다.

## build 와 e2e 가 잡은 것 (unit test 는 전부 통과한 상태에서)

- **build**: `msw/browser` 는 Node 조건에서 resolve 되지 않는다. 클라이언트 컴포넌트도 SSR 번들에 들어가므로 빌드가 실패했다. 워커를 `ssr: false` 동적 import 로만 불러오게 바꿨다.
- **e2e**: 화면에 "Mock API failed to start." 만 떴다. React StrictMode 가 effect 를 두 번 실행해 워커를 두 번 시작한 것이다. 시작을 한 번으로 묶었다(`test/msw/browser.ts`).

둘 다 jsdom 에서 도는 unit test 로는 나오지 않는 문제다.

## mutation 이 잡은 것 (gates, build, e2e 가 전부 초록인 상태에서)

| 살아남은 변형 | 비어 있던 것 |
| --- | --- |
| `body.every(isConjunction)` → `some` | 정상 행과 잘못된 행이 섞인 응답 |
| `input.trim()` → `input` | 공백만 입력했을 때 열린 경계가 아니라 0 이 되는 회귀 |
| `headers: { Accept }` → `{}` | 요청 헤더 |
| `split(/\r?\n/)` → `split(/\r\n/)` | 스크립트 테스트가 CRLF 입력만 썼음 |
| `/^([a-z0-9]+)…$/` 의 `^` · `$` 제거 | `Verify` 토큰이 통째로 일치하는지 |

테스트를 보강해 98.22% 가 됐다. 남은 변형은 `null > 5` 가 어차피 false 인 식의 동치 변형이 대부분이었다.

## 분리된 리뷰가 잡은 것 (mutation 98% 인 상태에서)

구현자는 자기 테스트가 통과하는 입력만 생각했다. 리뷰어는 게이트를 우회하는 입력을 만들어 돌렸다.

| 지적 | 재현 | 조치 |
| --- | --- | --- |
| `check:tc` 가 주석 속 ID, `it.skip`, `it.todo`, `test.fixme` 를 테스트로 셈 | 테스트 없는 TC 를 추가하고 주석 한 줄만 넣으면 통과 | 주석 줄 제외, skip 된 참조는 오류. 빈 본문 테스트는 여전히 통과하며 README 에 한계로 명시 |
| 표 형식이 조금 다르면 TC 가 조용히 빠짐 | 헤더 `TC-ID`, 표 중간 빈 줄, 줄 앞 `\|` 누락 | TC 행처럼 생겼는데 읽히지 않은 줄을 오류로. TC 0건인 파일도 오류 |
| mutation 이 생존 변형이 있어도 항상 exit 0 | 테스트를 skip 하고 Stryker 실행 | `mutationSummary.mjs` 로 생존 변형을 job summary 에 적고, nightly 는 80% 하한선 |
| `verify.yml` 이 소스만 바꾼 PR 에서 아무것도 안 돌림 | `dcaRange.ts` 만 수정하면 패턴이 빈 문자열 | 바뀐 파일 옆 테스트의 TC 까지 포함, `qa.md` 에 있는 ID 만 남김 |
| README 의 필수 체크 이름이 실제와 다름 | reusable workflow 는 `gates / static` 으로 보고 | job 이름 단순화, README 수정. Actions 에서의 확인은 남음 |
| PR mutation 의 변경 파일 탐지가 폴더 최상위 파일을 놓침 | git pathspec 의 `**/` | `:(glob)` 사용 |
| mock 코드와 고정 데이터가 프로덕션 번들에 들어감 | 빌드 산출물에서 고정 데이터 문자열 검색 | 빌드 시점 alias 로 대체 모듈 연결. 재검색으로 0건 확인 |
| `postDeploy.yml` 이 배포된 커밋이 아닌 HEAD 의 스펙으로 돌고 결과를 돌려주지 않음 | 코드 근거 | `client_payload.sha` 로 체크아웃, 문서의 주장을 낮춤 |
| 구분 행 `\|-\|-\|`, 코드펜스 안의 표에서 오탐 | 실행 | 정규식 수정, 코드펜스 건너뜀(이 수정이 새 구멍을 만들었다. 아래) |
| TC 의 Expected Result 중 일부를 어떤 테스트도 단정하지 않음 | 음수 입력 문구, 잘못된 200 응답의 화면 | 컴포넌트 테스트 추가 |

mock 번들 문제는 첫 수정(삼항식 안의 `dynamic()`)이 통하지 않았다. 다시 빌드해 검색하니 문자열이 그대로 있었고, alias 방식으로 바꾼 뒤에야 0건이 됐다. 고쳤다고 적기 전에 같은 방법으로 다시 확인해야 한다는 사례다.

### 수정 뒤 재현 (실제 출력)

주석 한 줄로 우회하려는 경우:

```
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 e2e 가 있는데 이 ID 의 e2e 테스트가 없음
```

`it.todo` 와 `test.fixme` 로 우회하려는 경우:

```
  ✗ src/utils/conjunction/dcaRange.test.ts:54 TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음
  ✗ e2e/conjunction.spec.ts:42 TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음
```

표 중간에 빈 줄이 낀 경우:

```
  ✗ docs/conjunction/qa.md:18 TC 행처럼 보이지만 TC 표로 읽히지 않아 검사되지 않음 (헤더의 "TC ID" 칸, 표 중간의 빈 줄, 줄 앞의 | 확인)
```

## 두 번째 리뷰가 잡은 것 (첫 리뷰의 수정에 대해)

수정이 새 구멍을 만들었다. 수정한 코드를 다시 리뷰받지 않았다면 그대로 나갔을 것이다.

| 지적 | 재현 | 조치 |
| --- | --- | --- |
| 코드펜스를 건너뛰게 한 수정이, 닫히지 않은 펜스(또는 한 줄짜리 ```` ```cmd``` ````) 뒤의 TC 를 전부 조용히 버림 | 그런 문단 뒤에 테스트 없는 TC 를 넣으면 통과 | 펜스를 특별히 다루지 않는다. 예시 표가 실제 TC 로 읽혀 시끄럽게 실패하는 쪽을 택함 |
| skip 탐지가 같은 줄의 글자만 봄 | `it.each([` 를 `it.skip.each([` 로 바꾸면 3건이 skip 되는데 통과. 반대로 제목에 "it.skip" 이 들어간 정상 테스트는 오탐 | 호출부만 보고, 제목이 다음 줄에 오는 경우를 따라감. `describe.skip` 과 본문 안 `test.skip()` 은 못 잡으며 README 에 한계로 명시 |
| 주석 제외가 줄 머리 표식에만 동작 | 여러 줄 블록 주석 안의 테스트를 셈 | 블록 주석 상태를 줄 사이에 추적 |
| "TC 행처럼 생긴 줄" 탐지가 ID 가 첫 칸일 때만 동작 | `No` 칸이 앞에 오는 표에서 빈 줄 뒤의 행이 조용히 빠짐 | 어느 칸이든 TC ID 만 든 칸이 있으면 탐지 |
| 테스트만 약화한 PR 에서는 PR mutation 이 돌지 않음 | 변경 파일 목록에서 테스트 파일을 빼고 있었음 | 바뀐 테스트의 옆 소스를 대상에 포함 |
| `cancel-in-progress: false` 여도 같은 그룹의 대기 실행은 취소됨 | GitHub 문서의 동작 | main push 는 커밋마다 그룹을 나눔 |

수정 뒤 재현:

```
== 닫히지 않은 펜스 뒤의 TC
  ✗ docs/conjunction/qa.md:24 TC-conjunction-new-thing: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음
== it.skip.each
  ✗ src/components/conjunction/ConjunctionSearch.test.tsx:41 TC-conjunction-search-dca-invalid: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음
== describe.skip (알려진 한계)
check:tc 통과: TC 4건, unit 참조 24건, e2e 참조 2건
```

이 수정으로 스크립트가 늘면서 mutation 점수가 97.87% 에서 95.24% 로 내려갔다. 새로 쓴 주석 처리 코드에 테스트가 부족했던 것이고, 살아남은 변형을 읽어 테스트 2건을 더해 96.67% 가 됐다. 점수가 내려간 것 자체가 "새 코드에 테스트가 덜 붙었다"는 신호로 쓰였다.

## 세 번째 리뷰와 접근 변경

두 번째 수정도 새 구멍을 만들었다.

| 지적 | 재현 |
| --- | --- |
| 블록 주석 추적이 문자열 속의 `/*` 에 열림 | `const GLOB = 'src/*'` 한 줄 뒤의 `it.skip.each` 가 인정됨. 반대로 `page.route('**/api/*', …)` 를 쓴 정상 e2e 는 "테스트 없음"으로 실패 |
| skip 탐지를 "첫 따옴표 앞"으로 좁힌 탓에 한 줄짜리 skip 을 놓침 | `for (const n of ['a']) it.skip(...)` 가 인정됨. 직전 커밋은 잡던 것 |
| 닫힌 `test.skip(cond)` 호출 뒤의 정상 테스트를 skip 으로 오판 | 본문 안 조건부 skip 다음에 반복문으로 만든 테스트가 오면 실패 |
| TC 행 탐지를 모든 칸으로 넓힌 탓에 변경 이력 표가 걸림 | `\| 날짜 \| TC-a-one \| 변경 \|` |
| PR mutation 대상이 `.test.tsx` 와 삭제된 테스트를 놓침 | 임시 레포에서 스크립트 실행 |

세 번 연속으로 "수정이 다른 입력을 뚫리게 했다"가 나왔다. 원인은 개별 정규식이 아니라, JavaScript 소스를 줄 단위 정규식으로 읽어 "실행되는 테스트"를 추측한다는 접근이었다. 첫 리뷰가 이미 러너의 JSON 결과와 대조하라고 제안했는데 범위가 크다고 미뤘고, 그 판단이 틀렸다.

바꾼 것: `check:tc` 가 소스를 읽지 않는다. unit 은 Vitest JSON 리포트의 테스트 제목과 상태를, e2e 는 `playwright test --list --reporter=json` 의 목록과 `expectedStatus` 를 본다. 주석, 문자열, 블록 주석, skip 호출 형태를 추측하던 코드는 전부 지웠다. 그 결과 전에는 한계로 적어 두었던 `describe.skip` 도 잡힌다.

세 번의 리뷰에서 나온 입력을 다시 넣은 결과:

```
== 문자열 속 /* + it.skip.each, 한 줄 describe 안의 skip, 반복문 skip, describe.skip
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음 ("[TC-conjunction-new-thing] matches **/a.ts")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음 ("new thing [TC-conjunction-new-thing] does it")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음 ("[TC-conjunction-new-thing] a")
  ✗ src/utils/conjunction/zz.test.ts TC-conjunction-new-thing: skip/todo/fixme 된 테스트는 TC 의 테스트로 인정하지 않음 ("suite [TC-conjunction-new-thing] inside")
== 오탐이던 입력 (page.route('**/api/*'), 주석 속 /api/*)
check:tc 통과: TC 4건, unit 테스트 35건, e2e 테스트 2건이 TC 에 연결됨
== 주석에만 ID 를 적은 경우
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음
```

이 시점에는 남은 한계를 둘로 적었다(본문이 빈 테스트, Playwright 본문 안의 조건부 `test.skip()`). 네 번째 리뷰에서 이 목록이 모자랐다는 것이 드러났다.

TC 행 탐지는 "TC 표에서 떨어져 나간 행"과 "헤더 오타"만 잡도록 좁혔다. 헤더가 멀쩡한 다른 표(변경 이력 등)는 건드리지 않는다.

## 네 번째 리뷰

접근을 바꾼 커밋도 리뷰에서 문제가 나왔다. 이번에는 정규식의 구멍이 아니라 "러너에게 묻는다"가 어디까지 사실인지였다.

| 지적 | 재현 | 처리 |
| --- | --- | --- |
| Playwright 의 훅 안 skip, describe 범위 조건 skip 이 통과 | 목록(`--list`)에는 정상 테스트로 나온다. 유일한 프로젝트가 chromium 인데 `browserName === 'chromium'` 조건으로 skip 해도 exit 0 | PR 에서는 못 잡는다고 문서를 고쳤다. nightly 가 e2e 를 실제로 돌린 결과 리포트로 다시 대조한다(`--e2e-report`) |
| 오래된 unit 리포트 검사가 "더 새로운 테스트 파일"만 봄 | 테스트 파일 삭제, 비테스트 소스 수정, `vitest.config.ts` 변경, 실패한 실행의 리포트가 모두 통과 | 입력 파일 전체의 mtime, 디스크와 리포트의 파일 목록 비교, 리포트의 `success` 확인 |
| `test.fail` 이 TC 의 테스트로 인정됨 | 본문이 `expect(1).toBe(2)` 뿐이어도 통과 | 실행 결과 리포트에서는 인정하지 않는다. 목록에서는 보이지 않는다. Vitest 의 `it.fails` 는 리포트에 표시가 없어 한계로 적었다 |
| e2e 스펙이 없는 레포에서 실패 | Playwright 가 "No tests found"로 exit 1 | 빈 목록으로 본다. e2e 가 필요한 TC 가 있으면 대조에서 걸린다 |
| 스펙 최상위의 `console.log` 한 줄에 JSON 파싱 실패 | stdout 에 섞임 | JSON 을 파일로 받는다 |
| CI 첫 실행 실패율이 정의와 다름 | re-run 된 실행이 통째로 빠짐, 기간 전에 열린 PR 의 push 를 첫 실행으로 셈, 취소된 실행이 분모에 성공처럼 들어감, 포크의 같은 브랜치 이름이 합쳐짐 | "그 주에 열린 PR 마다, 열린 뒤 처음 끝까지 돈 실행"으로 다시 정의. 정의와 추정인 부분은 `docs/operating.md` |
| 주간 CLI 가 오류와 100건 초과를 삼킴 | 403 에도 exit 0 으로 빈 표를 게시, 이슈가 100건을 넘으면 매주 새 이슈 생성, 2페이지를 읽지 않음 | 404 만 0건으로 보고 나머지는 실패. 페이지를 이어서 읽고, API 상한(실행 1,000건)에 닿으면 실패 |

수정 뒤 같은 입력을 다시 넣었다.

```
== 훅 skip · describe 범위 조건 skip · test.fail 을 넣고, 목록 모드 (PR)
check:tc 통과: TC 5건, unit 테스트 35건, e2e 테스트 5건이 TC 에 연결됨
== 같은 레포, 실제 실행 결과 (nightly)
  ✗ docs/conjunction/qa.md:17 TC-conjunction-new-thing: Verify 에 e2e 가 있는데 이 ID 의 e2e 테스트가 없음
  ✗ e2e/zz.spec.ts:11 TC-conjunction-new-thing: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("[TC-conjunction-new-thing] @smoke expected fail")
  ✗ e2e/zz.spec.ts:5 TC-conjunction-new-thing: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("cond [TC-conjunction-new-thing] @smoke describe-scope skip")
  ✗ e2e/zz.spec.ts:9 TC-conjunction-new-thing: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("hooked [TC-conjunction-new-thing] @smoke hook skipped")
== 테스트 파일 삭제
  ✗ reports/unit.json 에 있는 src/utils/conjunction/dcaRange.test.ts 이 디스크에 없음. npm run test 를 다시 돌린다
== 비테스트 소스 수정
  ✗ src/utils/conjunction/dcaRange.ts 이 reports/unit.json 보다 새로움. npm run test 를 다시 돌린다
== vitest include 를 좁히고 다시 실행
  ✗ src/components/conjunction/ConjunctionSearch.test.tsx 이 reports/unit.json 에 없음. 러너가 이 파일을 돌리지 않았다 (vitest 의 include/exclude 확인)
== 실패하는 테스트를 넣고 check:tc 만 실행
  ✗ reports/unit.json 은 실패한 실행의 리포트임. unit 테스트를 통과시킨 뒤 다시 돌린다
== e2e 스펙 없음, 모든 TC 가 unit
check:tc 통과: TC 4건, unit 테스트 35건, e2e 테스트 0건이 TC 에 연결됨
```

첫 블록이 이 템플릿의 현재 한계다. 실행 중에 정해지는 skip 은 PR 을 통과하고, 다음 nightly 에서 드러난다.

주간 CLI 는 가짜 `gh` 로 확인했다: actions API 가 403 이면 exit 1, 100건이 꽉 찬 페이지 뒤에 2페이지를 요청, 이슈 2페이지에 있는 "Weekly metrics"를 찾아 거기에 게시. 고쳐 쓴 CLI 를 실제 GitHub 기록으로 돌려 보지는 못했다(이 작업 환경에서 조회가 막혔다). 그래서 PR 응답의 `head.repo` 를 읽는 부분은 실제 응답으로 확인되지 않았다. re-run 이 `run_attempt` 로 어떻게 오는지, 포크의 `head_repository` 값은 확인하지 못했다.

다섯 번째 리뷰(이 수정 커밋 대상)는 Critical 없이 Warning 4건을 냈다. CI 와 nightly 의 실제 순서에서는 조용한 통과도 오탐도 찾지 못했고, 나온 것은 `check:tc` 를 단독으로 돌릴 때의 경로였다.

- `--e2e-report` 에 경로가 빠지면 목록 모드로 조용히 돌았다. 지금은 exit 2. 여섯 번째 리뷰가 `--e2e-report=경로` 형식과 오타(`--e2e-reprot`)는 여전히 통과한다고 짚어서, 모르는 인자를 전부 거부하도록 `parseArgs` 로 바꿨다.
- 비테스트 소스를 지우면 오래된 리포트로 통과했다. 디렉터리의 mtime 도 본다. 대가로 에디터의 swap 파일이나 `.DS_Store` 가 생겼다 지워져도 "리포트가 오래됨"으로 실패한다. `npm run test` 를 다시 돌리면 풀리고, CI 에는 영향이 없다.
- `unitInputs` 의 없는 경로를 무시했다. 지금은 실패.
- 실행 목록이 API 상한 1,000건에 닿으면 조용히 잘렸다. 지금은 실패.

고치지 않고 남긴 것: e2e 실행 리포트에는 신선도 검사가 없다. `--grep` 으로 일부만 돌린 리포트를 넘기면 나머지 TC 가 "테스트 없음"으로 실패한다(현재 워크플로는 그렇게 쓰지 않는다).

## 범위 재조정

처음에는 에이전트 프롬프트 세 개(TC 작성, 구현, 검증)를 같이 넣었다. 에이전트가 구현하고 다른 에이전트가 리뷰하는 흐름은 별도의 하네스가 이미 하는 일이고, 여기 넣은 것은 eval 도 측정도 없는 초안이었다. 뺐다.

대신 레포 쪽에서 계속 도는 것을 채웠다: 주간 측정(`weekly.yml`, `scripts/weeklyMetrics.mjs`)과 그 숫자로 게이트를 고쳐 가는 절차(`docs/operating.md`). 집계 함수는 unit test 와 mutation 대상이고, CLI 는 실제 레포의 기록을 읽어 표가 나오는 것까지 확인했다. 이슈에 게시하는 경로와 워크플로는 실행해 보지 않았다.

## 단계별로 본 것

| 단계 | 잡은 문제의 종류 | 못 잡은 것 |
| --- | --- | --- |
| typecheck, unit | 틀린 API 사용, 틀린 단정 | 브라우저와 빌드에서만 나오는 문제 |
| build, e2e | SSR 번들, StrictMode, Service Worker | 테스트가 무엇을 검증하지 않는지 |
| mutation | 검증하지 않는 테스트 | 게이트 스크립트의 설계상 구멍, 문서와 코드의 불일치 |
| 분리된 리뷰 | 게이트 우회 경로, 문서의 과장, 설정 실수 | Actions 에서 실제로 도는지 |
| 수정에 대한 재리뷰 (2회) | 수정이 새로 만든 구멍, 수정의 과장된 설명. 두 번 다 나왔다 | 같음 |

## 반영하지 않은 리뷰 의견

- 러너의 JSON 결과로 대조하기: 처음에는 범위가 크다고 미뤘다가 세 번째 리뷰 뒤에 반영했다. 빈 본문 테스트는 이 방식으로도 막지 못한다.
- Actions 를 SHA 로 고정하고 Dependabot 추가: 하지 않았다.
- 접근성(오류가 난 입력만 `aria-invalid`, status 영역을 하나로 유지), 숫자 입력 형식 제한(`0x10`, `1e3` 허용 중): 하지 않았다.

## 아직 모르는 것

- GitHub Actions 워크플로 6개는 한 번도 실행되지 않았다. 필수 체크의 실제 이름도 첫 실행 뒤에 확인해야 한다.
- 다섯 번째 리뷰의 지적을 반영한 코드는 다시 리뷰받지 않았다.
- 실행 중에 정해지는 Playwright skip 은 PR 을 통과한다. nightly 의 재대조는 로컬에서 같은 명령으로 확인했고, Actions 에서는 돌려 보지 않았다.
