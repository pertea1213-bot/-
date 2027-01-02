'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { fromStatements, confirm, judgementInput } = require('../src/onto/ingest');
const { attachFinance } = require('../src/onto/finance');
const { diagnose } = require('../src/onto/diagnose');
const M = load();

// 가상 결산 요약(실제 기업 자료 아님)
const row = (label, cur, prior, sheet) => ({ label, cur, prior, sheet, order: 0 });
const mk = (list) => { const lines = list.map(([l, c, p, s], i) => ({ ...row(l, c, p, s), order: i })); return { units: '원', values: Object.fromEntries(lines.filter((l) => l.std !== 'x').map((l) => [l.label, { std: l.label, label: l.label, sheet: l.sheet }])), lines }; };
const ST = mk([['부채총계', 900, 800, '재무상태표'], ['자본총계', 100, 150, '재무상태표'], ['영업이익', 10, 90, '손익계산서'], ['이자비용', 8, 7, '손익계산서'], ['매출액', 1000, 1100, '손익계산서'], ['유동부채', 400, 500, '재무상태표']]);
const R = (name, value, status, rel = -30, bv = 100) => ({ name, value, unit: '%', status, rel, formula: 'f', benchmark: { value: bv } });
const rep = (over = {}) => ({
  benchmark: { industry: '제조업', size: '중소기업', stat: 'mean', years: ['2025'], sources: ['기준표'] },
  ratios: [R('부채비율', 900, '미흡', 200, 108), R('이자보상배율', 1.2, '미흡', -60, 3), R('매출액영업이익률', 1, '미흡', -70, 3.5)],
  decomposition: { available: true, warnings: [], operating: { delta: -80, bridge: [{ name: '매출 규모 변화(전기 마진 유지 가정)', delta: -8, shareOfChangePct: 10 }, { name: '매출총이익률 변화(마진 효과)', delta: -12, shareOfChangePct: 15 }, { name: '판관비 변화', delta: -60, shareOfChangePct: 75 }] },
    balance: { cash: { changePct: -70, ofCurrentLiabilitiesPct: 9 } } }, ...over });
const build = (r = rep()) => attachFinance(fromStatements(ST, { company: 'A사', file: 'f' }), r);

test('재무 산출 노드: 기준표 규칙을 적용받고 원자료 기록을 입력으로 가지며 전부 미확인이다', () => {
  const g = build();
  const j = g.nodes.find((n) => n.name === '부채비율');
  assert.strictEqual(j.type, 'judgement'); assert.strictEqual(j.status, 'UNVERIFIED');
  assert.ok(g.edges.some((e) => e.rel === 'governed_by' && e.from === j.id && e.to === 'RULE-benchmark'));
  const ins = g.edges.filter((e) => e.rel === 'uses_input' && e.from === j.id).map((e) => g.nodes.find((n) => n.id === e.to).attrs.label);
  assert.deepStrictEqual(ins.sort(), ['부채총계', '자본총계'].sort());
  const r = validate(g, M);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.warnings.filter((w) => w.code === 'C-JUDGE-RULE').length, 0);
});

test('분해 불일치면 분해 판정을 만들지 않는다, 계산 불가 비율은 건너뛴다', () => {
  const r = rep(); r.decomposition.warnings = ['영업이익 분해 합계(1)가 보고된 영업이익 변화(2)와 다릅니다.']; r.ratios.push({ name: '유동비율', value: null, skipped: 'x' });
  const g = build(r);
  assert.ok(!g.nodes.some((n) => n.id === 'JDG-op-bridge'));
  assert.ok(!g.nodes.some((n) => n.name === '유동비율'));
});

