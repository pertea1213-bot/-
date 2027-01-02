#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const { readStatements } = require('../src/finance/statements');
const V = require('../src/valuation');

const HELP = `기업가치 재평가 (범위 추정: 자산·수익·시장 접근 + 특허 로열티 면제법)

  node bin/valuation.js <가정.json> [--statements 재무제표.xlsx|csv] [--out 경로]
  node bin/valuation.js --template > 가정.json     # 입력 양식 출력

이 도구는 어떤 기본값(할인율, 로열티율 등)도 제공하지 않습니다. 모든 가정은 출처·근거와 함께 사용자가 입력합니다.
결과는 비관/기준/낙관 범위이며 공식 평가가 아닙니다. 출력: <out>.html .json .md (기본 ontology-report/valuation)`;

(async () => {
  const a = process.argv.slice(2);
  let file, st, out = 'ontology-report/valuation';
  for (let i = 0; i < a.length; i++) {
    if (a[i] === '--template') { console.log(JSON.stringify(V.template(), null, 2)); return; }
    else if (a[i] === '--statements') st = a[++i];
    else if (a[i] === '--out') out = a[++i];
    else if (a[i] === '-h' || a[i] === '--help') { console.log(HELP); return; }
    else if (a[i].startsWith('--')) { console.error(`알 수 없는 옵션: ${a[i]}`); process.exit(2); }
    else file = a[i];
  }
  if (!file) { console.log(HELP); process.exit(2); }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  let stmt;
  if (st) {
    const { docs } = await readCorpus([{ file: st }]);
    stmt = readStatements(docs);
    if (!Object.keys(stmt.values).length) { console.error('재무제표에서 계정을 읽지 못했습니다 (엑셀/CSV만 지원).'); process.exit(2); }
  }
  const res = V.run(raw, stmt);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(out + '.html', V.toHtml(res));
  fs.writeFileSync(out + '.json', JSON.stringify(res, null, 2));
  fs.writeFileSync(out + '.md', V.toMarkdown(res));
  process.stdout.write(V.toMarkdown(res));
  console.log(`\n보고서: ${out}.html / .json / .md`);
  if (res.blocked) process.exit(1);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
