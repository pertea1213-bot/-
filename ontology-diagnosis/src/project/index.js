'use strict';
/**
 * 진단 이후 단계: 과제 → 진행 → 성과 → 보고. 프로젝트 파일(JSON) 하나에 기록한다.
 * 원칙: 과제 초안은 승인이 아니다 / 완료는 효과가 아니다 / 성과는 결과 지표만 개선으로 세고 활동 지표는 따로 둔다 /
 *       실측 값에는 출처가 필수 / 한 번의 측정은 잠정이며 과제와의 인과는 확인되지 않은 것으로 표시한다.
 */
const fs = require('fs');
const crypto = require('crypto');

const TASK_STATUS = ['초안', '계획', '진행', '완료', '보류'];
const ORDER = { 초안: 0, 계획: 1, 진행: 2, 완료: 3 };
const today = () => process.env.ONTO_TODAY || new Date().toISOString().slice(0, 10);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const num = (v, name) => { const n = Number(String(v).replace(/,/g, '')); if (v === undefined || v === null || v === '' || !Number.isFinite(n)) throw new Error(`${name}은(는) 숫자여야 합니다 ("${v}").`); return n; };
const nextId = (arr, p) => `${p}-${String(arr.reduce((m, x) => Math.max(m, Number(x.id.split('-')[1])), 0) + 1).padStart(3, '0')}`;

function init({ name, company = '' }) {
  if (!name) throw new Error('프로젝트 이름(--name)이 필요합니다.');
  return { version: 1, name, company, created: today(), intake: [], causes: [], tasks: [], progress: [], results: [], notes: [] };
}
function load(file) { const p = JSON.parse(fs.readFileSync(file, 'utf8')); if (p.version !== 1 || !Array.isArray(p.tasks)) throw new Error('프로젝트 파일 형식이 아닙니다.'); return p; }
function save(file, p) { fs.writeFileSync(file, JSON.stringify(p, null, 2)); }

/** 접수 이력: 파일 이름·크기·해시·날짜. 접수는 내용 확인이나 승인이 아니다. 원본은 복사하지 않고 해시로만 식별한다. */
function addIntake(p, file, { note = '', security = '내부' } = {}) {
  const buf = fs.readFileSync(file);
  const sha = crypto.createHash('sha256').update(buf).digest('hex');
  const name = require('path').basename(file);
  const same = p.intake.filter((x) => x.sha256 === sha);
  const rec = { id: nextId(p.intake, 'I'), file: name, bytes: buf.length, sha256: sha, date: today(), security, note, duplicateOf: same.length ? same[0].id : null };
  p.intake.push(rec);
  return rec;
}

/** 진단 결과(JSON의 ranked.top)에서 과제 초안을 만든다. 같은 원인·같은 조치는 다시 만들지 않는다. */
function tasksFromCauses(p, diag, { top = 5, source = '' } = {}) {
  const list = (diag && diag.ranked && diag.ranked.top) || diag.top;
  if (!Array.isArray(list) || !list.length) throw new Error('진단 결과에서 원인 후보(ranked.top)를 찾지 못했습니다.');
  const added = [];
  for (const c of list.slice(0, top)) {
    if (!p.causes.some((x) => x.causeId === c.causeId && x.target === (c.target ?? null))) p.causes.push({ causeId: c.causeId, name: c.name, strength: c.strength, target: c.target ?? null, source, date: today() });
    for (const d of c.directions || []) {
      if (p.tasks.some((t) => t.causeId === c.causeId && t.title === d.action && (t.target ?? null) === (c.target ?? null))) continue;
      const t = { id: nextId(p.tasks, 'T'), title: d.action, causeId: c.causeId, causeName: c.name, causeStrength: c.strength, target: c.target ?? null, horizon: d.horizon, metric: d.metric || '', owner: null, due: null, status: '초안', created: today(), log: [] };
      p.tasks.push(t); added.push(t);
    }
  }
  return added;
}
const findTask = (p, id) => { const t = p.tasks.find((x) => x.id === id); if (!t) throw new Error(`과제 ${id}이(가) 없습니다.`); return t; };

function setTask(p, id, { owner, due, title } = {}) {
  const t = findTask(p, id);
  if (owner !== undefined) { if (!String(owner).trim()) throw new Error('담당자가 비어 있습니다.'); t.owner = String(owner).trim(); }
  if (due !== undefined) { if (!isDate(due)) throw new Error(`기한은 YYYY-MM-DD 형식의 실제 날짜여야 합니다 ("${due}").`); if (due < today()) throw new Error(`기한(${due})이 오늘(${today()})보다 과거입니다.`); t.due = due; }
  if (title !== undefined && String(title).trim()) t.title = String(title).trim();
  return t;
}
function setStatus(p, id, status) {
  const t = findTask(p, id);
  if (!TASK_STATUS.includes(status)) throw new Error(`상태는 ${TASK_STATUS.join('/')} 중 하나여야 합니다.`);
  if (['계획', '진행', '완료'].includes(status) && (!t.owner || !t.due)) throw new Error(`${id}: 담당자와 기한이 있어야 "${status}"로 바꿀 수 있습니다(초안은 승인이 아닙니다).`);
  if (status === '완료' && !p.progress.some((x) => x.task === id && x.evidence)) throw new Error(`${id}: 근거 자료가 있는 진행 기록이 1건 이상 있어야 "완료"로 바꿀 수 있습니다. (완료는 효과를 뜻하지 않습니다.)`);
  if (t.status === status) return t;
  t.log.push({ date: today(), from: t.status, to: status });
  t.status = status;
  return t;
}
function addProgress(p, task, { did, result = '', evidence = '', by = '' }) {
  const t = findTask(p, task);
  if (!String(did || '').trim()) throw new Error('한 일(--did)이 필요합니다.');
  if (t.status === '초안') throw new Error(`${task}은(는) 아직 초안입니다. 담당자·기한을 정하고 "계획" 이상으로 바꾼 뒤 기록하세요.`);
  const rec = { id: nextId(p.progress, 'P'), task, date: today(), did: String(did).trim(), result: String(result).trim(), evidence: String(evidence).trim(), by };
  p.progress.push(rec);
  if (t.status === '계획') { t.log.push({ date: today(), from: '계획', to: '진행' }); t.status = '진행'; }
  return rec;
}

