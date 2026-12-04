// qa.md 의 TC 와 테스트 제목의 [TC ID] 를 대조하는 순수 함수들. 파일 시스템은 checkTcCoverage.mjs 가 맡는다.

export const VERIFY_KINDS = ['unit', 'e2e', 'smoke', 'agent', 'manual'];

// TC-{domain}-{feature-slug}: 도메인 뒤에 slug 가 적어도 한 마디 있어야 한다.
const TC_ID = 'TC-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)+';
const BRACKETED_ID = new RegExp(`\\[(${TC_ID})\\]`, 'g');
const BARE_ID = new RegExp(`\\b${TC_ID}\\b`, 'g');
const VALID_ID = new RegExp(`^${TC_ID}$`);
// 어느 칸이든 TC ID 하나만 든 칸이 있는 표 행. 백틱이나 굵게 표시로 감싼 것도 본다.
const LONE_ID_CELL = new RegExp(`^[\`*]*${TC_ID}[\`*]*$`);
// 줄 앞의 | 가 빠진 표 행: 첫 칸이 TC ID 다.
const STARTS_WITH_ID_CELL = new RegExp(`^\\s*[\`*]*${TC_ID}[\`*]*\\s*(?<!\\\\)\\|`);
const isTcIdHeader = (cell) => cell.toLowerCase().replace(/[^a-z]/g, '') === 'tcid';

/** `| a | b \| c |` → ['a', 'b | c'] */
const splitRow = (line) =>
  line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, '|'));

const isTableRow = (line) => line.trim().startsWith('|');
const isSeparatorRow = (cells) => cells.every((cell) => /^:?-+:?$/.test(cell));

/**
 * `unit, e2e` 또는 `manual (사유)` 를 읽는다. 괄호 안의 쉼표는 구분자로 보지 않는다.
 * @returns {{ kinds: string[], problems: string[] }}
 */
export const parseVerify = (cell) => {
  const kinds = [];
  const problems = [];
  const tokens = cell
    .split(/,(?![^(]*\))/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) problems.push('Verify 칸이 비어 있음');
  for (const token of tokens) {
    const match = /^([a-z0-9]+)(?:\s*\((.*)\))?$/.exec(token);
    const kind = match?.[1];
    if (!match || !VERIFY_KINDS.includes(kind)) {
      problems.push(`Verify 값 "${token}" 을 알 수 없음 (허용: ${VERIFY_KINDS.join(', ')})`);
      continue;
    }
    const reason = match[2]?.trim();
    if (kind === 'manual' && !reason) {
      problems.push('manual 은 자동화하지 못하는 사유가 필요함: manual (사유)');
    }
    if (kind !== 'manual' && match[2] !== undefined) {
      problems.push(`"${kind}" 에는 괄호 사유를 붙이지 않음`);
    }
    if (kinds.includes(kind)) problems.push(`Verify 값 "${kind}" 이 중복됨`);
    else kinds.push(kind);
  }
  return { kinds, problems };
};

/**
 * qa.md 한 파일에서 TC 행을 읽는다. `TC ID` 칸이 있는 표만 본다.
 * TC 행처럼 생겼는데 TC 표로 읽히지 않은 줄은 조용히 빠뜨리지 않고 오류로 낸다.
 * 코드펜스를 특별히 다루지 않는다. 펜스를 건너뛰면 닫히지 않은 펜스 뒤의 TC 가 전부 조용히 빠지기 때문이다.
 * 그래서 qa.md 안의 예시 표에는 실제 TC ID 형식을 쓰지 않는다.
 * @returns {{ cases: { id: string, kinds: string[], file: string, line: number }[], errors: string[] }}
 */
