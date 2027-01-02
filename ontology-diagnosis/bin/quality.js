#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const Q = require('../src/quality/defects');

const HELP = `불량 발생 집중도 분석 — 어느 공정/설비/작업자/협력사/기간에 불량이 몰리는지 가설로 제시

  node bin/quality.js <불량기록.xlsx|csv...> [--min-units 100] [--out 경로]

필요 열: 불량수량, 생산수량(분모), 그리고 공정·설비·작업자·협력사·라인·교대조·제품 중 하나 이상, 선택: 일자
분모(생산수량)가 없으면 불량률을 계산할 수 없어 분석하지 않습니다.
출력: <out>.html(관계도) .json .md (기본 ontology-report/quality)`;

(async () => {
  const a = process.argv.slice(2), files = [], cfg = {};
  let out = 'ontology-report/quality';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--out') out = a[++i];
    else if (a[i] === '--min-units') cfg.minUnits = Number(a[++i]);
    else if (a[i] === '-h' || a[i] === '--help') { console.log(HELP); return; }
    else if (a[i].startsWith('--')) { console.error(`알 수 없는 옵션: ${a[i]}`); process.exit(2); }
    else files.push(a[i]);
  }
  if (!files.length) { console.log(HELP); process.exit(2); }
  const { docs, warnings } = await readCorpus(files.map((file) => ({ file })));
  const res = Q.analyze(docs.flatMap((d) => d.tables), cfg);
  res.warnings.unshift(...warnings);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out + '.html', Q.toHtml(res));
  fs.writeFileSync(out + '.json', JSON.stringify(res, null, 2));
  fs.writeFileSync(out + '.md', Q.toMarkdown(res));
  process.stdout.write(Q.toMarkdown(res));
  if (!res.ok) process.exit(1);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
