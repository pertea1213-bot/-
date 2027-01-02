'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { readCorpus } = require('../src/loader');
const Q = require('../src/quality/defects');

const tablesOf = async (inputs) => (await readCorpus(inputs)).docs.flatMap((d) => d.tables);
const lcg = (seed) => { let s = seed; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; };
function make(rate, seed = 7) {
  const rnd = lcg(seed);
  const rows = ['설비,작업자,생산수량,불량수량'];
  for (let i = 0; i < 90; i++) {
    const e = ['E1', 'E2', 'E3'][i % 3], n = 300; let k = 0;
    for (let j = 0; j < n; j++) if (rnd() < rate(e)) k++;
    rows.push(`${e},W${(i % 4) + 1},${n},${k}`);
  }
  return rows.join('\n');
}

test('심어둔 설비 효과를 집중 가설로 잡는다', async () => {
  const res = Q.analyze(await tablesOf([{ file: path.join(__dirname, '..', 'samples', 'quality', 'defects.csv') }]));
  const h = res.hypotheses.filter((x) => x.kind === '집중');
  assert.ok(h.some((x) => x.dim === '설비' && x.value === 'E2'));
  const e2 = h.find((x) => x.dim === '설비' && x.value === 'E2');
  assert.ok(e2.rate > 0.04 && e2.ci[0] < e2.rate && e2.rate < e2.ci[1]);
  assert.ok(e2.caveats.some((c) => c.includes('작업자=W3')), '작업자 W3와의 교락을 경고해야 함');
});

test('공정 P1은 E2에 딸려 높아 보이는 것으로 표시된다 (오귀속 방지)', async () => {
  const res = Q.analyze(await tablesOf([{ file: path.join(__dirname, '..', 'samples', 'quality', 'defects.csv') }]));
  const p1 = res.hypotheses.find((x) => x.dim === '공정' && x.value === 'P1' && x.kind === '집중');
  assert.ok(p1 && p1.caveats.some((c) => c.includes('설비 "E2"') && c.includes('딸려')));
});

test('효과가 없는 데이터에서는 집중 가설을 내지 않는다', async () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const res = Q.analyze(await tablesOf([{ name: 'n.csv', kind: 'csv', text: make(() => 0.02, seed) }]));
    assert.strictEqual(res.hypotheses.filter((x) => x.kind === '집중').length, 0, `seed ${seed}`);
  }
});

test('생산수량(분모)이 없으면 불량률을 계산하지 않고 이유를 알린다', async () => {
  const res = Q.analyze(await tablesOf([{ name: 'n.csv', kind: 'csv', text: '설비,불량수량\nE1,3\nE2,9\nE3,1\n' }]));
  assert.strictEqual(res.ok, false);
  assert.ok(res.warnings[0].includes('분모'));
});

test('표본이 부족한 그룹은 판단 보류하고 "문제 없음"으로 읽히지 않게 경고한다', async () => {
  const res = Q.analyze(await tablesOf([{ name: 'n.csv', kind: 'csv', text: '설비,생산수량,불량수량\nE1,20,1\nE2,20,0\nE3,20,0\n' }]));
  assert.strictEqual(res.hypotheses.length, 0);
  assert.ok(res.warnings.some((w) => w.includes('표본이 부족')));
});

test('로트번호 같은 고유값이 많은 열은 구분 열에서 제외한다', async () => {
  const rows = ['공정,작업자,생산수량,불량수량'];
  for (let i = 0; i < 80; i++) rows.push(`P1,W${i},200,${i % 5}`);
  for (let i = 0; i < 80; i++) rows.push(`P2,W${i},200,${i % 5}`);
  const res = Q.analyze(await tablesOf([{ name: 'n.csv', kind: 'csv', text: rows.join('\n') }]));
  assert.ok(res.warnings.some((w) => w.includes('작업자') && w.includes('제외')));
});

test('통계 보조함수: BH 보정은 단조이고 Wilson 구간은 [0,1] 안', () => {
  const q = Q.bh([0.001, 0.04, 0.03, 0.9]);
  assert.ok(q.every((x) => x >= 0 && x <= 1));
  assert.ok(q[0] <= q[2] && q[2] <= q[3]);
  const [lo, hi] = Q.wilson(0, 50);
  assert.ok(lo === 0 && hi > 0 && hi < 0.2);
});

test('CLI: 격차 분석/재무/불량 도구가 실행되고 종료코드를 지킨다', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const bin = (n) => path.join(__dirname, '..', 'bin', n);
  const S = (...p) => path.join(__dirname, '..', 'samples', ...p);
  const tmp = path.join(os.tmpdir(), `cli-${process.pid}`);
  assert.strictEqual(spawnSync('node', [bin('gap.js'), S('gap', 'company-eval.csv'), '--out', tmp + '-g']).status, 0);
  assert.strictEqual(spawnSync('node', [bin('quality.js'), S('quality', 'defects.csv'), '--out', tmp + '-q']).status, 0);
  const ok = spawnSync('node', [bin('finance.js'), S('finance', 'company.csv'), '--benchmark', S('finance', 'benchmark.EXAMPLE-NOT-REAL.csv'), '--out', tmp + '-f']);
  assert.strictEqual(ok.status, 0);
  assert.strictEqual(spawnSync('node', [bin('finance.js')]).status, 2);
  assert.strictEqual(spawnSync('node', [bin('quality.js'), S('gap', 'company-eval.csv'), '--out', tmp + '-x']).status, 1); // 분모 없음
  for (const s of ['-g.html', '-g.json', '-g.md', '-q.json', '-q.md', '-f.html', '-f.json', '-f.md', '-x.json', '-x.md']) require('fs').rmSync(tmp + s, { force: true });
});
