'use strict';
/* 회귀 검증: 가상 기업(전부 허구 숫자)에 원인을 하나씩 심고, 진단이 그 원인을 상위 3개 안에 올리는지 확인한다.
   정상 기업에는 원인 후보가 없어야 한다(거짓 경보 확인). 기준표는 예시값이며 이 테스트는 규칙 동작만 본다. */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { readCorpus } = require('../src/loader');
const { loadBenchmark } = require('../src/finance/benchmark');
const F = require('../src/finance');
const { loadKbFile } = require('../src/diagnosis/kb');
const { fromFinance } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const C = require('../src/finance/casereport');

const BENCH = path.join(__dirname, '..', 'samples', 'finance', 'benchmark.EXAMPLE-NOT-REAL.csv');
const KB = path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json');
const BASE = { inv: [1000, 900], ar: [1300, 1250], nca: [4000, 3900], cl: [2000, 1950], ncl: [1000, 1000], sales: [12600, 11500], op: [960, 900], int: [100, 95], ni: [650, 600] };
function csv(o) {
  const v = { ...BASE, ...o }, f = (a) => `"${a[0]}","${a[1]}"`;
  const ca = [0, 1].map((i) => v.inv[i] + v.ar[i] + 300), ta = [0, 1].map((i) => ca[i] + v.nca[i]), tl = [0, 1].map((i) => v.cl[i] + v.ncl[i]), eq = [0, 1].map((i) => ta[i] - tl[i]);
  return `(단위: 천원),,\n과목,당기,전기\nⅠ.유동자산,${f(ca)}\n　1.재고자산,${f(v.inv)}\n　2.매출채권,${f(v.ar)}\nⅡ.비유동자산,${f(v.nca)}\n자산총계,${f(ta)}\nⅠ.유동부채,${f(v.cl)}\nⅡ.비유동부채,${f(v.ncl)}\n부채총계,${f(tl)}\n자본총계,${f(eq)}\n매출액,${f(v.sales)}\n영업이익,${f(v.op)}\n이자비용,${f(v.int)}\n당기순이익(손실),${f(v.ni)}\n`;
}
async function diagnose(o) {
  const rep = F.run((await readCorpus([{ name: 's.csv', kind: 'csv', text: csv(o) }])).docs, await loadBenchmark(BENCH));
  const ranked = rank(await loadKbFile(KB), fromFinance(rep), { answers: {}, topN: 5 });
  return { rep, ranked, ids: ranked.top.map((t) => t.causeId) };
}

const CASES = [
  ['매출채권 회수 지연', { ar: [4200, 1250] }, 'FR-01', 1],
  ['재고 과잉', { inv: [3800, 900] }, 'FR-02', 1],
  ['차입 과다와 이자 부담', { nca: [7000, 3900], cl: [3500, 1950], ncl: [3500, 1000], int: [700, 95], op: [800, 900], ni: [-100, 600] }, 'FR-07', 3],
  ['원가·가격 구조 악화', { op: [120, 900], ni: [-50, 600], sales: [14500, 11500] }, 'FR-06', 1],
  ['자본 잠식', { cl: [7000, 1950], ncl: [2500, 1000], ni: [-900, 600], op: [100, 900] }, 'FR-10', 1],
];
for (const [name, o, expect, within] of CASES) {
  test(`심은 원인 찾기: ${name} → ${expect}이(가) 상위 ${within}위 안`, async () => {
    const r = await diagnose(o);
    assert.strictEqual(r.rep.blocked, false);
    const pos = r.ids.indexOf(expect);
    assert.ok(pos >= 0 && pos < within, `${expect}의 순위 ${pos + 1}, 실제 후보: ${r.ids.join(',')}`);
  });
}

test('정상 기업에는 기준 이탈도 원인 후보도 없다(거짓 경보 없음)', async () => {
  const r = await diagnose({});
  const c = C.build({ rep: r.rep, ranked: r.ranked });
  assert.strictEqual(c.problem.deviations.length, 0);
  assert.deepStrictEqual(r.ids, []);
  assert.ok(C.toMarkdown(c).includes('원인 분석 대상이 없다'));
});

test('보고서는 기승전결을 갖추고, 원인마다 기각 조건·해법이 붙고, 위치에 계정 증감이 나온다', async () => {
  const r = await diagnose({ ar: [4200, 1250] });
  const c = C.build({ rep: r.rep, ranked: r.ranked, company: '가상A' });
  assert.strictEqual(c.causes[0].role, '가장 그럴듯한 원인');
  assert.ok(c.causes[0].refutedIf.length >= 1 && c.causes[0].directions.length >= 1);
  const loc = c.location.find((l) => l.metric === '매출채권회전율');
  assert.ok(loc.accounts.find((a) => a.account.includes('매출채권')).changePct > 200);
  const md = C.toMarkdown(c);
  for (const h of ['## 1. 배경', '## 2. 문제', '## 3. 위치', '## 4. 원인 가설', '## 5. 해법', '## 6. 한계']) assert.ok(md.includes(h), h);
  assert.ok(md.includes('예시값'), '예시 기준표 경고가 한계에 있어야 함');
});

test('차입 과다 사례는 "차입 의존(FR-04)"과 "이자 부담(FR-07)"을 함께 상위 3위 안에 올린다', async () => {
  const r = await diagnose(CASES[2][1]);
  assert.ok(r.ids.slice(0, 3).includes('FR-04') && r.ids.slice(0, 3).includes('FR-07'), r.ids.join(','));
});
