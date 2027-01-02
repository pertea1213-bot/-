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
