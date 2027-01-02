'use strict';
/* 실제 결산서(한국 중소기업 엑셀) 서식에서 발견한 결함의 회귀 테스트. 숫자·회사명은 모두 가상이다. */
const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const { readCorpus } = require('../src/loader');
const F = require('../src/finance');
const { fromFinance } = require('../src/diagnosis/signals');

const tmp = (n) => path.join(os.tmpdir(), `real-${process.pid}-${n}`);
async function book(name, build) { const f = tmp(name); const wb = new ExcelJS.Workbook(); build(wb.addWorksheet('Sheet1')); await wb.xlsx.writeFile(f); return f; }
// 실제 서식: 머리글은 B열(당기)·D열(전기)이지만 금액은 병합 셀 때문에 C열·E열에 있다. 제목 줄에도 "제 2(당)기 2025년…"이 있다.
const IS = (ws) => {
  ws.addRow([null, '손   익   계   산   서']); ws.addRow([null, '제 2(당)기 2025년  1월  1일부터  2025년 12월 31일까지']); ws.addRow([null, '제 1(전)기 2024년  1월  1일부터  2024년 12월 31일까지']);
  ws.addRow(['회사명 : 가상주식회사', null, null, null, '(단위  :  원)']); ws.addRow(['과        목', '제 2 (당)기', null, '제 1 (전)기', null]); ws.addRow([null, '금    액', null, '금    액', null]);
  ws.addRow(['Ⅰ. 매    출    액', null, 1000, null, 1200]); ws.addRow(['       제  품  매  출', 1000, null, 1200, null]);
  ws.addRow(['Ⅴ. 영  업  이  익', null, 50, null, 120]); ws.addRow(['이  자  비  용', 10, null, 9, null]); ws.addRow(['Ⅹ. 당 기 순 이 익', null, 30, null, 100]);
};
const BS = (ws) => {
  ws.addRow([null, '재 무 상 태 표']); ws.addRow(['회사명 : 가상주식회사', null, null, null, '(단위  :  원)']); ws.addRow(['과      목', '제 2(당)기', null, '제 1(전)기', null]);
  ws.addRow(['Ⅰ. 유  동  자  산', null, 600, null, 500]); ws.addRow(['(2)  재  고  자  산', null, 200, null, 250]); ws.addRow(['외 상 매 출 금', null, 100, null, 150]);
  ws.addRow(['자  산  총  계', null, 1000, null, 900]); ws.addRow(['Ⅰ. 유  동  부  채', null, 300, null, 400]);
  ws.addRow(['장 기 차 입 금', null, 200, null, 100]); ws.addRow(['주 . 임 . 종 장기차입금', null, 300, null, 200]);
  ws.addRow(['부  채  총  계', null, 800, null, 700]); ws.addRow(['자  본  총  계', null, 200, null, 200]);
};
const TB = (ws) => { ws.addRow([null, null, '합계잔액시산표']); ws.addRow(['차        변', null, '계 정 과 목', '대        변']); ws.addRow([900000, 999999, ' 유  동  자  산 ', 888888]); ws.addRow([1, 2, '자 산 총 계', 3]); };
const bench = [{ industry: 'X', size: 'Y', metric: '매출액영업이익률', value: 4, median: null, year: '2025', source: 't' }, { industry: 'X', size: 'Y', metric: '총자산회전율', value: 0.8, median: null, year: '2025', source: 't' }, { industry: 'X', size: 'Y', metric: '총자산순이익률', value: 3, median: null, year: '2025', source: 't' }, { industry: 'X', size: 'Y', metric: '부채비율', value: 100, median: null, year: '2025', source: 't' }];

