#!/usr/bin/env node
'use strict';
const fs = require('fs');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { loadDomain, coverageMarkdown } = require('../src/onto/seed');
const [cmd, arg] = process.argv.slice(2);
const usage = () => { console.error('사용법:\n  onto.js model                  상위 모델 요약\n  onto.js coverage <FDE 폴더>    FDE v6 사례 수용 점검\n  onto.js validate <그래프.json> 사례 그래프 검증'); process.exit(2); };
try {
  const M = load();
  if (cmd === 'model') {
    console.log(`${M.name} ${M.version} (${M.status})\n유형 ${M.types.length}: ${M.types.map((t) => t.name).join(', ')}\n관계 ${M.relations.length}: ${M.relations.map((r) => r.name).join(', ')}\n제약 ${M.constraints.length}`);
  } else if (cmd === 'coverage') {
    if (!arg) usage();
    const c = loadDomain(arg, M);
    process.stdout.write(coverageMarkdown(c));
    process.exit(c.ok ? 0 : 1);
  } else if (cmd === 'validate') {
    if (!arg) usage();
    const r = validate(JSON.parse(fs.readFileSync(arg, 'utf8')), M);
    for (const v of r.all) console.log(`[${v.severity === 'error' ? '오류' : '경고'}] ${v.code} ${v.message}`);
    console.log(r.ok ? `통과(경고 ${r.warnings.length}건)` : `실패(오류 ${r.errors.length}건, 경고 ${r.warnings.length}건)`);
    process.exit(r.ok ? 0 : 1);
  } else usage();
} catch (e) { console.error(e.message); process.exit(2); }
