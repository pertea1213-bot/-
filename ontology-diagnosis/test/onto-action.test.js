'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { diagnose } = require('../src/onto/diagnose');
const A = require('../src/onto/action');
const M = load();
const obs = { source: 'R1', confirmedBy: '담당자', confirmedAt: '2026-01-05' };
const N = (id, type, extra = {}) => ({ id, type, name: id, status: 'OBSERVED', ...obs, ...extra });
const G0 = () => ({ nodes: [N('U1', 'thing'), N('U2', 'thing'), N('U3', 'thing'), N('M1', 'metric', { attrs: { baseline: 10, target: 4, direction: 'down' } })], edges: [] });

const planned = () => A.addAction(G0(), { id: 'A1', name: '수선', targets: ['U1', 'U2'], owner: '김', due: '2026-03-01' });
const approved = () => A.approve(planned(), 'A1', { by: '책임자', at: '2026-02-01', scopeIds: ['U1', 'U2'], validUntil: '2026-03-31', source: '승인서 1' });

test('계획은 실적이 아니다: 등록된 조치는 PLANNED이고 판단 근거가 되지 않는다', () => {
  const g = planned();
  assert.strictEqual(g.nodes.find((n) => n.id === 'A1').status, 'PLANNED');
  assert.ok(g.edges.filter((e) => e.rel === 'targets').every((e) => e.status === 'PLANNED'));
  assert.ok(validate(g, M).ok);
});

test('승인 없이 착수하면 차단', () => {
  assert.throws(() => A.start(planned(), 'A1', { at: '2026-02-02' }), /승인이 없습니다/);
});

test('승인은 승인자·일자·근거·범위 목록이 있어야 한다', () => {
  assert.throws(() => A.approve(planned(), 'A1', { by: '책임자', at: '2026-02-01', scopeIds: ['U1'] }), /source/);
  assert.throws(() => A.approve(planned(), 'A1', { by: '책임자', at: '2026-02-01', source: 's' }), /범위/);
  assert.throws(() => A.approve(planned(), 'A1', { by: '책임자', at: '2026-02-01', source: 's', scopeIds: ['ZZ'] }), /없는 항목/);
});

test('승인 범위가 대상 전부를 덮지 못하면 착수 차단(범위 밖 대상 표시)', () => {
  const g = A.approve(planned(), 'A1', { by: '책임자', at: '2026-02-01', scopeIds: ['U1'], source: 's' });
  assert.throws(() => A.start(g, 'A1', { at: '2026-02-02' }), /승인 범위 밖 대상: U2/);
});

test('승인 범위 안이면 착수 가능하고, 상태 규칙(담당자·이중 착수)을 지킨다', () => {
  const g = A.start(approved(), 'A1', { at: '2026-02-02' });
  assert.strictEqual(g.nodes.find((n) => n.id === 'A1').attrs.state, '진행');
  assert.throws(() => A.start(g, 'A1', { at: '2026-02-03' }), /착수할 수 없습니다/);
  const noOwner = A.approve(A.addAction(G0(), { id: 'A2', name: 'x', targets: ['U1'] }), 'A2', { by: 'b', at: '2026-02-01', scopeIds: ['U1'], source: 's' });
  assert.throws(() => A.start(noOwner, 'A2', { at: '2026-02-02' }), /담당자/);
  assert.ok(validate(g, M).ok);
});

test('철회·유효기간 경과 후에는 착수 차단', () => {
  const g = approved();
  assert.throws(() => A.start(g, 'A1', { at: '2026-04-01' }), /유효기간/);
  const r = A.revoke(g, 'DEC-A1-1', { by: '책임자', at: '2026-02-02', reason: '재검토' });
  assert.throws(() => A.start(r, 'A1', { at: '2026-02-03' }), /철회/);
  assert.throws(() => A.revoke(g, 'DEC-A1-1', { by: 'x', at: 'y' }), /reason/);
});

