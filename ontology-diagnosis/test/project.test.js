'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const JSZip = require('jszip');
const P = require('../src/project');
const R = require('../src/project/report');

process.env.ONTO_TODAY = '2026-11-29';
const diag = { ranked: { top: [
  { causeId: 'QX-03', name: '계측기 관리 약함', strength: '중', target: null, directions: [{ horizon: '즉시', action: '계측기 목록 작성', metric: '교정 만료 수' }, { horizon: '단기', action: '반복 측정 비교', metric: '측정 차이' }] },
  { causeId: 'FX-06', name: '차입 관리 약함', strength: '약', target: null, directions: [{ horizon: '중기', action: '차입금 명세 작성', metric: '명세 보유' }] },
] } };
const fresh = () => { const p = P.init({ name: '시험', company: '가상' }); P.tasksFromCauses(p, diag, { source: 'd.json' }); return p; };

test('진단 결과에서 과제 초안: 승인이 아닌 초안 상태, 담당·기한 없음, 같은 조치는 다시 만들지 않음', () => {
  const p = fresh();
  assert.strictEqual(p.tasks.length, 3);
  assert.ok(p.tasks.every((t) => t.status === '초안' && t.owner === null && t.due === null));
  assert.deepStrictEqual(P.tasksFromCauses(p, diag).length, 0);
  assert.strictEqual(p.causes.length, 2);
  assert.throws(() => P.tasksFromCauses(p, {}), /원인 후보/);
});

test('담당·기한 없이는 계획으로 못 바꾸고, 과거·잘못된 날짜 기한은 거부', () => {
  const p = fresh();
  assert.throws(() => P.setStatus(p, 'T-001', '계획'), /담당자와 기한/);
  assert.throws(() => P.setTask(p, 'T-001', { due: '2026-13-40' }), /실제 날짜/);
  assert.throws(() => P.setTask(p, 'T-001', { due: '2026-11-01' }), /과거/);
  assert.throws(() => P.setTask(p, 'T-001', { owner: '  ' }), /담당자가 비어/);
  P.setTask(p, 'T-001', { owner: '김', due: '2026-12-05' });
  assert.strictEqual(P.setStatus(p, 'T-001', '계획').status, '계획');
});

test('초안 과제에는 진행 기록을 못 남기고, 완료는 근거 있는 진행 기록이 있어야 한다', () => {
  const p = fresh();
  assert.throws(() => P.addProgress(p, 'T-001', { did: 'x' }), /초안/);
  P.setTask(p, 'T-001', { owner: '김', due: '2026-12-05' }); P.setStatus(p, 'T-001', '계획');
  assert.throws(() => P.setStatus(p, 'T-001', '완료'), /근거 자료가 있는 진행 기록/);
  P.addProgress(p, 'T-001', { did: '착수', result: '', evidence: '' });
  assert.strictEqual(p.tasks[0].status, '진행', '첫 진행 기록이 계획→진행');
  assert.throws(() => P.setStatus(p, 'T-001', '완료'), /근거 자료가 있는/, '근거 없는 진행 기록은 완료 근거가 아님');
  P.addProgress(p, 'T-001', { did: '목록 작성', evidence: '대장.xlsx' });
  assert.strictEqual(P.setStatus(p, 'T-001', '완료').status, '완료');
  assert.throws(() => P.addProgress(p, 'T-001', { did: '' }), /한 일/);
});

test('성과: 실측에는 출처가 필수, 목표는 좋은 방향이어야 함, 결과 지표는 방향 필수', () => {
  const p = fresh();
  const base = { metric: '불량률', baseline: 2.1, target: 1.5, better: 'lower', unit: '%' };
  assert.throws(() => P.addResult(p, { ...base, actual: 1.8 }), /출처/);
  assert.throws(() => P.addResult(p, { ...base, target: 3 }), /좋은 방향이 아닙니다/);
  assert.throws(() => P.addResult(p, { ...base, better: undefined }), /좋은 방향/);
  assert.throws(() => P.addResult(p, { ...base, baseline: 'abc' }), /숫자/);
  assert.throws(() => P.addResult(p, { ...base, task: 'T-099' }), /없습니다/);
});

test('성과 판정: 목표 달성·개선(미달)·변화 없음·악화·실측 없음, 높을수록 좋은 지표', () => {
  const ev = (r) => P.evalResult({ kind: 'outcome', ...r });
  const low = { better: 'lower', baseline: 2.0, target: 1.0 };
  assert.strictEqual(ev({ ...low, actual: 0.9 }).verdict, '목표 달성');
  const half = ev({ ...low, actual: 1.5 });
  assert.strictEqual(half.verdict, '개선(목표 미달)'); assert.strictEqual(half.attainment, 50);
  assert.strictEqual(ev({ ...low, actual: 2.0 }).verdict, '변화 없음');
  assert.strictEqual(ev({ ...low, actual: 2.5 }).verdict, '악화');
  assert.strictEqual(ev({ ...low, actual: null }).verdict, '실측 없음');
  const hi = { better: 'higher', baseline: 90, target: 95 };
  assert.strictEqual(ev({ ...hi, actual: 93 }).attainment, 60);
  assert.strictEqual(ev({ ...hi, actual: 88 }).verdict, '악화');
});