export const parseQaMarkdown = (markdown, file) => {
  const cases = [];
  const errors = [];
  const lines = markdown.split(/\r?\n/);
  let columns = null;

  lines.forEach((line, index) => {
    const where = `${file}:${index + 1}`;
    const reportDropped = () =>
      errors.push(
        `${where} TC 행처럼 보이지만 TC 표로 읽히지 않아 검사되지 않음 (표 중간의 빈 줄, 줄 앞의 | 확인)`,
      );
    if (!isTableRow(line)) {
      columns = null;
      if (STARTS_WITH_ID_CELL.test(line)) reportDropped();
      return;
    }
    const cells = splitRow(line);
    if (columns === null) {
      const headers = cells.map((cell) => cell.toLowerCase());
      const id = headers.indexOf('tc id');
      if (id === -1) {
        // 헤더 자리에 TC 행이 왔다: 빈 줄 등으로 표가 끊긴 것이다. 이어지는 행도 같이 보고한다.
        const orphan = cells.some((cell) => LONE_ID_CELL.test(cell));
        if (orphan) reportDropped();
        // "TC-ID", "TCID" 같은 헤더는 오타로 본다. 그 밖의 표(변경 이력 등)는 건드리지 않는다.
        if (cells.some(isTcIdHeader)) errors.push(`${where} TC 표의 헤더는 "TC ID" 로 적는다`);
        columns = { skip: true, orphan };
        return;
      }
      const verify = headers.indexOf('verify');
      if (verify === -1) errors.push(`${where} TC 표에 Verify 칸이 없음`);
      columns = { id, verify, skip: verify === -1 };
      return;
    }
    if (columns.skip) {
      if (columns.orphan && cells.some((cell) => LONE_ID_CELL.test(cell))) reportDropped();
      return;
    }
    if (isSeparatorRow(cells)) return;

    const id = cells[columns.id] ?? '';
    if (!VALID_ID.test(id)) {
      errors.push(`${where} TC ID "${id}" 형식이 잘못됨 (TC-{domain}-{feature-slug})`);
      return;
    }
    const { kinds, problems } = parseVerify(cells[columns.verify] ?? '');
    for (const problem of problems) errors.push(`${where} ${id}: ${problem}`);
    cases.push({ id, kinds, file, line: index + 1 });
  });

  return { cases, errors };
};

const idsIn = (text) => [...text.matchAll(BRACKETED_ID)].map((match) => match[1]);

/**
 * Vitest JSON 리포트(`vitest run --reporter=json`)에서 제목에 `[TC ID]` 가 든 테스트를 읽는다.
 * 소스의 글자가 아니라 러너가 실제로 수집한 테스트와 그 상태를 본다. 그래서 주석이나 문자열 속의 ID 는
 * 세지 않고, it.skip · it.todo · describe.skip · it.skip.each · 반복문 안의 skip 을 모두 skipped 로 안다.
 * @returns {{ id: string, smoke: boolean, skipped: boolean, file: string, title: string }[]}
 */
export const refsFromVitestReport = (report, root) =>
  report.testResults.flatMap((suite) => {
    const file = suite.name.startsWith(`${root}/`) ? suite.name.slice(root.length + 1) : suite.name;
    return suite.assertionResults.flatMap((test) =>
      idsIn(test.fullName).map((id) => ({
        id,
        smoke: false,
        skipped: test.status !== 'passed' && test.status !== 'failed',
        file,
        title: test.fullName,
      })),
    );
  });

// 실행 결과가 있으면 그 상태를, 없으면(목록) 선언된 기대 상태를 본다.
// test.fail 로 표시한 테스트는 "실패해야 통과"라서 TC 가 동작한다는 증거가 아니다.
const playwrightTestIsLive = (test) => {
  if (test.expectedStatus === 'skipped' || test.expectedStatus === 'failed') return false;
  const results = test.results ?? [];
  return results.length === 0 || results.some((result) => result.status !== 'skipped');
};

/**
 * Playwright JSON 리포트에서 같은 것을 읽는다. 두 가지 입력을 받는다.
 * - 목록(`playwright test --list`): 브라우저를 띄우지 않는다. 선언 시점에 정해지는 skip 만 보인다
 *   (test.skip('제목', …), test.fixme, test.describe.skip, 파일 범위의 test.skip(true)).
 *   실행 중에 정해지는 skip(훅 안의 test.skip, describe 범위의 조건 콜백, 본문 안의 test.skip)은 보이지 않는다.
 * - 실행 결과(`playwright test`): 실제로 skip 된 테스트와 test.fail 이 전부 보인다. nightly 가 이쪽을 쓴다.
 * smoke 는 제목의 `@smoke` 나 `{ tag: '@smoke' }` 둘 다 인정한다(러너가 같은 tags 로 준다).
 * @returns {{ id: string, smoke: boolean, skipped: boolean, file: string, title: string }[]}
 */
