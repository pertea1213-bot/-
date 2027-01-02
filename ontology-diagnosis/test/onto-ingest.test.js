'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { fromStatements, confirm, reject, judgementInput, traceAll } = require('../src/onto/ingest');
const M = load();

// 가상 결산서: 실제 기업 자료가 아님
const ST = {
  units: '원',
  values: { 매출액: { std: '매출액', label: '매출액', cur: 1000, prior: 900, sheet: '손익계산서' } },
  lines: [
    { label: '매출액', cur: 1000, prior: 900, sheet: '손익계산서', order: 0 },
    { label: '잡이익', cur: 5, prior: null, sheet: '손익계산서', order: 1 },
  ],
};

test('후보 그래프: 전부 미확인이고 원자료 위치로 100% 역추적된다', () => {
  const g = fromStatements(ST, { company: 'A사', file: 'f.xls' });
  assert.ok(g.nodes.every((n) => n.status === 'UNVERIFIED'));
  assert.ok(g.edges.every((e) => e.status === 'UNVERIFIED'));
  assert.strictEqual(g.nodes.filter((n) => n.type === 'record').length, 3); // 1000, 900, 5
  const t = traceAll(g);
  assert.deepStrictEqual([t.total, t.traced, t.missing.length], [3, 3, 0]);
  assert.match(g.origin['REC-0001'], /f\.xls \/ 손익계산서 \/ 1번째/);
  assert.ok(g.edges.some((e) => e.rel === 'refers_to' && e.to === 'MET-매출액'));
  assert.ok(!g.edges.some((e) => e.rel === 'refers_to' && e.from === 'REC-0003'), '표준 계정에 대응되지 않은 행은 지표에 연결하지 않음');
});

test('후보 그래프는 상위 모델 검증을 통과한다(미확인이므로 근거 위치 없이도 허용되지만 여기서는 있음)', () => {
  const r = validate(fromStatements(ST), M);
  assert.ok(r.ok, JSON.stringify(r.errors));
});

test('확정 전에는 판단 입력이 비어 있고 제외 사유가 남는다', () => {
  const g = fromStatements(ST);
  const j = judgementInput(g);
  assert.strictEqual(j.nodes.length, 0);
  assert.strictEqual(j.edges.length, 0);
  assert.ok(j.excluded.length === g.nodes.length + g.edges.length);
  assert.match(j.excluded[0].reason, /미확인/);
});

test('확정: 확인자·확인일 필수, 확정된 노드와 양끝이 확정된 관계만 판단 입력이 된다', () => {
  const g = fromStatements(ST);
  assert.throws(() => confirm(g, ['REC-0001'], {}), /확인자와 확인일/);
  assert.throws(() => confirm(g, ['ACT-company'], { by: '담당자', at: '2026-02-01' }), /근거 위치/);
  const g1 = confirm(confirm(g, ['REC-0001'], { by: '담당자', at: '2026-02-01' }), ['ACT-company'], { by: '담당자', at: '2026-02-01', source: '제출 서류 표지' });
  let j = judgementInput(g1);
  assert.deepStrictEqual(j.nodes.map((n) => n.id).sort(), ['ACT-company', 'REC-0001']);
  assert.strictEqual(j.edges.length, 0, '관계 자체가 아직 미확인');
  const g2 = confirm(g1, ['E-REC-0001-co'], { by: '담당자', at: '2026-02-01' });
  j = judgementInput(g2);
  assert.strictEqual(j.edges.length, 1);
  // 끝점이 미확정이면 관계를 확정해도 제외
  const g3 = confirm(g, ['E-REC-0002-co'], { by: '담당자', at: '2026-02-01' });
  assert.strictEqual(judgementInput(g3).edges.length, 0);
  assert.ok(validate(g2, M).ok);
  assert.strictEqual(g2.confirmations.length, 3);
});

test('확정은 원본을 바꾸지 않고, 없는 항목·근거 위치 없는 항목은 거부', () => {
  const g = fromStatements(ST);
  const before = JSON.stringify(g);
  confirm(g, ['REC-0001'], { by: 'x', at: '2026-02-01' });
  assert.strictEqual(JSON.stringify(g), before);
  assert.throws(() => confirm(g, ['NOPE'], { by: 'x', at: '2026-02-01' }), /없는 항목/);
  const g2 = { ...g, origin: {} };
  assert.throws(() => confirm(g2, ['REC-0001'], { by: 'x', at: '2026-02-01' }), /근거 위치/);
});

test('기각: 사유 필수, 후보와 연결된 관계가 함께 빠지고 이력이 남는다', () => {
  const g = fromStatements(ST);
  assert.throws(() => reject(g, ['REC-0003'], { by: 'x', at: '2026-02-01' }), /사유/);
  const r = reject(g, ['REC-0003'], { by: 'x', at: '2026-02-01', reason: '잡이익은 본 진단 대상 아님' });
  assert.ok(!r.nodes.some((n) => n.id === 'REC-0003'));
  assert.ok(!r.edges.some((e) => e.from === 'REC-0003'));
  assert.strictEqual(r.rejected[0].reason, '잡이익은 본 진단 대상 아님');
});