/**
 * 성과 기록. kind='outcome'(결과 지표: 불량률·납기 준수율 등)만 개선으로 센다.
 * kind='activity'(활동 지표: 작업 완료 건수·회의 횟수 등)은 성과가 아니며 별도로 표시한다.
 */
function addResult(p, r) {
  const kind = r.kind || 'outcome';
  if (!['outcome', 'activity'].includes(kind)) throw new Error('kind는 outcome(결과 지표) 또는 activity(활동 지표)입니다.');
  if (!String(r.metric || '').trim()) throw new Error('지표 이름(--metric)이 필요합니다.');
  if (r.task) findTask(p, r.task);
  const rec = { id: nextId(p.results, 'R'), date: today(), task: r.task || null, metric: String(r.metric).trim(), kind, unit: r.unit || '', periodBase: r.periodBase || '', periodActual: r.periodActual || '', source: String(r.source || '').trim(), note: r.note || '' };
  rec.baseline = num(r.baseline, '기준값(--baseline)');
  rec.target = num(r.target, '목표값(--target)');
  if (kind === 'outcome') {
    if (!['lower', 'higher'].includes(r.better)) throw new Error('결과 지표에는 좋은 방향(--better lower|higher)이 필요합니다(낮을수록 좋은지 높을수록 좋은지).');
    rec.better = r.better;
    if (r.better === 'lower' ? !(rec.target < rec.baseline) : !(rec.target > rec.baseline)) throw new Error(`목표(${rec.target})가 기준(${rec.baseline})보다 좋은 방향이 아닙니다(${r.better === 'lower' ? '낮을수록' : '높을수록'} 좋음).`);
  }
  if (r.actual !== undefined && r.actual !== '') {
    rec.actual = num(r.actual, '실측값(--actual)');
    if (!rec.source) throw new Error('실측값에는 출처(--source: 측정 자료·기록 이름)가 필요합니다. 출처 없이는 입력만으로 성과를 확정하지 않습니다.');
  } else rec.actual = null;
  p.results.push(rec);
  return rec;
}
function evalResult(r) {
  if (r.kind === 'activity') return { verdict: '활동 지표(성과 아님)', improved: null };
  if (r.actual === null) return { verdict: '실측 없음', improved: null };
  const gain = r.better === 'lower' ? r.baseline - r.actual : r.actual - r.baseline;
  const need = r.better === 'lower' ? r.baseline - r.target : r.target - r.baseline;
  const attainment = Math.round((gain / need) * 1000) / 10;
  const verdict = gain < 0 ? '악화' : gain === 0 ? '변화 없음' : gain >= need ? '목표 달성' : '개선(목표 미달)';
  return { verdict, attainment, improved: gain > 0 };
}
function warningsOf(r) {
  const w = [];
  if (r.kind === 'outcome' && r.actual !== null) {
    w.push('측정 1회 값이라 변동 범위를 알 수 없어 개선 여부는 잠정입니다.');
    if (!r.periodBase || !r.periodActual) w.push('기준과 실측의 집계 기간이 기재되지 않았습니다. 기간·단위가 같은지 확인하세요.');
    if (!r.unit) w.push('단위가 기재되지 않았습니다.');
    if (!r.task) w.push('연결된 과제가 없어 어떤 조치의 결과인지 알 수 없습니다.');
  }
  return w;
}
function summarize(p) {
  const by = (s) => p.tasks.filter((t) => t.status === s).length;
  const outcomes = p.results.filter((r) => r.kind === 'outcome').map((r) => ({ r, ...evalResult(r) }));
  const overdue = p.tasks.filter((t) => t.due && t.due < today() && !['완료', '보류'].includes(t.status));
  return { tasks: Object.fromEntries(TASK_STATUS.map((s) => [s, by(s)])), total: p.tasks.length, overdue: overdue.map((t) => t.id),
    noProgress: p.tasks.filter((t) => ['계획', '진행'].includes(t.status) && !p.progress.some((x) => x.task === t.id)).map((t) => t.id),
    doneWithoutResult: p.tasks.filter((t) => t.status === '완료' && !p.results.some((r) => r.task === t.id && r.kind === 'outcome' && r.actual !== null)).map((t) => t.id),
    outcomes: { measured: outcomes.filter((o) => o.improved !== null).length, improved: outcomes.filter((o) => o.improved === true).length, achieved: outcomes.filter((o) => o.verdict === '목표 달성').length, worse: outcomes.filter((o) => o.verdict === '악화').length, unmeasured: outcomes.filter((o) => o.verdict === '실측 없음').length },
    activity: p.results.filter((r) => r.kind === 'activity').length };
}
module.exports = { init, load, save, addIntake, tasksFromCauses, setTask, setStatus, addProgress, addResult, evalResult, warningsOf, summarize, TASK_STATUS, isDate, today };
