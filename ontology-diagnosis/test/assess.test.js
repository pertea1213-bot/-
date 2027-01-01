'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const { readCorpus } = require('../src/loader');
const A = require('../src/assess');
const R = require('../src/assess/report');

const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));
const resp = (self, cons, evidence = {}) => ({ self, consultant: cons, evidence, warnings: [], found: 1 });
const all = (v) => Object.fromEntries(bank.items.map((i) => [i.id, v]));

test('문항 은행: 120문항 이상, 영역 5개, 모든 문항에 하위 영역·질문·개선 방향, ID 중복 없음', () => {
  assert.ok(bank.items.length >= 120);
  assert.strictEqual(new Set(bank.items.map((i) => i.id)).size, bank.items.length);
  for (const a of bank.areas) assert.ok(new Set(bank.items.filter((i) => i.area === a).map((i) => i.sub)).size >= 5, `${a}: 하위 영역 5개 이상`);
  assert.deepStrictEqual(bank.areas, ['인사', '마케팅', '생산', '품질', '재무']);
  for (const i of bank.items) { assert.ok(i.question && i.action && i.sub, i.id); assert.ok(bank.areas.includes(i.area), i.id); }
});

test('자체 3 vs 컨설턴트 1은 인식 차이로 표시하고, 1점 차이는 경고로 세지 않는다', () => {
  const r = A.analyze(bank, resp({ HR01: 3, HR02: 2 }, { HR01: 1, HR02: 1 }, { HR01: 'x', HR02: 'y' }));
  assert.ok(r.flagged.some((f) => f.id === 'HR01' && f.flags.some((x) => x.type === 'gap' && x.text.includes('더 후함'))));
  assert.ok(!r.flagged.some((f) => f.id === 'HR02'));
});

test('2점 이상인데 근거가 없으면 표시', () => {
  const r = A.analyze(bank, resp({ HR01: 2, HR02: 2 }, {}, { HR01: '평가표.xlsx' }));
  assert.ok(!r.flagged.some((f) => f.id === 'HR01'));
  assert.ok(r.flagged.some((f) => f.id === 'HR02' && f.flags[0].type === 'evidence'));
});

test('미응답은 0점이 아니다: 응답이 60% 미만인 영역은 종합을 내지 않는다', () => {
  const r = A.analyze(bank, resp({ HR01: 0, HR02: 0, HR03: 0 }, {}));
  const hr = r.areas.find((a) => a.area === '인사');
  assert.strictEqual(hr.score, null);
  assert.strictEqual(hr.band, '응답 부족');
  assert.ok(r.unanswered.includes('HR04'));
  const full = A.analyze(bank, resp(all(2), {}));
  assert.strictEqual(full.areas.find((a) => a.area === '인사').score, 2);
});

test('두 평가자가 모두 답하면 평균, 한쪽만 답하면 그 값', () => {
  const r = A.analyze(bank, resp({ HR01: 3, HR02: 3 }, { HR01: 1 }));
  assert.strictEqual(r.rows.find((x) => x.id === 'HR01').basis, 2);
  assert.strictEqual(r.rows.find((x) => x.id === 'HR02').basis, 3);
});

test('문서 점검·재무 데이터와 어긋나면 표시', () => {
  const gap = { results: [{ req: { id: 'HR01' }, status: '불일치' }, { req: { id: 'QA02' }, status: '미확인' }] };
  const finance = { blocked: false, ratios: [{ name: '매출액영업이익률', value: 1, unit: '%', status: '미흡', benchmark: { value: 3.5 } }] };
  const r = A.analyze(bank, resp({ HR01: 2, QA02: 3, FN03: 2 }, {}, { HR01: 'a', QA02: 'b', FN03: 'c' }), { gap, finance });
  const t = (id) => r.flagged.find((f) => f.id === id).flags.map((x) => x.type);
  assert.ok(t('HR01').includes('doc'));
  assert.ok(t('QA02').includes('doc'));
  assert.ok(t('FN03').includes('data'));
  assert.strictEqual(r.finance.score, 0);
});

test('우선 개선 항목: 종합 1.5 이하, 필수가 권장보다 먼저', () => {
  const r = A.analyze(bank, resp({ MK03: 0, HR07: 1, HR01: 3 }, {}));
  assert.deepStrictEqual(r.weak.map((w) => w.id), ['HR07', 'MK03']);
});

test('점수 파싱: 0~3 정수만, 그 밖은 미응답으로 처리', () => {
  assert.strictEqual(A.parseScore('2').v, 2);
  assert.strictEqual(A.parseScore('').v, null);
  assert.strictEqual(A.parseScore('5').bad, '5');
  assert.strictEqual(A.parseScore('2.5').bad, '2.5');
  assert.strictEqual(A.parseScore('abc').bad, 'abc');
});

test('양식 생성 → 채움 → 읽기 왕복, 점수 열 하나뿐이면 평가자 지정', async () => {
  const f = path.join(os.tmpdir(), `as-${process.pid}.xlsx`);
  await R.writeTemplate(bank, f, { withConsultant: false });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('진단문항'); ws.getCell('E2').value = 2; ws.getCell('F2').value = '규정집'; ws.getCell('E3').value = 7;
  await wb.xlsx.writeFile(f);
  const c = await readCorpus([{ file: f }]);
  fs.rmSync(f, { force: true });
  const r = A.readResponses(c.docs.flatMap((d) => d.tables), bank.items, 'consultant');
  assert.strictEqual(r.consultant.HR01, 2);
  assert.strictEqual(r.evidence.HR01, '규정집');
  assert.strictEqual(r.consultant.HR02, undefined);
  assert.ok(r.warnings.some((w) => w.includes('HR02')));
  assert.ok(!r.consultant.HR02 && !r.self.HR01, '작성법 시트와 다른 평가자 칸에 섞이지 않음');
});

test('보고서에 한계 고지와 확인 항목이 들어간다', () => {
  const r = A.analyze(bank, resp({ HR01: 3 }, { HR01: 1 }));
  assert.ok(R.toMarkdown(r).includes('통계 측정값이 아닙니다'));
  assert.ok(R.toHtml(r).includes('평가자 인식 차이'));
});

test('응답이 없는 하위 영역은 "미진단"으로 드러나고 종합 점수가 높게 보일 수 있다는 경고가 붙는다', () => {
  const subOf = (id) => bank.items.find((i) => i.id === id).sub;
  const hr = bank.items.filter((i) => i.area === '인사');
  const answered = Object.fromEntries(hr.filter((i) => i.sub === '평가').map((i) => [i.id, 3]));
  const r = A.analyze(bank, resp(answered, {}));
  const a = r.areas.find((x) => x.area === '인사');
  assert.ok(a.uncovered.includes('채용') && !a.uncovered.includes('평가'));
  assert.ok(subOf('HR01') === '평가');
  assert.ok(R.toMarkdown(r).includes('미진단'));
  assert.ok(R.toMarkdown(r).includes('종합에 반영되지 않았습니다'));
});