test('재무 패턴: 부채·이자부담, 판관비 주도 감소, 현금 급감, 수익성 전반 미흡이 일치하고 전부 확정 아님(중)', () => {
  const f = diagnose(build(), M).findings;
  const codes = f.map((x) => x.code);
  for (const c of ['F-LEVERAGE-COVERAGE', 'F-SGA-DRIVEN', 'F-CASH-SQUEEZE']) assert.ok(codes.includes(c), c);
  assert.ok(!codes.includes('F-MARGIN-DECLINE'), '마진 효과 15%는 30% 미만');
  assert.ok(!codes.includes('F-PROFIT-WEAK'), '총자산순이익률이 없으므로 불일치');
  for (const x of f.filter((y) => y.code.startsWith('F-'))) { assert.strictEqual(x.confirmed, false); assert.strictEqual(x.strength, '중'); assert.ok(x.chain.length >= 2 && x.counter && x.confirm.length); }
  assert.ok(!codes.includes('P-JUDGE-UNCONFIRMED-INPUT'), '미확인 산출 자체가 이미 미확인이라 중복 경고 안 함');
});

test('조건 경계: 상태가 유사·주의 정도면 일치하지 않고, 판관비 비중 49%는 일치하지 않는다', () => {
  const r = rep(); r.ratios[1] = R('이자보상배율', 3, '유사'); r.decomposition.operating.bridge[2].shareOfChangePct = 49; r.decomposition.balance.cash = { changePct: -10, ofCurrentLiabilitiesPct: 30 };
  const codes = diagnose(build(r), M).findings.map((x) => x.code);
  assert.ok(!codes.includes('F-LEVERAGE-COVERAGE') && !codes.includes('F-SGA-DRIVEN') && !codes.includes('F-CASH-SQUEEZE'));
  const up = rep(); up.decomposition.operating.delta = 20;
  assert.ok(!diagnose(build(up), M).findings.some((x) => x.code === 'F-SGA-DRIVEN'), '영업이익이 늘었으면 감소 패턴 아님');
});

test('사람이 산출 노드와 입력을 모두 확정하면 강도 상한이 올라가고 확정으로 표시된다', () => {
  let g = build();
  const ids = g.nodes.filter((n) => n.status === 'UNVERIFIED').map((n) => n.id);
  const ed = g.edges.map((e) => e.id);
  g = confirm(g, ids.filter((i) => i !== 'ACT-company' && !i.startsWith('MET-')).filter((i) => !i.startsWith('RULE')), { by: '검토자', at: '2026-02-01', source: '결산서 대조' });
  g = confirm(g, ['RULE-benchmark'], { by: '검토자', at: '2026-02-01', source: '기준표 출처 확인' });
  g = confirm(g, ed, { by: '검토자', at: '2026-02-01', source: '계산 재현' });
  const f = diagnose(g, M).findings.find((x) => x.code === 'F-LEVERAGE-COVERAGE');
  assert.ok(f, JSON.stringify(diagnose(g, M).inputErrors));
  assert.strictEqual(f.confirmed, true); assert.strictEqual(f.strength, '강');
  assert.ok(judgementInput(g).nodes.some((n) => n.name === '부채비율'));
});

test('회귀: 실제 서식처럼 원문 계정명에 공백이 있어도 표준 계정에 연결되고 산출 입력이 이어진다', () => {
  const st = { units: '원', values: { 부채총계: { std: '부채총계', label: '부 채  총 계', cur: 900, prior: 800, sheet: 'BS' }, 자본총계: { std: '자본총계', label: '자  본  총  계', cur: 100, prior: 150, sheet: 'BS' } },
    lines: [{ label: '부채총계', cur: 900, prior: 800, sheet: 'BS', order: 0 }, { label: '자본총계', cur: 100, prior: 150, sheet: 'BS', order: 1 }] };
  const g = attachFinance(fromStatements(st), rep());
  assert.ok(g.edges.some((e) => e.rel === 'refers_to' && e.to === 'MET-부채총계'));
  const j = g.nodes.find((n) => n.name === '부채비율');
  assert.strictEqual(g.edges.filter((e) => e.rel === 'uses_input' && e.from === j.id).length, 2);
});

test('회귀: 모든 산출은 입력 기록을 하나 이상 가진다(입력 없는 산출은 확정해도 근거가 비어 있다)', () => {
  const g = build();
  for (const j of g.nodes.filter((n) => n.type === 'judgement' && ['부채비율', '이자보상배율', '영업이익 증감 분해', '현금성 자산 변동'].includes(n.name))) {
    assert.ok(g.edges.some((e) => e.rel === 'uses_input' && e.from === j.id), j.name);
  }
});

