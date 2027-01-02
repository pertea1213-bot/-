'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { parseBenchmarkRows, select } = require('../src/finance/benchmark');
const { parseCsv } = require('../src/adapters/table');

const rows = parseBenchmarkRows(parseCsv(fs.readFileSync(path.join(__dirname, '..', 'benchmarks', 'bok-2023-stats.csv'), 'utf8')));

test('2023 통계편 기준표: 200개 넘는 업종·규모 표, 값은 전부 숫자이며 출처 쪽번호가 있다', () => {
  const combos = new Set(rows.map((r) => `${r.industry}/${r.size}`));
  assert.ok(combos.size >= 200, String(combos.size));
  assert.ok(rows.every((r) => Number.isFinite(r.value) && /PDF \d+쪽/.test(r.source) && r.year === '2023'));
});

test('플라스틱제품 종합: 표에서 직접 읽어 둔 값과 같다 (현금비율 24.38, 비유동장기적합률 84.10, 총자산증가율 4.79)', () => {
  const sel = select(rows, 'C222 플라스틱제품', '종합');
  const v = (m) => sel.find((r) => r.metric === m).value;
  assert.strictEqual(v('현금비율'), 24.38);
  assert.strictEqual(v('비유동장기적합률'), 84.1);
  assert.strictEqual(v('총자산증가율'), 4.79);
  assert.strictEqual(v('매입채무회전율'), 12.13);
  assert.strictEqual(v('이자보상배율'), 2.2908);
});
