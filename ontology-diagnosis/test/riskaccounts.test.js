'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { riskAccounts } = require('../src/finance/riskaccounts');

test('변동 ±20% 또는 구성비 15% 이상이면서 중요성 금액 이상이면 선정, 중요성 미만이면 제외', () => {
  const r = riskAccounts({ totalAssets: 1000, materiality: 10, accounts: {
    '매출채권': { cur: 300, prev: 200 },   // +50%, 30% → 선정
    '재고자산': { cur: 5, prev: 1 },        // +400%지만 중요성 미만 → 제외
    '유형자산': { cur: 100, prev: 100 },    // 변동 0, 구성비 10% → 제외
    '매입채무': { cur: 160, prev: 150 },    // 구성비 16% → 선정
  } });
  const names = r.flagged.map((x) => x.name);
  assert.deepStrictEqual(names.sort(), ['매입채무', '매출채권']);
  assert.ok(r.flagged.find((x) => x.name === '매출채권').reasons.length === 3);
});
test('금액이 있으면 선정(유가증권·대여금), 지분법 주식, 자본금은 변동이 있어야 선정', () => {
  const r = riskAccounts({ totalAssets: 1000, materiality: 10, accounts: { '유가증권/장기투자증권': { cur: 1 }, '대여금': { cur: 0 }, '지분법적용투자주식': { cur: 3 }, '자본금': { cur: 100, prev: 100 } } });
  assert.deepStrictEqual(r.flagged.map((x) => x.name).sort(), ['유가증권/장기투자증권', '지분법적용투자주식']);
  assert.ok(riskAccounts({ totalAssets: 1000, materiality: 10, accounts: { '자본금': { cur: 120, prev: 100 } } }).flagged.length === 1);
});
test('퇴직급여충당부채는 급여가 있어야 판정하고, 전기 금액이 없으면 변동 기준을 건너뛴다고 기록, 필수 입력 누락은 오류', () => {
  const a = { '퇴직급여충당부채': { cur: 5 }, '매출채권': { cur: 50 } };
  const r = riskAccounts({ totalAssets: 1000, materiality: 10, accounts: a });
  assert.ok(r.skipped.some((s) => s.name === '퇴직급여충당부채') && r.skipped.some((s) => s.name === '매출채권'));
  assert.strictEqual(riskAccounts({ totalAssets: 1000, materiality: 10, retirementBase: 100, accounts: a }).flagged[0].name, '퇴직급여충당부채');
  assert.ok(riskAccounts({ accounts: {} }).errors.length === 2);
});