test('분해·현금 산출은 판관비 행과 현금성 계정 기록을 입력으로 가진다', () => {
  const st = { units: '원', values: {}, lines: [
    { label: 'Ⅳ. 판매비와관리비', cur: 50, prior: 30, sheet: '손익계산서', order: 0 },
    { label: '보통예금', cur: 10, prior: 90, sheet: '재무상태표', order: 1 },
    { label: '매출액', cur: 1000, prior: 1100, sheet: '손익계산서', order: 2 }] };
  const g = attachFinance(fromStatements(st), rep());
  const names = (id) => g.edges.filter((e) => e.rel === 'uses_input' && e.from === id).map((e) => g.nodes.find((n) => n.id === e.to).attrs.label);
  assert.ok(names('JDG-op-bridge').includes('Ⅳ. 판매비와관리비'));
  assert.ok(names('JDG-cash').includes('보통예금'));
});

test('옛 엔진에서 이식한 단일 비율 패턴: 기준표 판정이 주의·미흡일 때만 가설이 서고, 유리·유사면 서지 않는다', () => {
  const ids = (r) => diagnose(build(rep({ ratios: r })), M).findings.map((h) => h.code);
  const bad = ids([R('매출채권회전율', 3, '미흡', -40, 5), R('재고자산회전율', 3, '주의', -20, 4), R('총자산회전율', 0.5, '미흡', -30, 1), R('자기자본비율', 5, '미흡', -60, 30)]);
  for (const p of ['F-RECEIVABLE-SLOW', 'F-INVENTORY-HEAVY', 'F-ASSET-IDLE', 'F-EQUITY-WEAK']) assert.ok(bad.includes(p), p);
  const ok = ids([R('매출채권회전율', 9, '유리', 40, 5), R('재고자산회전율', 4, '유사', 0, 4)]);
  assert.ok(!ok.includes('F-RECEIVABLE-SLOW') && !ok.includes('F-INVENTORY-HEAVY'));
});

test('교재 비율(비유동장기적합률·현금비율·총자산증가율): 계산되고 기준표가 없으면 판정하지 않으며, 산식 규칙을 적용받아 검증을 통과한다', () => {
  const { compute } = require('../src/finance/ratios');
  const V = (cur, prior = null) => ({ cur, prior });
  const vals = { 비유동자산: V(600), 비유동부채: V(100), 자본총계: V(300), 현금및현금성자산: V(50), 유동부채: V(200), 자산총계: V(1000, 800) };
  const r = Object.fromEntries(compute(vals).map((x) => [x.name, x]));
  assert.strictEqual(r['비유동장기적합률'].value, 150);   // 600 ÷ (300+100)
  assert.strictEqual(r['현금비율'].value, 25);             // 50 ÷ 200
  assert.strictEqual(r['총자산증가율'].value, 25);         // 1000/800 − 1
  assert.strictEqual(r['비유동장기적합률'].category, '안정성');
  const rows = [{ name: '현금비율', value: 25, unit: '%', status: '기준없음', rel: null, formula: 'f', benchmark: null }];
  const g = build(rep({ ratios: rows }));
  const j = g.nodes.find((n) => n.name === '현금비율');
  assert.ok(g.edges.some((e) => e.rel === 'governed_by' && e.from === j.id && e.to === 'RULE-formula'));
  assert.ok(!g.edges.some((e) => e.rel === 'governed_by' && e.from === j.id && e.to === 'RULE-benchmark'));
  const v = validate(g, M); assert.ok(v.ok, JSON.stringify(v.errors));
  assert.ok(!diagnose(g, M).findings.some((f) => /현금비율/.test(f.title || '') && f.kind === '정합성 위반'));
});

test('양방향 비율(비유동장기적합률)은 기준값이 있어도 한쪽 방향으로 주의·미흡 판정하지 않는다', () => {
  const { compare } = require('../src/finance/benchmark');
  const r = compare([{ name: '비유동장기적합률', value: 60, unit: '%', better: 'low', twoSided: true, formula: 'f' }], [{ metric: '비유동장기적합률', value: 100 }]);
  assert.strictEqual(r.rows[0].status, '해석필요');
  assert.strictEqual(r.hypotheses.length, 0);
});
