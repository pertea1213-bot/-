'use strict';
const test = require('node:test');
const assert = require('node:assert');
const f = require('../src/finance/forecast');

test('교재 화면 예시: 성장률·판관비율 조립', () => {
  assert.ok(Math.abs(f.growthRate({ industry: 10.19, adjustments: [10.09] }) - 20.28) < 1e-9);
  assert.ok(Math.abs(f.growthRate({ industry: 10.19, adjustments: [3.2] }) - 13.39) < 1e-9);
  assert.strictEqual(f.growthRate({ industry: NaN }), null);
  assert.ok(Math.abs(f.sgaRatio(70, 5) - 25) < 1e-9);
});
test('교재 화면 예시: 2020·2029 현금흐름 열 재현(EBIT−법인세=NOPLAT, 순운전자본=순이익×16.31%)', () => {
  const a = f.freeCashFlow({ ebit: 211, tax: 5, net: 52, nwcRatio: 16.31 });
  assert.ok(Math.abs(a.noplat - 206) < 1e-9 && Math.abs(a.fcf - 198) <= 1);
  const b = f.freeCashFlow({ ebit: 1406, tax: 275, net: 976, nwcRatio: 16.31 });
  assert.ok(Math.abs(b.noplat - 1131) < 1e-9 && Math.abs(b.fcf - 971) <= 1);
  assert.deepStrictEqual(f.ebitda({ pretax: 57, interest: 154, depreciation: 10 }), { ebit: 211, ebitda: 221 });
});
test('손익 한 해: 세전 손실이면 법인세 0, 필수 입력 없으면 오류', () => {
  const y = f.incomeYear({ sales: 1000, cogsRatio: 80, sgaRatio: 25, taxRatio: 8.5 });
  assert.strictEqual(y.op, -50); assert.strictEqual(y.tax, 0); assert.strictEqual(y.net, -50);
  const z = f.incomeYear({ sales: 1000, cogsRatio: 70, sgaRatio: 20, nonOpCostRatio: 2, taxRatio: 8.5 });
  assert.strictEqual(z.pretax, 80); assert.strictEqual(z.tax, 85);
  assert.throws(() => f.incomeYear({ sales: 1000 }));
});
