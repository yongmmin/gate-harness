# CLAUDE.md

짧은 지도다. 이 레포는 기존 프론트엔드 레포에 끼워 넣는 게이트 묶음이고, 앱 코드는 없다.

## 배치

| 경로 | 두는 것 |
| --- | --- |
| `scripts/` | 게이트 본체. 순수 함수(`tcCoverage.mjs`, `metrics.mjs`)와 그것을 부르는 CLI. 테스트는 옆의 `*.test.mjs` |
| `templates/` | 도입하는 레포의 루트에 그대로 복사하는 파일. 워크플로, 설정 예시, `qa.md` 예시 |
| `.github/workflows/ci.yml` | 이 레포 자신의 CI. `templates/.github/` 의 워크플로는 여기서 실행되지 않는다 |
| `docs/` | `adopting.md`(넣는 법), `operating.md`(운영), `worklog.md`(만든 경과) |
| `playground/` | git 제외. 로컬 전용 데모 앱. `docs/adopting.md` 의 절차대로 하네스를 설치해 쓴다 |

## 끝내기 전에

- `npm test` 를 통과시킨다. 실패하면 테스트를 지우지 말고 원인을 고친다.
- `scripts/` 나 `templates/` 를 바꿨으면 `playground/` 에 다시 복사해 `npm run gates` 가 도는지 본다. 복사 명령은 `docs/adopting.md` 에 있다.
- 게이트의 판정을 바꿨으면 위반을 일부러 만들어 실패하는 것을 확인한다.

## 규칙

- 스크립트는 Node 내장 모듈만 쓴다. 도입하는 레포에 의존성을 늘리지 않는다.
- 스크립트는 `process.cwd()` 를 레포 루트로 본다. 경로는 `tc.config.json` 으로 받고 하드코딩을 늘리지 않는다.
- `templates/` 의 파일은 복사된 자리에서 동작해야 한다. 이 레포 안의 경로에 기대지 않는다.
- 도입 절차가 바뀌면 `docs/adopting.md` 와 README 의 "사용" 을 같이 고친다.
