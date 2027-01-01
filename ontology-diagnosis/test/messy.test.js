'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const ExcelJS = require('exceljs');
const Q = require('../src/quality/defects');
const F = require('../src/flow/process');
const { readCorpus } = require('../src/loader');
const { findCol, findHeader, isSummaryRow } = require('../src/tableutil');

const tmp = (n) => path.join(os.tmpdir(), `messy-${process.pid}-${n}`);
const tables = async (f) => (await readCorpus([{ file: f }])).docs.flatMap((d) => d.tables);
let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;

async function defectsXlsx(file, { head = ['일자', '호기', '작업자', '생산량', '불량량'], title = true, summary = true, good = false } = {}) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('현황');
  if (title) { ws.addRow(['2024년 1분기 불량 현황']); ws.addRow(['작성: 품질팀']); ws.addRow([]); }
  ws.addRow(head);
  let T = 0, D = 0;
  for (let i = 0; i < 60; i++) for (const m of ['1호기', '2호기', '3호기']) {
    const q = 900, p = m === '2호기' ? 0.05 : 0.01; let d = 0; for (let k = 0; k < 225; k++) if (rnd() < p * 4) d++;
    T += q; D += d;
    ws.addRow(good ? [new Date(Date.UTC(2024, 0, 1 + i)), m, '김**', q - d, d] : [new Date(Date.UTC(2024, 0, 1 + i)), m, '김**', String(q).replace(/\B(?=(\d{3})+(?!\d))/g, ','), d]);
  }
  if (summary) ws.addRow(['합계', '', '', 999999, 99999]);
  await wb.xlsx.writeFile(file);
  return { T, D };
}

test('머리글 변형: 단위·부연 괄호, 공백·줄바꿈, 영문 대소문자', () => {
  assert.strictEqual(findCol(['생산수량(EA)', '불량 수량'], ['생산수량']), 0);
  assert.strictEqual(findCol(['x', '불량수량(개)'], ['불량수량']), 1);
  assert.strictEqual(findCol(['x', '호기(설비)'], ['호기']), 1);
  assert.strictEqual(findCol(['Lot No.'], ['lotno']), 0);
  assert.strictEqual(findCol(['불량\n수량'], ['불량수량']), 0);
  assert.strictEqual(findCol(['가나다'], ['불량수량']), -1);
});

test('머리글 탐지: 제목 행 뒤의 머리글, 열이 모자라면 null, 합계 행 판별', () => {
  const rows = [['제목'], [], ['일자', '호기', '불량량'], ['1', 'A', '3']];
  assert.strictEqual(findHeader(rows, [['불량량']]).headIdx, 2);
  assert.strictEqual(findHeader(rows, [['없는열']]), null);
  assert.ok(isSummaryRow(['합계', '', 5]) && isSummaryRow(['', '소 계', 5]) && isSummaryRow(['Total', 1]));
  assert.ok(!isSummaryRow(['합계산업', 'A', 1]) && !isSummaryRow(['총계기', 'A', 1]), '합계로 시작하는 이름을 합계 행으로 오인하면 안 됨');
  assert.ok(isSummaryRow(['합계1', '', 5]));
  assert.ok(!isSummaryRow(['1호기', '', 5]));
});

test('불량 데이터: 제목 행·합계 행·천단위 쉼표·날짜 셀이 섞여도 올바르게 집계한다', async () => {
  const f = tmp('d1.xlsx'); const { T, D } = await defectsXlsx(f);
  const r = Q.analyze(await tables(f));
  assert.ok(r.ok);
  assert.strictEqual(r.overall.units, T, '합계 행이 섞이면 안 됨');
  assert.strictEqual(r.overall.defects, D);
  assert.ok(r.warnings.some((w) => w.includes('합계·소계 행 1개')));
  assert.ok(r.hypotheses.some((h) => h.kind === '집중' && h.value === '2호기'));
  fs.rmSync(f, { force: true });
});

test('불량 데이터: 생산수량 없이 양품수량+불량수량만 있어도 분모를 계산한다', async () => {
  const f = tmp('d2.xlsx'); const { T, D } = await defectsXlsx(f, { head: ['일자', '호기', '작업자', '양품수량', '불량수량'], good: true, summary: false });
  const r = Q.analyze(await tables(f));
  assert.ok(r.ok && r.overall.units === T && r.overall.defects === D);
  assert.ok(r.warnings.some((w) => w.includes('양품수량 + 불량수량')));
  fs.rmSync(f, { force: true });
});

test('불량 데이터: 단위 괄호가 붙은 머리글', async () => {
  const f = tmp('d3.xlsx'); const { T } = await defectsXlsx(f, { head: ['일자', '호기(설비)', '작업자', '생산수량(EA)', '불량수량(개)'], title: false, summary: false });
  const r = Q.analyze(await tables(f));
  assert.ok(r.ok && r.overall.units === T);
  fs.rmSync(f, { force: true });
});

test('불량 데이터: 머리글이 없는 엉뚱한 표는 이유를 설명하며 실패한다', async () => {
  const f = tmp('d4.xlsx'); const wb = new ExcelJS.Workbook(); wb.addWorksheet('x').addRow(['회의록', '내용']); await wb.xlsx.writeFile(f);
  const r = Q.analyze(await tables(f));
  assert.strictEqual(r.ok, false);
  assert.ok(r.warnings[0].includes('불량수량'));
  fs.rmSync(f, { force: true });
});

test('공정 이력: 제목 행, ERP 머리글, 양품+불량 수량, 합계 행, 엑셀 날짜시각 셀', async () => {
  const f = tmp('f1.xlsx'); const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('공정이력');
  ws.addRow(['공정 이력 (ERP 추출)']); ws.addRow([]); ws.addRow(['LOT NO', '공정명', '작업시작', '작업종료', '양품수량', '불량수량']);
  const base = Date.UTC(2024, 0, 8, 8);
  for (let i = 0; i < 60; i++) { let t = base + i * 7200e3; for (const [n, c, w] of [['절단', 20, 5], ['도장', 60, 120], ['검사', 15, 5]]) { const st = t + w * 60e3 * (0.5 + rnd()), en = st + c * 60e3; ws.addRow([`L${i}`, n, new Date(st), new Date(en), 98, 2]); t = en; } }
  ws.addRow(['합계', '', '', '', 999, 99]);
  await wb.xlsx.writeFile(f);
  const r = F.analyze(await tables(f));
  assert.ok(r.ok && r.summary.lots === 60 && r.summary.events === 180);
  assert.ok(r.hypotheses.some((h) => h.kind === '대기병목' && h.process === '도장'));
  assert.ok(Math.abs(r.processes[0].defectRate - 0.02) < 1e-9, '양품+불량=투입 계산');
  assert.ok(r.processes[1].waitMed > 60 && r.processes[1].waitMed < 240, '시각이 날짜로 잘리지 않음');
  fs.rmSync(f, { force: true });
});

test('문제 진단이 지저분한 엑셀을 끝까지 처리한다 (E2형 집중 → 원인 가설)', async () => {
  const { spawnSync } = require('child_process');
  const f = tmp('d5.xlsx'); await defectsXlsx(f);
  const out = tmp('p');
  const r = spawnSync('node', [path.join(__dirname, '..', 'bin', 'problem.js'), f, '--target', '1%', '--out', out], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  const rep = JSON.parse(fs.readFileSync(out + '.json', 'utf8'));
  assert.ok(rep.ranked.top.some((x) => x.target === '설비 2호기'));
  for (const e of ['.html', '.json', '.md']) fs.rmSync(out + e, { force: true });
  fs.rmSync(f, { force: true });
});
