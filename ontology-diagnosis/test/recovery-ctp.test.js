'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/recovery/ctp');

// 전부 가상의 숫자다. 실제 기업 자료는 쓰지 않는다.
const assets = [
  { name: '현금', cls: '현금', book: 100 }, { name: '매출채권', cls: '채권', book: 200 }, { name: '재고자산', cls: '재고', book: 100 },
  { name: '토지', cls: '토지', book: 500 }, { name: '기계장치', cls: '유형', book: 400 },
];
const rates = { 매출채권: { rate: 0.2, basis: '연령 6개월 초과 채권 비중' }, 재고자산: { rate: 0.3, basis: '처분 할인' }, 기계장치: { rate: 0.5, basis: '중고 처분가' } };
const liabilities = [{ name: '장기차입금', book: 800, interestBearing: true }, { name: '매입채무', book: 100 }, { name: '퇴직급여추계', book: 0, add: 50 }];

test('청산가치: 조정 후 자산 − 부채(실사 증액 포함), 회수율은 100%로 자른다', () => {
  const r = C.liquidation({ assets, liabilities, rates });
  assert.strictEqual(r.assets.book, 1300);
  assert.strictEqual(r.assets.after, 1030);
  assert.strictEqual(r.debt, 950);
  assert.strictEqual(r.netAssets, 80);
  assert.strictEqual(r.coverage, 1.0842);
  assert.strictEqual(r.recoveryRate, 1);
});

test('근거 없는 조정률은 경고로 남는다', () => {
  const r = C.liquidation({ assets, liabilities, rates: { 기계장치: 0.5 } });
  assert.ok(r.warnings.some((w) => /기계장치.*근거/.test(w)));
});

test('5년 추정 FCFF: 영업이익−세금+감가상각−투자−운전자본 증가', () => {
  const [y] = C.projectFcff({ sales: [1000], cogsRatio: 0.5, sgaRatio: 0.3, taxRate: 0.1, depreciation: 20, capex: 20, nwcIncrease: 10 });
  assert.strictEqual(y.ebit, 200);
  assert.strictEqual(y.tax, 20);
  assert.strictEqual(y.fcff, 170);
});

test('영업손실이면 세금을 0으로 둔다', () => {
  const [y] = C.projectFcff({ sales: [100], cogsRatio: 0.8, sgaRatio: 0.4, taxRate: 0.2 });
  assert.strictEqual(y.ebit, -20);
  assert.strictEqual(y.tax, 0);
});

test('WACC와 DCF: 손으로 푼 값과 맞는다', () => {
  assert.strictEqual(C.wacc({ ke: 0.12, kd: 0.06, taxRate: 0.2, equityWeight: 0.5 }), 0.084);
  const g = C.goingConcern({ fcff: [100, 100, 100], rate: 0.1, g: 0, interestDebt: 400 });
  assert.ok(Math.abs(g.pvFcff - 248.685) < 0.01);
  assert.ok(Math.abs(g.pvTv - 751.315) < 0.01);
  assert.ok(Math.abs(g.ev - 1000) < 0.01);
  assert.ok(Math.abs(g.equityValue - 600) < 0.01);
  assert.ok(Math.abs(g.tvSharePct - 75.13) < 0.01);
  assert.deepStrictEqual(g.factors, [0.9091, 0.8264, 0.7513]);
  assert.throws(() => C.goingConcern({ fcff: [1], rate: 0.02, g: 0.03 }), /할인율/);
});

test('계속기업가치와 청산가치 비교', () => {
  const c = C.compare({ ev: 1000, liquidationValue: 600, debt: 950 });
  assert.strictEqual(c.gcAhead, true);
  assert.strictEqual(c.excess, 400);
  assert.strictEqual(c.recoveryLiquidation, 0.6316);
  assert.strictEqual(c.recoveryGoingConcern, 1);
  assert.strictEqual(C.compare({ ev: 300, liquidationValue: 600, debt: 950 }).gcAhead, false);
});

