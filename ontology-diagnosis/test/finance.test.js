'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { readCorpus } = require('../src/loader');
const { parseNum } = require('../src/finance/statements');
const { loadBenchmark } = require('../src/finance/benchmark');
const F = require('../src/finance');

const S = (f) => path.join(__dirname, '..', 'samples', 'finance', f);
const BENCH = S('benchmark.EXAMPLE-NOT-REAL.csv');
const run = async (csv, opts) => F.run((await readCorpus([{ name: 's.csv', kind: 'csv', text: csv }])).docs, await loadBenchmark(BENCH), opts);
const ratio = (r, n) => r.ratios.find((x) => x.name === n);

test('숫자 표기: 쉼표, 괄호 음수, △ 음수, 하이픈', () => {
  assert.strictEqual(parseNum('1,234'), 1234);
  assert.strictEqual(parseNum('(100)'), -100);
  assert.strictEqual(parseNum('△50'), -50);
  assert.strictEqual(parseNum('-'), null);
  assert.strictEqual(parseNum('매출'), null);
});

test('샘플 재무제표: 계정 매핑과 비율 계산이 정확하다', async () => {
  const r = await run(fs.readFileSync(S('company.csv'), 'utf8'));
  assert.strictEqual(r.blocked, false);
  assert.strictEqual(ratio(r, '부채비율').value, 150);
  assert.strictEqual(ratio(r, '유동비율').value, 120);
  assert.strictEqual(ratio(r, '매출액증가율').value, 9.09);
  assert.strictEqual(ratio(r, '매출채권회전율').value, 5.33); // 12000 / ((2600+1900)/2)
  assert.strictEqual(ratio(r, '이자보상배율').value, 1.5);
  assert.ok(ratio(r, '매출액순이익률').value < 0); // 당기순이익(손실) = (100)
  assert.strictEqual(r.mapping.find((m) => m.std === '당기순이익').cur, -100);
});

test('기준 방식: end는 기말 잔액을 쓴다', async () => {
  const r = await run(fs.readFileSync(S('company.csv'), 'utf8'), { method: 'end' });
  assert.strictEqual(ratio(r, '매출채권회전율').value, 4.62); // 12000 / 2600
});

test('열세 지표만 가설이 되고 가설에는 검증 방법이 붙는다', async () => {
  const r = await run(fs.readFileSync(S('company.csv'), 'utf8'));
  const names = r.hypotheses.map((h) => h.metric);
  assert.ok(names.includes('매출채권회전율') && names.includes('이자보상배율'));
  assert.ok(!names.includes('매출액증가율')); // 유리한 지표
  assert.ok(r.hypotheses.every((h) => h.verify && h.evidence));
});

test('대차 불일치면 비율 비교와 가설을 만들지 않는다', async () => {
  const csv = '(단위: 천원),,\n과목,당기,전기\n자산총계,"10,000",\n부채총계,"3,000",\n자본총계,"4,000",\n매출액,"1,000",\n';
  const r = await run(csv);
  assert.strictEqual(r.blocked, true);
  assert.strictEqual(r.hypotheses.length, 0);
  assert.ok(r.integrity.some((c) => c.severity === 'error' && c.message.includes('자산총계')));
});

test('표마다 단위가 다르면 오류', async () => {
  const docs = [{ name: 'a', text: '', tables: [{ sheet: 'BS', rows: [['(단위: 천원)'], ['과목', '당기'], ['자산총계', '100'], ['부채총계', '60'], ['자본총계', '40']] }, { sheet: 'IS', rows: [['(단위: 백만원)'], ['과목', '당기'], ['매출액', '10']] }] }];
  const r = F.run(docs, await loadBenchmark(BENCH), {});
  assert.ok(r.integrity.some((c) => c.message.includes('단위')) && r.blocked);
});

test('자본잠식이면 부채비율을 계산하지 않는다', async () => {
  const csv = '(단위: 천원),,\n과목,당기,전기\n자산총계,"1,000",\n부채총계,"1,500",\n자본총계,(500),\n';
  const r = await run(csv);
  assert.strictEqual(ratio(r, '부채비율').value, null);
  assert.ok(ratio(r, '부채비율').skipped.includes('자본잠식'));
});

test('예시 기준표는 경고를 띄우고, 업종 미지정/오지정은 가능한 조합을 알려준다', async () => {
  const r = await run(fs.readFileSync(S('company.csv'), 'utf8'));
  assert.ok(r.warnings.some((w) => w.includes('예시값')));
  const docs = (await readCorpus([{ file: S('company.csv') }])).docs;
  assert.throws(() => F.run(docs, [{ industry: 'A', size: 'x', metric: 'm', value: 1, source: '' }, { industry: 'B', size: 'x', metric: 'm', value: 1, source: '' }], {}), /가능한 조합/);
});

test('PDF 등 표가 없는 입력은 안내 메시지를 낸다', async () => {
  const r = F.run([{ name: 'x.txt', text: '매출액 100', tables: [] }], await loadBenchmark(BENCH), {});
  assert.ok(r.blocked && r.warnings.some((w) => w.includes('엑셀')));
});
