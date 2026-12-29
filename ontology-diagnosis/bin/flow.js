#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const F = require('../src/flow/process');

const HELP = `공정 흐름 관계도 — 로트가 공정을 통과한 기록에서 흐름·대기·재작업·불량을 그리고 병목 후보를 가설로 제시

  node bin/flow.js <공정이력.xlsx|csv...> [--min-lots 30] [--out 경로]

필요 열: 로트번호, 공정, 시작시각, 종료시각  (선택: 투입수량, 불량수량, 순서)
시각은 "2024-03-05 14:30" 형태(엑셀 날짜·시간 셀 가능). 날짜만 있으면 정확도가 낮아집니다.
출력: <out>.html(관계도) .json .md  (기본 ontology-report/flow)`;

(async () => {
  const a = process.argv.slice(2), files = [], cfg = {};
  let out = 'ontology-report/flow';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--out') out = a[++i];
    else if (a[i] === '--min-lots') cfg.minLots = Number(a[++i]);
    else if (a[i] === '-h' || a[i] === '--help') { console.log(HELP); return; }
    else if (a[i].startsWith('--')) { console.error(`알 수 없는 옵션: ${a[i]}`); process.exit(2); }
    else files.push(a[i]);
  }
  if (!files.length) { console.log(HELP); process.exit(2); }
  const { docs, warnings } = await readCorpus(files.map((file) => ({ file })));
  const res = F.analyze(docs.flatMap((d) => d.tables), cfg);
  res.warnings.unshift(...warnings);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out + '.html', F.toHtml(res));
  fs.writeFileSync(out + '.json', JSON.stringify(res, null, 2));
  fs.writeFileSync(out + '.md', F.toMarkdown(res));
  process.stdout.write(F.toMarkdown(res));
  if (!res.ok) process.exit(1);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