test('활동 지표는 성과가 아니다: 개선 건수에 들어가지 않고 따로 표시', () => {
  const p = fresh();
  P.addResult(p, { metric: '대조 완료 건수', kind: 'activity', baseline: 0, target: 2, actual: 2, source: '작업기록' });
  P.addResult(p, { metric: '불량률', baseline: 2, target: 1, better: 'lower', actual: 1.5, source: '검사기록', unit: '%', periodBase: '9월', periodActual: '11월' });
  const S = P.summarize(p);
  assert.strictEqual(S.outcomes.improved, 1); assert.strictEqual(S.outcomes.measured, 1); assert.strictEqual(S.activity, 1);
  assert.strictEqual(P.evalResult(p.results[0]).verdict, '활동 지표(성과 아님)');
});

test('경고: 측정 1회 잠정, 기간·단위·과제 연결 누락', () => {
  const p = fresh();
  const r = P.addResult(p, { metric: '불량률', baseline: 2, target: 1, better: 'lower', actual: 1.5, source: 's' });
  const w = P.warningsOf(r).join(' ');
  assert.ok(w.includes('잠정') && w.includes('집계 기간') && w.includes('단위') && w.includes('과제'));
});

test('요약: 기한 지난 과제, 진행 기록 없는 과제, 완료했지만 실측 결과 없는 과제를 드러낸다', () => {
  const p = fresh();
  P.setTask(p, 'T-001', { owner: '김', due: '2026-11-30' }); P.setStatus(p, 'T-001', '계획');
  P.setTask(p, 'T-002', { owner: '이', due: '2026-12-01' }); P.setStatus(p, 'T-002', '계획');
  P.addProgress(p, 'T-002', { did: 'a', evidence: 'e' }); P.setStatus(p, 'T-002', '완료');
  process.env.ONTO_TODAY = '2026-12-10';
  const S = P.summarize(p);
  process.env.ONTO_TODAY = '2026-11-29';
  assert.deepStrictEqual(S.overdue, ['T-001']);
  assert.deepStrictEqual(S.noProgress, ['T-001']);
  assert.deepStrictEqual(S.doneWithoutResult, ['T-002']);
});

test('접수: 해시·크기 기록, 같은 내용은 중복 표시, 원본은 복사하지 않음', () => {
  const f = path.join(os.tmpdir(), `in-${process.pid}.txt`), g = path.join(os.tmpdir(), `in2-${process.pid}.txt`);
  fs.writeFileSync(f, 'abc'); fs.writeFileSync(g, 'abc');
  const p = P.init({ name: 'x' });
  const a = P.addIntake(p, f), b = P.addIntake(p, g);
  fs.rmSync(f); fs.rmSync(g);
  assert.strictEqual(a.bytes, 3); assert.strictEqual(a.sha256.length, 64);
  assert.strictEqual(b.duplicateOf, 'I-001'); assert.strictEqual(a.duplicateOf, null);
  assert.ok(!JSON.stringify(p).includes('abc'), '자료 내용은 저장하지 않음');
});

test('보고서: 고지·경고·활동 지표 분리가 들어가고 docx가 유효한 zip이며 본문이 같다', async () => {
  const p = fresh();
  P.setTask(p, 'T-001', { owner: '김', due: '2026-12-05' }); P.setStatus(p, 'T-001', '계획'); P.addProgress(p, 'T-001', { did: '목록', evidence: '대장' }); P.setStatus(p, 'T-001', '완료');
  P.addResult(p, { task: 'T-001', metric: '불량률', baseline: 2, target: 1, better: 'lower', actual: 1.5, source: '검사기록', unit: '%' });
  P.addResult(p, { metric: '회의 횟수', kind: 'activity', baseline: 0, target: 3, actual: 3, source: '회의록' });
  const md = R.toMarkdown(p);
  for (const t of ['검토용 초안', '승인이 아니고', '인과는 확인되지 않았습니다', '활동 지표 (성과 아님)', '측정 1회 값', '개선(목표 미달)']) assert.ok(md.includes(t), t);
  assert.ok(R.toHtml(p).includes('<table>'));
  const z = await JSZip.loadAsync(await R.toDocx(p));
  const xml = await z.file('word/document.xml').async('string');
  assert.ok(xml.includes('진단·개선 기록 보고서') && xml.includes('활동 지표') && xml.includes('<w:tbl>'));
});

test('CLI: 흐름 전체, 덮어쓰기 거부, 공백 값 따옴표 안내', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'prj-'));
  const F = path.join(d, 'a.project.json'), J = path.join(d, 'diag.json');
  fs.writeFileSync(J, JSON.stringify(diag));
  const run = (...args) => spawnSync('node', [path.join(__dirname, '..', 'bin', 'project.js'), ...args], { encoding: 'utf8', env: { ...process.env, ONTO_TODAY: '2026-11-29' } });
  assert.strictEqual(run('init', F, '--name', '시험').status, 0);
  assert.notStrictEqual(run('init', F, '--name', '다시').status, 0);
  assert.strictEqual(run('tasks-from', F, J).status, 0);
  assert.strictEqual(run('task', F, 'T-001', '--owner', '김', '--due', '2026-12-05', '--status', '계획').status, 0);
  assert.notStrictEqual(run('task', F, 'T-002', '--status', '계획').status, 0, '담당·기한 없이 계획 불가');
  assert.notStrictEqual(run('result', F, '--metric', '계측', '관련', '--baseline', '1', '--target', '0', '--kind', 'activity').status, 0);
  assert.strictEqual(run('report', F, '--out', path.join(d, 'r')).status, 0);
  assert.ok(fs.existsSync(path.join(d, 'r.docx')) && fs.existsSync(path.join(d, 'r.md')));
  const st = run('status', F); assert.ok(st.stdout.includes('과제 3'));
  fs.rmSync(d, { recursive: true });
});