test('완료는 진행 중이어야 하고 근거·확인자·일자가 있어야 관측이 된다', () => {
  assert.throws(() => A.complete(approved(), 'A1', { at: '2026-02-20', evidence: '작업기록', by: '김' }), /진행 중이 아니라/);
  const run = A.start(approved(), 'A1', { at: '2026-02-02' });
  assert.throws(() => A.complete(run, 'A1', { at: '2026-02-20', by: '김' }), /evidence/);
  const done = A.complete(run, 'A1', { at: '2026-02-20', evidence: '작업기록 3', by: '김' });
  const a = done.nodes.find((n) => n.id === 'A1');
  assert.strictEqual(a.status, 'OBSERVED'); assert.strictEqual(a.attrs.state, '완료');
  assert.ok(validate(done, M).ok);
});

test('성과: 완료여도 실측이 없으면 "실측 없음", 활동만 있으면 성과 아님, 결과 1회는 경고', () => {
  const run = A.start(approved(), 'A1', { at: '2026-02-02' });
  const done = A.complete(run, 'A1', { at: '2026-02-20', evidence: 'w', by: '김' });
  assert.strictEqual(A.outcome(done, 'A1').verdicts[0].verdict, '실측 없음');
  const act = A.measure(done, { id: 'R-act', metricId: 'M1', actionId: 'A1', kind: 'activity', value: 60, period: '2026-02', source: 's', by: '김', at: '2026-02-21' });
  assert.match(A.outcome(act, 'A1').notes.join(' '), /활동 지표만/);
  const res = A.measure(act, { id: 'R1', metricId: 'M1', actionId: 'A1', kind: 'result', value: 7, period: '2026-03', source: '검사표', by: '김', at: '2026-03-05' });
  const o = A.outcome(res, 'A1');
  assert.strictEqual(o.verdicts[0].verdict, '개선(목표 미달)');
  assert.match(o.notes.join(' '), /1회뿐/);
  const two = A.measure(res, { id: 'R2', metricId: 'M1', actionId: 'A1', kind: 'result', value: 3, period: '2026-04', source: '검사표', by: '김', at: '2026-04-05' });
  assert.strictEqual(A.outcome(two, 'A1').verdicts[0].verdict, '목표 달성');
  const worse = A.measure(done, { id: 'R3', metricId: 'M1', actionId: 'A1', kind: 'result', value: 12, period: '2026-03', source: 's', by: '김', at: '2026-03-05' });
  assert.strictEqual(A.outcome(worse, 'A1').verdicts[0].verdict, '악화');
  assert.ok(validate(two, M).ok);
});

test('미완료 조치는 성과 판정 안 함, 측정에는 근거·확인자·숫자가 필요', () => {
  const g = approved();
  assert.match(A.outcome(g, 'A1').notes.join(' '), /완료되지 않은/);
  assert.throws(() => A.measure(g, { id: 'R', metricId: 'M1', kind: 'result', value: 1, period: 'p', by: 'x', at: 'y' }), /source/);
  assert.throws(() => A.measure(g, { id: 'R', metricId: 'M1', kind: 'result', value: 'x', period: 'p', source: 's', by: 'x', at: 'y' }), /숫자/);
  assert.throws(() => A.measure(g, { id: 'R', metricId: 'U1', kind: 'result', value: 1, period: 'p', source: 's', by: 'x', at: 'y' }), /metric/);
});

test('규칙을 우회해 그래프를 직접 고쳐도 진단 엔진이 승인 범위 밖 조치를 잡는다', () => {
  const g = A.start(approved(), 'A1', { at: '2026-02-02' });
  const hacked = { ...g, edges: [...g.edges, { id: 'E-x', rel: 'targets', from: 'A1', to: 'U3', scope: '조치 대상', status: 'OBSERVED', evidence: ['작업기록'], confirmedBy: '김', confirmedAt: '2026-02-10' }] };
  assert.ok(diagnose(hacked, M).findings.some((f) => f.code === 'P-ACTION-OUTSIDE-SCOPE' && /U3/.test(f.location)));
});

test('원본 그래프는 바뀌지 않는다', () => {
  const g = planned(); const s = JSON.stringify(g);
  A.approve(g, 'A1', { by: 'b', at: '2026-02-01', scopeIds: ['U1'], source: 's' });
  assert.strictEqual(JSON.stringify(g), s);
});