test('적정 차입금과 과다차입 배수', () => {
  const r = C.affordableDebt({ opex: { 재료: 600, 제조경비: 200, 판관비: 200 }, turnover: { inventory: 10, receivable: 5, payable: 20 }, existing: 500 });
  assert.strictEqual(r.cycleDays, 91.25);
  assert.strictEqual(r.affordable, 250);
  assert.strictEqual(r.excessRatio, 2);
});

test('방어기간: 매출 50%에서 6개월 안에 현금이 바닥나고 100%는 버틴다', () => {
  const r = C.defense({ cash0: 10, cfoAnnual: [120], principalAnnual: [60], interestAnnual: [24], scenarios: [1, 0.5] });
  assert.strictEqual(r[0].survivesHorizon, true);
  assert.strictEqual(r[0].defenseMonths, 36);
  assert.strictEqual(r[1].defenseMonths, 5);
  assert.strictEqual(r[1].survivesHorizon, false);
  assert.strictEqual(C.defense({ cash0: 10, dueNow: 50, cfoAnnual: [120], scenarios: [1] })[0].defenseMonths, 0);
});

test('검산: 연차별 현가계수가 틀린 DCF 표를 잡는다', () => {
  const bad = C.auditDcfTable({ rate: 0.1, g: 0, fcff: [100, 200, 300], factors: [0.909, 1, 0.2] });
  assert.ok(bad.some((i) => i.code === 'DF-MISMATCH'));
  const ok = C.auditDcfTable({ rate: 0.1, g: 0, fcff: [100, 200, 300], factors: [0.9091, 0.8264, 0.7513] });
  assert.deepStrictEqual(ok, []);
});

test('검산: 영구가치에 FCFF 대신 다른 항목을 쓰면 잡는다', () => {
  const r = C.auditDcfTable({ rate: 0.1, g: 0, fcff: [100, 100, 100], tvBasis: 120 });
  assert.ok(r.some((i) => i.code === 'TV-BASIS'));
});

test('검산: 기업가치 합산과 자기자본 가교가 안 맞으면 잡는다', () => {
  const r = C.auditDcfTable({ rate: 0.1, g: 0, fcff: [100], pvFcff: 90.91, pvTv: 909.09, ev: 5000, interestDebt: 400, equity: 43000 });
  assert.ok(r.some((i) => i.code === 'EV-SUM'));
  assert.ok(r.some((i) => i.code === 'EQUITY-BRIDGE'));
});

test('검산: 재무상태표 항등식과 같은 값의 불일치', () => {
  const b = C.auditBalance({ assets: 3258, liabilities: 2584, equity: 773 }, '전기');
  assert.ok(b.some((i) => i.code === 'BS-IDENTITY'));
  assert.deepStrictEqual(C.auditBalance({ assets: 3357, liabilities: 2584, equity: 773 }), []);
  const x = C.auditCrossRefs([{ quantity: '기업가치', values: [{ where: '표', value: 4122 }, { where: '본문', value: 12838 }, { where: '비교표', value: 31757 }] }, { quantity: '부채', values: [{ where: 'a', value: 2796 }, { where: 'b', value: 2796 }] }]);
  assert.strictEqual(x.length, 1);
  assert.match(x[0].message, /기업가치/);
});

test('analyze: 한 벌로 돌고 검산 대상이 없으면 audit은 빈 배열', () => {
  const r = C.analyze({
    assets, liabilities, adjust: rates,
    projection: { sales: [1000, 1200, 1400], cogsRatio: 0.5, sgaRatio: 0.3, taxRate: 0.1, depreciation: 20, capex: 20, nwcIncrease: 10 },
    wacc: { ke: 0.12, kd: 0.06, taxRate: 0.2, equityWeight: 0.5 }, g: 0,
    opex: { 재료: 600, 경비: 200, 판관비: 200 }, turnover: { inventory: 10, receivable: 5, payable: 20 },
    defense: { cash0: 100, principalAnnual: [60], interestAnnual: [24] },
  });
  assert.ok(r.goingConcern.ev > 0);
  assert.strictEqual(r.compare.gcAhead, r.goingConcern.ev > r.liquidation.liquidationValue);
  assert.strictEqual(r.affordableDebt.existing, 800);
  assert.strictEqual(r.defense.length, 3);
  assert.deepStrictEqual(r.audit, []);
});