test('실제 서식: 제목 줄의 "(당)기"를 머리글로 오인하지 않고 병합 셀 오른쪽 금액을 읽는다(당기 자리에 전기가 들어가면 안 됨)', async () => {
  const fs_ = [await book('is.xlsx', IS), await book('bs.xlsx', BS)];
  const r = F.run((await readCorpus(fs_.map((file) => ({ file })))).docs, bench, {});
  fs_.forEach((f) => fs.rmSync(f, { force: true }));
  const m = Object.fromEntries(r.mapping.map((x) => [x.std, x]));
  assert.strictEqual(m.매출액.cur, 1000); assert.strictEqual(m.매출액.prior, 1200);
  assert.strictEqual(m.영업이익.cur, 50); assert.strictEqual(m.당기순이익.cur, 30);
  assert.strictEqual(m.이자비용.cur, 10, '세부 금액 열(B)만 있는 행도 읽는다');
  assert.strictEqual(m.재고자산.cur, 200, '"(2) 재고자산"의 번호 접두를 떼고 매핑');
  assert.strictEqual(r.ratios.find((x) => x.name === '매출액증가율').value, -16.67);
});

test('시산표(차변·대변 누계표)는 제외하고 알린다 — 섞이면 유동자산이 자산총계보다 커지는 식으로 전부 틀어진다', async () => {
  const fs_ = [await book('is.xlsx', IS), await book('bs.xlsx', BS), await book('tb.xlsx', TB)];
  const r = F.run((await readCorpus(fs_.map((file) => ({ file })))).docs, bench, {});
  fs_.forEach((f) => fs.rmSync(f, { force: true }));
  assert.ok(r.warnings.some((w) => w.includes('시산표')));
  assert.strictEqual(r.blocked, false);
  assert.strictEqual(r.mapping.find((x) => x.std === '유동자산').cur, 600);
});

test('부채 구성: 차입금 합계, 주주·임원 표기 비중(점·공백이 낀 표기 포함), 암묵 이자율', async () => {
  const fs_ = [await book('is.xlsx', IS), await book('bs.xlsx', BS)];
  const r = F.run((await readCorpus(fs_.map((file) => ({ file })))).docs, bench, {});
  fs_.forEach((f) => fs.rmSync(f, { force: true }));
  assert.strictEqual(r.debt.borrowings, 500);
  assert.strictEqual(r.debt.related, 300);
  assert.strictEqual(r.debt.relatedShareOfBorrowings, 60);
  assert.strictEqual(r.debt.shareOfLiabilities, 62.5);
  assert.strictEqual(r.debt.impliedRatePct, 2.5, '이자 10 ÷ 평균 차입금 400');
  const names = fromFinance(r).filter((x) => x.type === 'pattern').map((x) => x.name);
  assert.ok(names.includes('related-party-debt'), '부채비율이 기준보다 나쁘고 특수관계자 차입이 크면 패턴 신호');
});

test('ROA가 낮아도 회전율이 양호하면 자산 활용이 아니라 이익률 쪽 패턴으로 본다', () => {
  const R = (name, value, status, bv) => ({ name, value, unit: '%', status, rel: -20, benchmark: { value: bv } });
  const a = fromFinance({ blocked: false, ratios: [R('총자산순이익률', 1, '미흡', 3), R('총자산회전율', 1.6, '유리', 0.8)] }).map((x) => x.name);
  assert.ok(a.includes('roa-margin-driven'));
  const b = fromFinance({ blocked: false, ratios: [R('총자산순이익률', 1, '미흡', 3), R('총자산회전율', 0.4, '미흡', 0.8)] }).map((x) => x.name);
  assert.ok(!b.includes('roa-margin-driven'));
});

test('계산하지 못한 비율은 기준값과 비교한 것처럼 보이지 않는다', async () => {
  const f = await book('only.xlsx', (ws) => { ws.addRow(['과 목', '제 2(당)기', '제 1(전)기']); ws.addRow(['자산총계', 100, 90]); });
  const r = F.run((await readCorpus([{ file: f }])).docs, bench, {});
  fs.rmSync(f, { force: true });
  const row = r.ratios.find((x) => x.name === '총자산회전율');
  assert.strictEqual(row.status, '계산불가');
  assert.strictEqual(row.benchmark, null);
});
