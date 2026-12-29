#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const { loadBenchmark } = require('../src/finance/benchmark');
const F = require('../src/finance');

const HELP = `재무제표 비율 진단 (기준표 비교)

  node bin/finance.js <재무제표.xlsx|csv> --benchmark <기준표.csv|xlsx> [--industry 업종] [--size 규모] [--method avg|end] [--out 경로]

재무제표: 과목 | 당기 | 전기 형태의 엑셀/CSV (대차대조표·손익계산서가 여러 시트여도 됨). PDF는 지원하지 않습니다.
기준표 열: 업종, 규모, 지표, 평균 (선택: 중앙값, 기준연도, 출처, 산식) — 값은 사용자가 공식 자료에서 옮겨 와야 합니다.
출력: <out>.html .json .md  (기본 ontology-report/finance)`;

(async () => {
  const a = process.argv.slice(2);
  const o = { files: [], out: 'ontology-report/finance', method: 'avg' };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--benchmark') o.benchmark = a[++i];
    else if (k === '--industry') o.industry = a[++i];
    else if (k === '--size') o.size = a[++i];
    else if (k === '--method') o.method = a[++i];
    else if (k === '--out') o.out = a[++i];
    else if (k === '-h' || k === '--help') { console.log(HELP); return; }
    else if (k.startsWith('--')) { console.error(`알 수 없는 옵션: ${k}`); process.exit(2); }
    else o.files.push(k);
  }
  if (!o.files.length || !o.benchmark) { console.log(HELP); process.exit(2); }
  if (!['avg', 'end'].includes(o.method)) { console.error('--method는 avg 또는 end'); process.exit(2); }
  const { docs, warnings } = await readCorpus(o.files.map((file) => ({ file })));
  if (!docs.length) { console.error('읽을 수 있는 재무제표가 없습니다.\n' + warnings.map((w) => ' - ' + w).join('\n')); process.exit(2); }
  const rep = F.run(docs, await loadBenchmark(o.benchmark), o);
  rep.warnings.push(...warnings);
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out + '.html', F.toHtml(rep));
  fs.writeFileSync(o.out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(o.out + '.md', F.toMarkdown(rep));
  process.stdout.write(F.toMarkdown(rep));
  console.log(`\n보고서: ${o.out}.html / .json / .md`);
  if (rep.blocked) process.exit(1);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
