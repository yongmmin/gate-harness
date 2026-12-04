# QA Test Sheet (예시)

이 파일은 형식 예시다. `check:tc` 는 이름이 `qa.md` 인 파일만 읽으므로 이 파일은 검사하지 않는다.
쓸 때는 `docs/{domain}/qa.md` 로 만들고 아래 표를 채운다.

- TC ID 는 순번이 아니라 `TC-{domain}-{feature-slug}` 다. 두 브랜치가 같은 번호를 집지 않는다.
- 새 TC 는 파일 끝에 추가한다. `Result` 는 실제로 수행한 뒤에만 채운다.
- `Verify` 에 적을 수 있는 값: `unit`, `e2e`, `smoke`, `agent`, `manual (사유)`.

| TC ID | Test Case | Pre-Condition | Test Steps | Expected Result | Priority | Verify | Result |
| --- | --- | --- | --- | --- | --- | --- | --- |
| TC-order-list-load | 목록 첫 로드 | 없음 | `/orders` 진입 | 로딩 상태가 보인 뒤 주문 목록이 표에 나온다 | High | unit, smoke | - |
| TC-order-filter-date | 날짜 범위 필터 | 목록이 로드됨 | 시작일과 종료일 입력 → Search | 그 범위로 목록을 다시 요청한다. 경계일 포함 | High | unit, e2e | - |
