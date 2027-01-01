'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { loadBenchmark, byStat, select, compare } = require('../src/finance/benchmark');

const S = path.join(__dirname, '..', 'scripts', 'bok-benchmark.js');
const tmp = (n) => path.join(os.tmpdir(), `bok-${process.pid}-${n}`);
const MET = ['매출액증가율', '총자산증가율', '유형자산증가율', '매출액영업이익률', '매출액순이익률', '이자보상비율', '부채비율', '차입금의존도'];
const f = (x) => String(x).padStart(8);
// 실제 pdftotext 출력 서식을 흉내 낸 합성 텍스트 (숫자는 전부 가상)
function fixture({ narrative = 5.2 } = {}) {
  const L = ['개황', ` 매출액증가율     3.7    3.4     4.1     2.4    2.0     3.0`, ` 매출액영업이익률     4.6    5.6     3.0     5.2    6.7     2.8`, ` 부채비율     119.9 101.5    162.7   116.2   99.6   155.2`,
    `수익성 면에서 매출액영업이익률(4.6%→${narrative}%)과`, `안정성 면에서 부채비율(119.9%→116.2%)과`];
  while (L.length < 60000) L.push('');
  const blk = (h, base) => { L.push(h); MET.forEach((m, k) => { const v = (d) => Array(9).fill(0).map((_, i) => f(m === '부채비율' && d === 100 ? 116.1 : ((base + k) * 10 + d + i) / 10)).join(' '); L.push(`   1분위 ${v(0)}`, `   ${m.split('').join(' ')}   2분위 ${v(100)}`, `   3분위 ${v(200).replace(/\s*[\d.]+$/, '       *')}`); }); };
  blk('전산업', 1); blk('C. 제조업', 2); blk('비제조업', 3);
  return L.join('\n');
}
const run = (txt) => { const p = tmp('f.txt'); fs.writeFileSync(p, txt); const r = spawnSync('node', [S, p, '2025', 'https://example.invalid/x'], { encoding: 'utf8' }); fs.rmSync(p, { force: true }); return r; };

test('BOK 추출: 평균은 개황 표, 중위수는 분위수 2분위 2025 열, 이자보상비율은 배로 변환, 비공표(*)가 있어도 읽는다', () => {
  const r = run(fixture());
  assert.strictEqual(r.status, 0, r.stderr);
  const rows = r.stdout.trim().split('\n').map((l) => l.split(','));
  const get = (ind, sz, m) => rows.find((x) => x[0] === ind && x[1] === sz && x[2] === m);
  assert.strictEqual(get('전산업', '종합', '매출액영업이익률')[3], '5.2');
  assert.strictEqual(get('전산업', '대기업', '부채비율')[3], '99.6');
  assert.strictEqual(get('전산업', '종합', '매출액순이익률')[3], '', '개황 표에 없는 평균은 비워 둠(만들지 않음)');
  // 2분위 2025 종합 = 세 번째 값. 이자보상비율 k=5 → (1+5)*10+100+2 = 162 → 16.2 → ÷100 = 0.162
  assert.strictEqual(get('전산업', '종합', '이자보상배율')[4], '0.162');
  assert.ok(get('제조업', '종합', '부채비율') && get('비제조업', '종합', '부채비율'));
  assert.ok(r.stdout.includes('PDF') && r.stdout.includes('https://example.invalid/x'));
});

test('BOK 추출: 개황 표가 본문 문장과 다르면 추측하지 않고 실패한다', () => {
  const r = run(fixture({ narrative: 9.9 }));
  assert.strictEqual(r.status, 1);
  assert.ok(r.stderr.includes('본문 문장과 다릅니다'));
});

test('BOK 추출: 블록 행이 모자라면 실패한다', () => {
  const r = run(fixture().replace(/\n   차 입 금 의 존 도.*\n.*\n/, '\n'));
  assert.strictEqual(r.status, 1);
});

test('기준표: 평균 없이 중앙값만 있는 행은 --stat median에서만 쓰이고, 평균 모드에서는 제외된다', async () => {
  const p = tmp('b.csv');
  fs.writeFileSync(p, '업종,규모,지표,평균,중앙값,기준연도,출처\nA,S,부채비율,150,100,2025,x\nA,S,이자보상배율,,2,2025,x\n');
  const d = await loadBenchmark(p); fs.rmSync(p, { force: true });
  assert.strictEqual(d.length, 2);
  assert.deepStrictEqual(byStat(d, 'mean').map((x) => x.metric), ['부채비율']);
  const med = byStat(d, 'median');
  assert.deepStrictEqual(med.map((x) => x.value), [100, 2]);
  assert.ok(med[0].source.includes('중앙값 기준'));
  assert.ok(select(med).length === 2);
});

test('기준값이 0에 가까운 %지표는 상대 차이를 참고용으로 표시한다', () => {
  const r = compare([{ name: '매출액증가율', value: 9, unit: '%', better: 'high', formula: '' }], [{ metric: '매출액증가율', value: -0.4 }]);
  assert.strictEqual(r.rows[0].unstable, true);
  const r2 = compare([{ name: '부채비율', value: 90, unit: '%', better: 'low', formula: '' }], [{ metric: '부채비율', value: 120 }]);
  assert.strictEqual(r2.rows[0].unstable, false);
});

test('OCR 토큰 정규화: 누락된 소수점 복원, 쉼표 소수점, 천 단위 쉼표, 잡음 거부', () => {
  const { normToken } = require('../scripts/bok-ocr');
  assert.strictEqual(normToken('741'), 7.41);
  assert.strictEqual(normToken('-102'), -1.02);
  assert.strictEqual(normToken('84,93'), 84.93);
  assert.strictEqual(normToken('1,052.20'), 1052.2);
  assert.strictEqual(normToken('7'), null, '한 자리 잡음은 거부');
  assert.strictEqual(normToken('7.7'), null, '소수 둘째 자리가 없으면 거부(표는 항상 2자리)');
  assert.strictEqual(normToken('--'), null);
});

test('--stat median: 중앙값이 없는 지표는 제외하고 그 사실을 경고한다', async () => {
  const F = require('../src/finance');
  const { readCorpus } = require('../src/loader');
  const b = tmp('m.csv');
  fs.writeFileSync(b, '업종,규모,지표,평균,중앙값\nA,S,부채비율,150,100\nA,S,유동비율,130,\n');
  const c = tmp('c.csv');
  fs.writeFileSync(c, '과목,당기,전기\n유동자산,60,55\n자산총계,100,94\n유동부채,50,40\n부채총계,60,52\n자본총계,40,42\n매출액,120,110\n');
  const docs = (await readCorpus([{ file: c }])).docs;
  const r = F.run(docs, await loadBenchmark(b), { stat: 'median' });
  fs.rmSync(b, { force: true }); fs.rmSync(c, { force: true });
  assert.ok(r.warnings.some((w) => w.includes('중앙값이 없는 지표') && w.includes('유동비율')));
  assert.strictEqual(r.ratios.find((x) => x.name === '유동비율').status, '기준없음');
  assert.strictEqual(r.ratios.find((x) => x.name === '부채비율').benchmark.value, 100);
});
