#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const P = require('../src/project');
const R = require('../src/project/report');

const HELP = `진단 → 과제 → 진행 → 성과 → 보고 기록 (프로젝트 파일 1개: <이름>.project.json)

  node bin/project.js init <파일> --name 이름 [--company 회사]
  node bin/project.js intake <파일> <자료...> [--note 메모] [--security 내부|공개|기밀]
  node bin/project.js tasks-from <파일> <진단결과.json> [--top 5]     (assess/problem/finance가 만든 *-causes.json)
  node bin/project.js task <파일> <T-001> [--owner 이름] [--due YYYY-MM-DD] [--title 제목] [--status 계획|진행|완료|보류]
  node bin/project.js progress <파일> <T-001> --did "한 일" [--result "확인한 결과"] [--evidence "근거 자료 이름"]
  node bin/project.js result <파일> --metric 지표 --baseline 값 --target 값 [--actual 값 --source 출처]
         [--kind outcome|activity] [--better lower|higher] [--unit 단위] [--task T-001] [--period-base 기간 --period-actual 기간]
  node bin/project.js status <파일>
  node bin/project.js report <파일> [--out 경로]      (.md .html .docx 검토용 초안)

원칙: 과제 초안은 승인이 아닙니다(담당·기한이 있어야 계획). 완료는 근거 있는 진행 기록이 있어야 하며 효과를 뜻하지 않습니다.
결과 지표(불량률 등)만 개선으로 셉니다. 활동 지표(작업 건수 등)는 성과가 아닙니다. 실측값에는 출처가 필요합니다.`;

const a = process.argv.slice(2);
if (!a.length || a[0] === '-h' || a[0] === '--help') { console.log(HELP); process.exit(a.length ? 0 : 2); }
const cmd = a.shift();
const file = a.shift();
const pos = [], o = {};
for (let i = 0; i < a.length; i++) {
  if (a[i].startsWith('--')) { const k = a[i].slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); if (a[i + 1] === undefined || a[i + 1].startsWith('--')) { console.error(`옵션 ${a[i]}에 값이 필요합니다.`); process.exit(2); } o[k] = a[++i]; } else pos.push(a[i]);
}
const fail = (e) => { console.error('오류: ' + e.message); process.exit(1); };
(async () => {
  try {
    if (!file) { console.log(HELP); process.exit(2); }
    if (cmd === 'init') {
      if (fs.existsSync(file)) throw new Error(`${file}이(가) 이미 있습니다(덮어쓰지 않음).`);
      P.save(file, P.init({ name: o.name, company: o.company })); console.log(`프로젝트 파일 생성: ${file}`); return;
    }
    const p = P.load(file);
    const expect = { intake: Infinity, 'tasks-from': 1, task: 1, progress: 1, result: 0, status: 0, report: 0 }[cmd];
    if (expect !== undefined && pos.length > expect) throw new Error(`인자가 너무 많습니다(${pos.slice(expect).join(' ')}). 값에 공백이 있으면 따옴표로 감싸세요. 예: --metric "계측 관련 불량률"`);
    if (cmd === 'intake') {
      if (!pos.length) throw new Error('접수할 자료 파일이 필요합니다.');
      for (const f of pos) { const r = P.addIntake(p, f, { note: o.note, security: o.security }); console.log(`${r.id} 접수: ${r.file} (${r.bytes}byte, sha256 ${r.sha256.slice(0, 12)})${r.duplicateOf ? ` — ${r.duplicateOf}과 같은 내용` : ''}. 접수는 내용 확인·승인이 아닙니다.`); }
    } else if (cmd === 'tasks-from') {
      if (!pos[0]) throw new Error('진단 결과 JSON이 필요합니다.');
      const added = P.tasksFromCauses(p, JSON.parse(fs.readFileSync(pos[0], 'utf8')), { top: Number(o.top) || 5, source: path.basename(pos[0]) });
      console.log(`과제 초안 ${added.length}건 추가(전체 ${p.tasks.length}건). 초안은 승인이 아닙니다: 담당·기한을 정한 뒤 "계획"으로 바꾸세요.`);
      added.slice(0, 10).forEach((t) => console.log(`  ${t.id} [${t.horizon}] ${t.title}  ← ${t.causeId}(${t.causeStrength})`));
    } else if (cmd === 'task') {
      if (!pos[0]) throw new Error('과제 ID가 필요합니다.');
      P.setTask(p, pos[0], { owner: o.owner, due: o.due, title: o.title });
      if (o.status) P.setStatus(p, pos[0], o.status);
      const t = p.tasks.find((x) => x.id === pos[0]); console.log(`${t.id}: 담당 ${t.owner || '-'} / 기한 ${t.due || '-'} / 상태 ${t.status}`);
    } else if (cmd === 'progress') {
      const r = P.addProgress(p, pos[0], { did: o.did, result: o.result, evidence: o.evidence }); console.log(`${r.id} 진행 기록 저장(과제 ${r.task}). 검토·승인은 별도입니다.`);
    } else if (cmd === 'result') {
      const r = P.addResult(p, { ...o, task: o.task, periodBase: o.periodBase, periodActual: o.periodActual });
      const e = P.evalResult(r); console.log(`${r.id} 성과 기록: ${r.metric} — ${e.verdict}${e.attainment !== undefined ? ` (목표 달성도 ${e.attainment}%)` : ''}`);
      P.warningsOf(r).forEach((w) => console.log('  ⚠ ' + w));
    } else if (cmd === 'status') {
      const S = P.summarize(p);
      console.log(`${p.name}: 접수 ${p.intake.length} / 원인 ${p.causes.length} / 과제 ${S.total}(${P.TASK_STATUS.map((s) => `${s} ${S.tasks[s]}`).join(', ')}) / 진행 기록 ${p.progress.length} / 성과 기록 ${p.results.length}`);
      console.log(`결과 지표: 실측 ${S.outcomes.measured}, 개선 ${S.outcomes.improved}, 목표 달성 ${S.outcomes.achieved}, 악화 ${S.outcomes.worse}, 실측 없음 ${S.outcomes.unmeasured} / 활동 지표 ${S.activity}(성과 아님)`);
      if (S.overdue.length) console.log(`⚠ 기한 지난 과제: ${S.overdue.join(', ')}`);
      if (S.noProgress.length) console.log(`⚠ 진행 기록 없는 과제: ${S.noProgress.join(', ')}`);
      if (S.doneWithoutResult.length) console.log(`⚠ 완료했지만 실측 결과 지표 없음: ${S.doneWithoutResult.join(', ')}`);
      return;
    } else if (cmd === 'report') {
      const out = o.out || file.replace(/\.project\.json$|\.json$/, '') + '-report';
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out + '.md', R.toMarkdown(p)); fs.writeFileSync(out + '.html', R.toHtml(p)); fs.writeFileSync(out + '.docx', await R.toDocx(p));
      console.log(`보고서 초안: ${out}.md / .html / .docx (검토용, 최종 승인·발행은 사람이 합니다)`); return;
    } else { console.log(HELP); process.exit(2); }
    P.save(file, p);
  } catch (e) { fail(e); }
})();
