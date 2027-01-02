'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/recovery/ctp');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { attachRecovery } = require('../src/onto/recovery');
const { confirm } = require('../src/onto/ingest');
const { diagnose } = require('../src/onto/diagnose');
const M = load();

// 가상 기업. 실제 기업 자료는 쓰지 않는다.
const base = () => ({
  assets: [{ name: '현금', cls: '현금', book: 100 }, { name: '매출채권', cls: '채권', book: 200 }, { name: '재고자산', cls: '재고', book: 100 }, { name: '토지', cls: '토지', book: 500 }, { name: '기계장치', cls: '유형', book: 400 }],
  liabilities: [{ name: '장기차입금', book: 2000, interestBearing: true }, { name: '매입채무', book: 100 }],
  adjust: { 매출채권: { rate: 0.2, basis: '연령 6개월 초과 채권 비중' }, 기계장치: { rate: 0.5, basis: '중고 처분가' } },
  projection: { sales: [1000, 1200, 1400, 1500, 1600], cogsRatio: 0.5, sgaRatio: 0.3, taxRate: 0.1, depreciation: 20, capex: 20, nwcIncrease: 10 },
  wacc: { ke: 0.12, kd: 0.06, taxRate: 0.2, equityWeight: 0.5 }, g: 0,
  opex: { 재료: 600, 경비: 200, 판관비: 200 }, turnover: { inventory: 10, receivable: 5, payable: 20 },
  defense: { cash0: 100, principalAnnual: [300], interestAnnual: [100], dueNow: 0 },
  basis: { sales: '수주 계약서 3건', cost: '최근 3년 평균', wacc: '가정(출처 미확정)', turnover: '결산서', debtService: '상환 약정서' },
});

function run(model) {
  const res = C.analyze(model);
  return { res, g: attachRecovery({ nodes: [], edges: [] }, res, model, { company: 'A사', file: '가상모델' }) };
}

test('회생 그래프: 가정은 미확인 주장, 산출은 가정을 입력으로 가지며 검증을 통과한다', () => {
  const { g } = run(base());
  assert.ok(g.nodes.filter((n) => n.type === 'claim').every((n) => n.status === 'UNVERIFIED'));
  for (const id of ['JDG-R-LIQ', 'JDG-R-GC', 'JDG-R-CMP', 'JDG-R-DEBT', 'JDG-R-DEF', 'JDG-R-ASSUMP']) assert.ok(g.nodes.some((n) => n.id === id), id);
  const v = validate(g, M);
  assert.ok(v.ok, JSON.stringify(v.errors));
  assert.strictEqual(v.warnings.filter((w) => w.code === 'C-JUDGE-RULE').length, 0);
});

test('회생 진단: 과다 차입·짧은 방어기간 패턴이 서지만 전부 미확인이라 확정이 아니다', () => {
  const { g, res } = run(base());
  assert.ok(res.affordableDebt.excessRatio >= 2);
  const f = diagnose(g, M).findings.filter((x) => x.code.startsWith('R-'));
  const codes = f.map((x) => x.code);
  assert.ok(codes.includes('R-DEBT-EXCESS'), codes.join());
  assert.ok(f.every((x) => !x.confirmed && x.strength !== '강'));
  assert.ok(!codes.includes('R-ASSUMPTION-NO-BASIS'));
});

test('근거 없는 가정이 있으면 가정 근거 패턴이 선다', () => {
  const m = base(); m.basis = {};
  const { g } = run(m);
  assert.ok(diagnose(g, M).findings.some((x) => x.code === 'R-ASSUMPTION-NO-BASIS'));
});

test('계속기업가치가 청산가치보다 낮으면 그 패턴이 서고, 높으면 서지 않는다', () => {
  const low = base(); low.projection.sales = [200, 200, 200, 200, 200];
  assert.ok(diagnose(run(low).g, M).findings.some((x) => x.code === 'R-GC-BELOW-LIQ'));
  const high = base(); high.projection.sales = [3000, 3000, 3000, 3000, 3000];
  assert.ok(!diagnose(run(high).g, M).findings.some((x) => x.code === 'R-GC-BELOW-LIQ'));
});

test('방어기간: 기준에서 6개월 미만이면 SHORT, 50%에서만 6개월 미만이면 FRAGILE', () => {
  const short = base(); short.defense = { cash0: 10, principalAnnual: [600], interestAnnual: [100] };
  const cs = diagnose(run(short).g, M).findings.map((x) => x.code);
  assert.ok(cs.includes('R-DEFENSE-SHORT'), cs.join());
  const frag = base(); frag.defense = { cash0: 5, cfoAnnual: [140], principalAnnual: [60], interestAnnual: [24] };
  const r = C.analyze(frag).defense;
  assert.ok(r.find((d) => d.scenario === 1).defenseMonths >= 6 && r.find((d) => d.scenario === 0.5).defenseMonths < 6);
  const cf = diagnose(run(frag).g, M).findings.map((x) => x.code);
  assert.ok(cf.includes('R-DEFENSE-FRAGILE') && !cf.includes('R-DEFENSE-SHORT'), cf.join());
});

test('보고서 수치 검산 결과는 패턴으로 올라온다', () => {
  const m = base();
  m.reported = { dcf: { rate: 0.1, g: 0, fcff: [100, 200, 300], factors: [0.909, 1, 0.2] }, crossRefs: [{ quantity: '기업가치', values: [{ where: '표', value: 10 }, { where: '본문', value: 30 }] }] };
  const { g, res } = run(m);
  assert.ok(res.audit.length >= 2);
  assert.ok(diagnose(g, M).findings.some((x) => x.code === 'R-CALC-INCONSISTENT'));
  assert.ok(!diagnose(run(base()).g, M).findings.some((x) => x.code === 'R-CALC-INCONSISTENT'));
});

test('근거가 적힌 가정은 근거 위치가 기록되어 확인(OBSERVED) 처리할 수 있다', () => {
  const { g } = run(base());
  const claims = g.nodes.filter((n) => n.type === 'claim');
  assert.ok(claims.every((c) => g.origin[c.id]), '근거가 있으면 근거 위치가 기록된다');
  const g2 = confirm(g, claims.map((c) => c.id), { by: '담당 컨설턴트', at: '2027-01-02' });
  assert.ok(g2.nodes.filter((n) => n.type === 'claim').every((n) => n.status === 'OBSERVED'));
});
