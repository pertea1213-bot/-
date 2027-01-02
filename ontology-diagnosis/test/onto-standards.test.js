'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../src/onto/model');
const { parseCsv } = require('../src/adapters/table');
const St = require('../src/onto/standards');
const { diagnose } = require('../src/onto/diagnose');
const M = load();

test('양식 예시는 그대로 변환되고 기존 표준 초안과 같은 요건(R1~R3)을 낸다', () => {
  const r = St.fromRows(parseCsv(St.templateCsv()), M);
  assert.deepStrictEqual(r.errors, []);
  assert.strictEqual(r.standard.requirements.length, 3);
  const r2 = r.standard.requirements.find((x) => x.id === 'R2');
  assert.deepStrictEqual(r2.when, { attr: 'state', in: ['진행', '완료'] });
  assert.strictEqual(r2.rel, 'permits_within_scope');
  assert.ok(r.standard.status.includes('미승인'));
  assert.ok(r.warnings.some((w) => /알 수 없는 열/.test(w)) === false);
});

test('변환된 표준이 진단 엔진에서 같은 발견을 낸다', () => {
  const std = St.fromRows(parseCsv(St.templateCsv()), M).standard;
  const obs = { source: 'R', confirmedBy: 'x', confirmedAt: '2026-01-01' };
  const g = { nodes: [{ id: 'J1', type: 'judgement', name: 'J1', status: 'OBSERVED', ...obs }], edges: [] };
  const codes = diagnose(g, M, { standards: [std] }).findings.map((f) => f.code);
  assert.ok(codes.includes('STD-USER:R1'));
  assert.ok(!codes.includes('STD-USER:R3'), '판정이 있으므로 존재 요건 충족');
});

test('검증: 모르는 유형·관계, 방향·유형 불일치, 중복 ID, 둘 다/둘 다 없음을 행 번호와 함께 보고', () => {
  const H = St.TEMPLATE_HEAD, row = (o) => H.map((h) => o[h] ?? '');
  const base = { '요건ID': 'X', '요건': 't', '원인': 'c', '반례': 'k', '확인질문': 'q', '개선방향': 'd', '출처': 's' };
  const run = (...rs) => St.fromRows([H, ...rs.map(row)], M).errors.join('\n');
  assert.match(run({ ...base, '대상유형(각각)': 'zzz', '필요관계': 'governed_by', '방향': 'out' }), /2행\(X\).*"zzz".*상위 모델에 없습니다/);
  assert.match(run({ ...base, '대상유형(각각)': 'judgement', '필요관계': '없는관계', '방향': 'out' }), /필요관계 "없는관계"/);
  assert.match(run({ ...base, '대상유형(각각)': 'judgement', '필요관계': 'governed_by', '방향': 'sideways' }), /방향은 out/);
  assert.match(run({ ...base, '대상유형(각각)': 'thing', '필요관계': 'governed_by', '방향': 'in' }), /들어올 수 없습니다/);
  assert.match(run({ ...base, '대상유형(각각)': 'judgement', '대상유형(존재)': 'judgement', '필요관계': 'governed_by', '방향': 'out' }), /하나만/);
  assert.match(run({ ...base }), /하나만/);
  assert.match(run({ ...base, '대상유형(존재)': 'judgement' }, { ...base, '대상유형(존재)': 'judgement' }), /중복/);
});

test('검증: 원인·반례·확인질문·개선방향이 비면 거부, 조건은 속성과 값이 함께', () => {
  const H = St.TEMPLATE_HEAD, mk = (o) => H.map((h) => o[h] ?? '');
  const ok = { '요건ID': 'X', '요건': 't', '대상유형(각각)': 'judgement', '필요관계': 'governed_by', '방향': 'out', '원인': 'c', '반례': 'k', '확인질문': 'q', '개선방향': 'd' };
  assert.strictEqual(St.fromRows([H, mk(ok)], M).errors.length, 0);
  for (const k of ['원인', '반례', '확인질문', '개선방향']) assert.ok(St.fromRows([H, mk({ ...ok, [k]: '' })], M).errors.length, k);
  assert.match(St.fromRows([H, mk({ ...ok, '조건속성': 'state' })], M).errors.join(), /함께/);
  const w = St.fromRows([H, mk(ok)], M).warnings.join();
  assert.match(w, /출처가 없습니다/);
});

test('열 구조 오류: 필수 열 누락, 알 수 없는 열 경고, 빈 표', () => {
  assert.match(St.fromRows([['요건ID', '요건']], M).errors.join(), /필수 열/);
  assert.match(St.fromRows([[]], M).errors.join(), /필수 열/);
  const H = [...St.TEMPLATE_HEAD, '메모'];
  const r = St.fromRows([H], M);
  assert.ok(r.warnings.some((w) => /"메모"/.test(w)));
  assert.match(r.errors.join(), /요건 행이 없습니다/);
});
