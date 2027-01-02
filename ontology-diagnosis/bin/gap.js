#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const { loadReference } = require('../src/gap/reference');
const { analyze } = require('../src/gap/analyze');
const R = require('../src/gap/report');

const HELP = `기준 모델 대비 격차 분석 (문서 점검형: 인사·마케팅·생산·품질)

  node bin/gap.js <파일...> [--reference 기준모델.json|csv|xlsx] [--out 경로]

입력: .csv .xlsx .txt .md .docx .pptx .hwpx .pdf (.hwp/.doc/.ppt/.xls는 변환 필요)
기본 기준 모델: reference/standard-model.draft.json (초안 — 귀사 표준 모델로 교체하세요)
출력: <out>.html .json .md  (기본 ontology-report/gap)`;

(async () => {
  const a = process.argv.slice(2);
  const files = [];
  let refFile = path.join(__dirname, '..', 'reference', 'standard-model.draft.json'), out = 'ontology-report/gap';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--reference') refFile = a[++i];
    else if (a[i] === '--out') out = a[++i];
    else if (a[i] === '-h' || a[i] === '--help') { console.log(HELP); return; }
    else if (a[i].startsWith('--')) { console.error(`알 수 없는 옵션: ${a[i]}`); process.exit(2); }
    else files.push(a[i]);
  }
  if (!files.length) { console.log(HELP); process.exit(2); }
  const ref = await loadReference(refFile);
  const { docs, warnings } = await readCorpus(files.map((file) => ({ file })));
  if (!docs.length) { console.error('읽을 수 있는 문서가 없습니다.\n' + warnings.map((w) => ' - ' + w).join('\n')); process.exit(2); }
  const rep = R.build(ref, analyze(ref, docs), docs, warnings);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out + '.html', R.toHtml(rep));
  fs.writeFileSync(out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(out + '.md', R.toMarkdown(rep));
  process.stdout.write(R.toMarkdown(rep));
  console.log(`\n보고서: ${out}.html / .json / .md`);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
