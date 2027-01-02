'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { percentileScore, competitiveness, specificRiskDiscount } = require('../src/finance/competitiveness');

const dist = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
test('백분위 점수: 기업보다 나쁜 값의 비율, 낮을수록 좋은 지표는 뒤집고, 30점 이하는 위험요인', () => {
  assert.deepStrictEqual(percentileScore(8.5, dist), { score: 80, risk: false, n: 10 });
  assert.strictEqual(percentileScore(8.5, dist, { lowerBetter: true }).score, 20);
  assert.ok(percentileScore(8.5, dist, { lowerBetter: true }).risk);
  assert.ok(percentileScore(5, [1, 2]).error && percentileScore(NaN, dist).error);
});
test('범주 평균과 총평균: 범주별 점수의 단순 평균(교재 예시 41·30·92·48의 평균은 52.75)', () => {
  const mk = (category, v) => ({ name: category, category, value: v, distribution: dist });
  const r = competitiveness([mk('성장성', 4.1), mk('안정성', 3.5), mk('활동성', 9.2), mk('가치', 4.8)]);
  assert.strictEqual(r.total, (40 + 30 + 90 + 40) / 4);
  assert.deepStrictEqual(r.riskFactors, ['안정성']);
  assert.ok(competitiveness([{ name: 'x', category: 'a', value: 1, distribution: [1] }]).errors.length);
});
test('고유위험 할인율 식과 교재 예시 불일치를 기록', () => {
  const r = specificRiskDiscount(0.0043, 52.75);
  assert.ok(Math.abs(r.rate - 0.002032) < 1e-5); // 교재 화면은 0.25%라고 표시 → 식 또는 입력이 다르다
  assert.ok(specificRiskDiscount(NaN, 1).error);
});
