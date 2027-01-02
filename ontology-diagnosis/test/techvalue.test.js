'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { economicLife, techFactor, techValue } = require('../src/valuation/techvalue');

test('경제적 수명: TCT×(1+평점/20), 적용기간은 경과년수를 빼고 법적 잔존기간이 상한', () => {
  const r = economicLife({ tct: 10, factorScores: [2, 1, 0, 1, 0, 0, 0, 0, 0, 0], yearsSinceRegistration: 3, legalRemainingYears: 5 });
  assert.strictEqual(r.scoreSum, 4);
  assert.strictEqual(r.economicLife, 12);
  assert.strictEqual(r.appliedPeriod, 9);
  assert.strictEqual(r.effectiveLife, 5);
  assert.ok(r.cappedByLaw);
});
test('평점 합계는 ±20으로 자르고 경고하며, 입력이 없으면 오류(기본값 없음)', () => {
  const r = economicLife({ tct: 10, factorScores: Array(10).fill(5), yearsSinceRegistration: 0, legalRemainingYears: 30 });
  assert.strictEqual(r.scoreSum, 20); assert.strictEqual(r.economicLife, 20); assert.ok(r.warnings.length);
  assert.ok(economicLife({}).errors.length);
});
test('기술기여도: 산업기술요소×개별기술강도 (교재 예 34점+39점=73%)', () => {
  const f = techFactor({ intangibleRatio: 0.4, techAssetRatio: 0.5, techScore: 0.34, bizScore: 0.39, techWeight: 1, bizWeight: 1 });
  assert.ok(Math.abs(f.strength - 0.73) < 1e-9);
  assert.ok(Math.abs(f.industryFactor - 0.2) < 1e-9);
  assert.ok(Math.abs(f.factor - 0.146) < 1e-9);
  assert.ok(techFactor({ industryFactor: 0.2 }).errors.length);
});
test('기술가치 = 유효수명 안의 현금흐름 현재가치 × 기여도; 초과분은 잘린다', () => {
  const life = { effectiveLife: 3, errors: [] }, factor = { factor: 0.1, errors: [] };
  const r = techValue({ life, factor, cashflows: [100, 100, 100, 100, 100], discountRate: 0.1 });
  assert.strictEqual(r.horizon, 3);
  assert.ok(Math.abs(r.businessValue - (100 / 1.1 + 100 / 1.21 + 100 / 1.331)) < 1e-9);
  assert.ok(Math.abs(r.techValue - r.businessValue * 0.1) < 1e-9);
  assert.ok(r.warnings.some((w) => w.includes('초과분')));
  assert.ok(techValue({ life, factor, cashflows: [1] }).errors.length);
});

test('로열티공제법: 로열티 절감액의 현재가치 × 조정계수, 수명은 내림, 입력 누락은 오류', () => {
  const { royaltyReliefValue, LIFE_FACTORS } = require('../src/valuation/techvalue');
  assert.strictEqual(LIFE_FACTORS.기술요인.length + LIFE_FACTORS.시장요인.length, 10);
  const r = royaltyReliefValue({ sales: [1000, 1000, 1000], royaltyRate: 0.03, discountRate: 0.1, adjustment: 1.1, life: { effectiveLife: 2.9, errors: [] } });
  assert.strictEqual(r.horizon, 2);
  assert.ok(Math.abs(r.baseValue - (30 / 1.1 + 30 / 1.21)) < 1e-9);
  assert.ok(Math.abs(r.techValue - r.baseValue * 1.1) < 1e-9);
  assert.ok(royaltyReliefValue({ sales: [1] }).errors.length);
});

test('교재 화면 예시 재현: 할인율 9.27%, 기술기여도 28.77%, 8년 NPV 4,196,289천원', () => {
  const { techWacc, netCashflows } = require('../src/valuation/techvalue');
  const w = techWacc({ capm: 0.0924, riskPremium: 0.0246, equityRatio: 0.5839, debtCost: 0.0735, taxRate: 0.202 });
  assert.ok(Math.abs(w.costOfEquity - 0.117) < 1e-9);
  assert.ok(Math.abs(w.wacc - 0.0927) < 0.0001);
  const f = techFactor({ intangibleRatio: 0.6672, techAssetRatio: 0.5907, techScore: 34, bizScore: 39, techWeight: 0.01, bizWeight: 0.01 });
  assert.ok(Math.abs(f.industryFactor - 0.3941) < 0.0001 && Math.abs(f.strength - 0.73) < 1e-9);
  assert.ok(Math.abs(f.factor - 0.287693) < 0.0001);
  const life = economicLife({ tct: 8.8 / 1.1, factorScores: [0, 0, 0, 0, -1, 1, 0, 1, 1, 0], yearsSinceRegistration: 0.58, legalRemainingYears: 19.06 });
  assert.ok(Math.abs(life.economicLife - 8.8) < 1e-9 && Math.abs(life.appliedPeriod - 8.22) < 1e-9);
  const cf = netCashflows([
    { noplat: 302426, dep: 42420, capex: 466620, nwc: 45974 }, { noplat: 504795, dep: 73033, capex: 379158, nwc: 75369 },
    { noplat: 867749, dep: 127937, capex: 676978, nwc: 135176 }, { noplat: 1525537, dep: 227440, capex: 1222474, nwc: 244982 },
    { noplat: 1218773, dep: 256993, capex: 552522, nwc: 72761 }, { noplat: 1374381, dep: 290408, capex: 624559, nwc: 82270 },
    { noplat: 1016649, dep: 290408, capex: 0, nwc: -24154 }, { noplat: 984071, dep: 290408, capex: 0, nwc: -22628, recovery: 2933014 }]);
  assert.strictEqual(cf[0], -167748); assert.strictEqual(cf[7], 4230121);
  const r = techValue({ life: { effectiveLife: 8, errors: [] }, factor: f, cashflows: cf, discountRate: w.wacc });
  assert.ok(Math.abs(r.businessValue / 4196289 - 1) < 0.0002, String(r.businessValue));
  assert.ok(Math.abs(r.techValue / 1207243 - 1) < 0.0005, String(r.techValue)); // 교재 종합의견 화면의 기술가치 금액
  const l2 = economicLife({ tct: 8, factorScores: Array(10).fill(0), yearsSinceRegistration: 0.55, legalRemainingYears: 19.1 });
  assert.ok(Math.abs(l2.appliedPeriod - 7.45) < 1e-9 && Math.floor(l2.effectiveLife) === 7);
});
