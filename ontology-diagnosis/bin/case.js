#!/usr/bin/env node
'use strict';
/* 사례 일괄 실행: 재무제표(+자체·공동 진단 응답) → 진단 → 원인 → 과제 초안 → 보고서를 한 번에. 기존 CLI를 순서대로 호출한다. */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const B = (n) => path.join(__dirname, n);
const HELP = `사례 일괄 실행

  node bin/case.js --name "프로젝트명" --out-dir 폴더 [--company 회사] \\
      [--finance 재무제표... --benchmark 기준표.csv --industry 제조업 --size 중소기업 [--stat mean|median]] \\
      [--self 자체응답.xlsx] [--consultant 컨설턴트응답.xlsx] [--top 5]

  재무제표만 주면 재무 진단, 응답을 함께 주면 5개 영역 설문 진단과 재무 데이터 교차 확인까지 합니다.
  결과: <out-dir>/ 에 진단 보고서, 원인 가설, <이름>.project.json(접수 이력·과제 초안), 기록 보고서(.md/.html/.docx).
  과제는 초안입니다(담당·기한을 정해야 계획). 모든 산출물은 입력한 폴더에만 쓰며 저장소에 올리지 마세요(기업 자료 포함 가능).`;
const a = process.argv.slice(2);
const o = { fin: [], top: '5' };
const takeMany = (i) => { const xs = []; while (a[i + 1] && !a[i + 1].startsWith('--')) xs.push(a[++i]); return [xs, i]; };
for (let i = 0; i < a.length; i++) {
  const k = a[i];
  if (k === '--finance') { const [xs, j] = takeMany(i); o.fin = xs; i = j; }
  else if (['--name', '--company', '--out-dir', '--benchmark', '--industry', '--size', '--stat', '--self', '--consultant', '--top'].includes(k)) o[k.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = a[++i];
  else if (k === '-h' || k === '--help') { console.log(HELP); process.exit(0); }
  else { console.error(`알 수 없는 옵션: ${k}`); process.exit(2); }
}
const fail = (m) => { console.error(`오류: ${m}`); process.exit(2); };
if (!o.name || !o.outDir) fail('--name과 --out-dir가 필요합니다.\n' + HELP);
if (!o.fin.length && !o.self) fail('--finance 또는 --self 중 하나는 있어야 합니다.');
if (o.fin.length && !o.benchmark) fail('--finance에는 --benchmark가 필요합니다.');
for (const f of [...o.fin, o.self, o.consultant, o.benchmark].filter(Boolean)) if (!fs.existsSync(f)) fail(`파일이 없습니다: ${f}`);
if (o.consultant && !o.self) fail('--consultant는 --self와 함께 주세요(둘을 비교해야 불일치를 볼 수 있습니다).');
fs.mkdirSync(o.outDir, { recursive: true });
const run = (script, args, label) => {
  const r = spawnSync('node', [B(script), ...args], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(`실패(${label}): ${(r.stderr || r.stdout).trim().split('\n').slice(-3).join(' / ')}`); process.exit(r.status || 1); }
  return r.stdout;
};
const fargs = o.fin.length ? ['--finance', ...o.fin, '--benchmark', o.benchmark, ...(o.industry ? ['--industry', o.industry] : []), ...(o.size ? ['--size', o.size] : []), ...(o.stat ? ['--stat', o.stat] : [])] : [];
let causes;
if (o.self) {
  const out = path.join(o.outDir, 'assess');
  run('assess.js', ['run', '--self', o.self, ...(o.consultant ? ['--consultant', o.consultant] : []), ...fargs, ...(o.company ? ['--company', o.company] : []), '--out', out], 'assess');
  causes = `${out}-causes.json`;
} else {
  const out = path.join(o.outDir, 'finance');
  run('finance.js', [...o.fin, '--benchmark', o.benchmark, ...(o.industry ? ['--industry', o.industry] : []), ...(o.size ? ['--size', o.size] : []), ...(o.stat ? ['--stat', o.stat] : []), '--out', out], 'finance');
  causes = `${out}-causes.json`;
}
if (!fs.existsSync(causes)) fail(`원인 가설 파일이 만들어지지 않았습니다(${causes}). 기준 대비 주의·미흡 신호가 없었을 수 있습니다.`);
const pj = path.join(o.outDir, `${o.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}.project.json`);
if (fs.existsSync(pj)) fail(`이미 있습니다: ${pj} (덮어쓰지 않습니다. 다른 --name이나 --out-dir을 쓰세요)`);
run('project.js', ['init', pj, '--name', o.name, ...(o.company ? ['--company', o.company] : [])], 'init');
run('project.js', ['intake', pj, ...o.fin, ...[o.self, o.consultant].filter(Boolean)], 'intake');
const t = run('project.js', ['tasks-from', pj, causes, '--top', o.top], 'tasks-from');
run('project.js', ['report', pj, '--out', path.join(o.outDir, 'project-report')], 'report');
console.log(`완료: ${o.outDir}`);
console.log(t.trim().split('\n').slice(0, 1).join('\n'));
console.log(`- 진단 결과: ${o.self ? 'assess.html/.md' : 'finance.html/.md'}, 원인 가설: ${path.basename(causes)}`);
console.log(`- 프로젝트 파일: ${pj}\n- 기록 보고서: project-report.md/.html/.docx (검토용 초안)`);
console.log('다음: 과제 초안에 담당·기한을 정하세요 — node bin/project.js task <프로젝트파일> T-001 --owner 이름 --due YYYY-MM-DD --status 계획');