export const refsFromPlaywrightReport = (report, dir) => {
  const refs = [];
  const walk = (suite, parents) => {
    for (const spec of suite.specs ?? []) {
      const title = [...parents, spec.title].join(' ');
      for (const id of idsIn(title)) {
        refs.push({
          id,
          smoke: (spec.tags ?? []).includes('smoke'),
          skipped: !spec.tests.some(playwrightTestIsLive),
          file: `${dir}/${spec.file}:${spec.line}`,
          title,
        });
      }
    }
    // 파일 단위 suite 의 title 은 파일 이름이라 제목에 넣지 않는다.
    for (const child of suite.suites ?? []) walk(child, child.file && !child.line ? parents : [...parents, child.title]);
  };
  for (const suite of report.suites ?? []) walk(suite, []);
  return refs;
};

/**
 * 테스트 파일의 소스에서 `[TC ID]` 를 훑는다. changedTcIds 가 "이 파일이 어느 TC 에 닿는가"를 고를 때만 쓴다.
 * 무엇이 TC 의 테스트로 인정되는지는 이 함수가 아니라 위의 러너 리포트가 정한다.
 * @returns {string[]}
 */
export const scanSourceForTcIds = (source) => [...new Set(idsIn(source))];

/**
 * @param {{ cases: { id: string, kinds: string[], file: string, line: number }[],
 *           unitRefs: { id: string, skipped: boolean, file: string, title: string }[],
 *           e2eRefs: { id: string, smoke: boolean, skipped: boolean, file: string, title: string }[] }} input
 * @returns {string[]} 사람이 읽는 오류 목록. 비어 있으면 통과.
 */
export const findCoverageErrors = ({ cases, unitRefs, e2eRefs }) => {
  const errors = [];
  const byId = new Map();

  for (const testCase of cases) {
    const first = byId.get(testCase.id);
    if (first) {
      errors.push(
        `${testCase.file}:${testCase.line} ${testCase.id}: 같은 ID 가 ${first.file}:${first.line} 에 이미 있음`,
      );
      continue;
    }
    byId.set(testCase.id, testCase);
  }

  const live = (refs) => refs.filter((ref) => !ref.skipped);
  const unitIds = new Set(live(unitRefs).map((ref) => ref.id));
  const e2eIds = new Set(live(e2eRefs).map((ref) => ref.id));
  const smokeIds = new Set(live(e2eRefs).filter((ref) => ref.smoke).map((ref) => ref.id));

  for (const testCase of byId.values()) {
    const where = `${testCase.file}:${testCase.line} ${testCase.id}`;
    if (testCase.kinds.includes('unit') && !unitIds.has(testCase.id)) {
      errors.push(`${where}: Verify 에 unit 이 있는데 이 ID 의 unit test 가 없음`);
    }
    if (testCase.kinds.includes('e2e') && !e2eIds.has(testCase.id)) {
      errors.push(`${where}: Verify 에 e2e 가 있는데 이 ID 의 e2e 테스트가 없음`);
    }
    if (testCase.kinds.includes('smoke') && !smokeIds.has(testCase.id)) {
      errors.push(`${where}: Verify 에 smoke 가 있는데 제목에 @smoke 가 붙은 이 ID 의 e2e 테스트가 없음`);
    }
  }

  for (const ref of [...unitRefs, ...e2eRefs]) {
    if (ref.skipped) {
      errors.push(`${ref.file} ${ref.id}: 실행되지 않는 테스트(skip/todo/fixme/fail)는 TC 의 테스트로 인정하지 않음 ("${ref.title}")`);
    }
    if (!byId.has(ref.id)) {
      errors.push(`${ref.file} ${ref.id}: 테스트 제목의 ID 가 qa.md 에 없음 ("${ref.title}")`);
    }
  }

  return errors;
};

/**
 * `git diff --unified=0` 출력에서 추가되거나 바뀐 줄의 TC ID 를 모은다. 처음 나온 순서를 유지한다.
 * @returns {string[]}
 */
export const extractChangedTcIds = (diff) => {
  const ids = new Set();
  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    for (const match of line.matchAll(BARE_ID)) ids.add(match[0]);
  }
  return [...ids];
};

/** Playwright `--grep` 에 넘길 정규식. ID 가 없으면 빈 문자열. */
export const toGrepPattern = (ids) => (ids.length === 0 ? '' : `\\[(${ids.join('|')})\\]`);
