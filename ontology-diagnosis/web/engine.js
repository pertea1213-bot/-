/* 자동 생성 파일 — 직접 고치지 마세요. node web/build-engine.js 로 src/에서 다시 만듭니다. */
(function (global) {
'use strict';
const defs = {};
const cache = {};
defs["onto/evidence"] = function (module, exports, require) {
'use strict';
/* 증거상태: FDE v6 증거상태 분류표의 7종을 채택. 상태는 "이 사실을 판단에 어떻게 쓸 수 있는가"를 정한다.
   강도 상한(chainCap)은 제가 정한 초안 규칙이며, 실사례로 조정해야 합니다. */
const STATUS = {
  OBSERVED: { ko: '관측', use: '근거 위치·확인자·확인일이 있으면 판단 입력' },
  PLANNED: { ko: '계획', use: '완료 실적으로 사용 금지' },
  ASSUMED: { ko: '가정', use: '시나리오·민감도 비교에만 사용, 가정이 바뀌면 재계산' },
  SIMULATED: { ko: '가상시험', use: '현장 실적·효과 증거로 사용 금지' },
  UNVERIFIED: { ko: '미확인', use: '확대 적용과 확정 판단 보류' },
  APPROVED: { ko: '승인', use: '승인 범위·유효기간 밖으로 확대 금지' },
  SUPERSEDED: { ko: '대체됨', use: '이력 보존만, 현행 판단에 직접 사용 금지' },
};
const CODES = Object.keys(STATUS);
const isStatus = (s) => CODES.includes(s);

/** 사실 1건이 판단의 "근거"로 쓰일 수 있는가. class: fact(확정 판단 입력) / scenario(가정 비교용) / blocked(쓸 수 없음) */
function basisClass(f) {
  const s = f.status;
  if (!isStatus(s)) return { class: 'blocked', reason: `알 수 없는 증거상태 "${s}"` };
  if (s === 'OBSERVED') {
    const miss = ['source', 'confirmedBy', 'confirmedAt'].filter((k) => !f[k]);
    return miss.length ? { class: 'blocked', reason: `관측에는 근거 위치·확인자·확인일이 필요합니다(없음: ${miss.join(', ')}). 확인 전에는 미확인으로 다루세요.` } : { class: 'fact', reason: '' };
  }
  if (s === 'APPROVED') {
    const miss = ['approver', 'scope'].filter((k) => !f[k]);
    return miss.length ? { class: 'blocked', reason: `승인에는 승인자와 범위가 필요합니다(없음: ${miss.join(', ')}).` } : { class: 'fact', reason: '' };
  }
  if (s === 'ASSUMED') return { class: 'scenario', reason: '가정은 확정 근거가 아닙니다' };
  return { class: 'blocked', reason: `${STATUS[s].ko}: ${STATUS[s].use}` };
}

/** 근거 사슬의 증거상태 목록 → 가설 강도 상한. 가장 약한 고리가 상한을 정한다. */
function chainCap(facts) {
  if (!facts.length) return { cap: '약', confirmed: false, reasons: ['근거가 없습니다'] };
  const reasons = [];
  let cap = '강';
  const lower = (to) => { const o = { 강: 3, 중: 2, 약: 1 }; if (o[to] < o[cap]) cap = to; };
  let confirmed = true;
  for (const f of facts) {
    const b = basisClass(f);
    if (b.class === 'fact') continue;
    confirmed = false;
    if (f.status === 'ASSUMED' || f.status === 'UNVERIFIED') { lower('중'); reasons.push(`${f.label || f.id}: ${STATUS[f.status]?.ko || f.status}`); }
    else { lower('약'); reasons.push(`${f.label || f.id}: ${b.reason}`); }
  }
  return { cap, confirmed, reasons };
}
module.exports = { STATUS, CODES, isStatus, basisClass, chainCap };

};
defs["onto/model"] = function (module, exports, require) {
'use strict';
/* 상위 모델 적재와 자체 점검 */
const fs = require('fs');
const path = require('path');
const defaultFile = () => path.join(__dirname, '..', '..', 'knowledge', 'onto', 'upper-model.v0.json');

function load(file = defaultFile()) { return check(JSON.parse(fs.readFileSync(file, 'utf8'))); }

/** 모델 자체가 일관적인지: id 유일, 관계의 domain·range와 제약이 실제 유형을 가리키는가 */
function check(m) {
  const errs = [];
  const types = new Map(), rels = new Map();
  for (const t of m.types || []) { if (types.has(t.id)) errs.push(`유형 id 중복: ${t.id}`); types.set(t.id, t); }
  for (const r of m.relations || []) {
    if (rels.has(r.id)) errs.push(`관계 id 중복: ${r.id}`); rels.set(r.id, r);
    for (const side of ['domain', 'range']) {
      if (!Array.isArray(r[side]) || !r[side].length) errs.push(`관계 ${r.id}: ${side}가 비어 있습니다`);
      for (const t of r[side] || []) if (!types.has(t)) errs.push(`관계 ${r.id}: ${side}의 유형 "${t}"이(가) 정의되지 않았습니다`);
    }
  }
  for (const c of m.constraints || []) {
    if (!types.has(c.type)) errs.push(`제약 ${c.id}: 유형 "${c.type}" 미정의`);
    for (const r of [].concat(c.require?.rel || [])) if (!rels.has(r)) errs.push(`제약 ${c.id}: 관계 "${r}" 미정의`);
    if (!['out', 'in'].includes(c.require?.dir)) errs.push(`제약 ${c.id}: dir은 out 또는 in`);
  }
  if (errs.length) throw new Error('상위 모델 오류:\n- ' + errs.join('\n- '));
  return { ...m, typeById: types, relById: rels };
}
module.exports = { load, check, defaultFile };

};
defs["onto/validate"] = function (module, exports, require) {
'use strict';
/* 사례 그래프 검증: 정합성 위반을 찾는다. 심각도 error는 그래프를 판단에 쓸 수 없다는 뜻, warning은 확인 필요. */
const { isStatus, basisClass, STATUS } = require('./evidence');

function validate(g, M) {
  const V = [];
  const add = (code, severity, id, message) => V.push({ code, severity, id, message });
  const nodes = new Map();
  for (const n of g.nodes || []) {
    if (nodes.has(n.id)) add('E001', 'error', n.id, `노드 id가 중복됩니다: ${n.id}`);
    nodes.set(n.id, n);
    if (!M.typeById.has(n.type)) add('E002', 'error', n.id, `알 수 없는 노드 유형 "${n.type}"`);
    if (!isStatus(n.status)) add('E008', 'error', n.id, `증거상태가 올바르지 않습니다: "${n.status}"`);
    else {
      const b = basisClass(n);
      if (n.status === 'OBSERVED' && b.class === 'blocked') add('E010', 'error', n.id, `${n.id}: ${b.reason}`);
      if (n.status === 'APPROVED' && b.class === 'blocked') add('E009', 'error', n.id, `${n.id}: ${b.reason}`);
    }
    if (n.supersededBy) {
      const t = (g.nodes || []).find((x) => x.id === n.supersededBy);
      if (!t) add('E012', 'error', n.id, `${n.id}: supersededBy "${n.supersededBy}"가 존재하지 않습니다`);
      else if (t.type !== n.type) add('E012', 'error', n.id, `${n.id}: 대체 대상 유형이 다릅니다(${n.type} → ${t.type})`);
      if (n.status !== 'SUPERSEDED') add('E013', 'error', n.id, `${n.id}: supersededBy가 있으면 상태는 SUPERSEDED여야 합니다`);
    } else if (n.status === 'SUPERSEDED') add('E013', 'error', n.id, `${n.id}: SUPERSEDED인데 무엇이 대체했는지(supersededBy)가 없습니다`);
  }
  const edgeIds = new Set();
  for (const e of g.edges || []) {
    if (edgeIds.has(e.id)) add('E001', 'error', e.id, `간선 id가 중복됩니다: ${e.id}`);
    edgeIds.add(e.id);
    const rel = M.relById.get(e.rel);
    if (!rel) { add('E004', 'error', e.id, `알 수 없는 관계 "${e.rel}"`); continue; }
    const a = nodes.get(e.from), b = nodes.get(e.to);
    if (!a) add('E003', 'error', e.id, `${e.id}: 시작 노드 "${e.from}"가 없습니다`);
    if (!b) add('E003', 'error', e.id, `${e.id}: 끝 노드 "${e.to}"가 없습니다`);
    if (a && !rel.domain.includes(a.type)) add('E005', 'error', e.id, `${e.id}: "${rel.name}"의 시작은 ${rel.domain.map((t) => M.typeById.get(t).name).join('/')}여야 하는데 ${M.typeById.get(a.type)?.name || a.type}입니다`);
    if (b && !rel.range.includes(b.type)) add('E005', 'error', e.id, `${e.id}: "${rel.name}"의 끝은 ${rel.range.map((t) => M.typeById.get(t).name).join('/')}여야 하는데 ${M.typeById.get(b.type)?.name || b.type}입니다`);
    if (!String(e.scope || '').trim()) add('E006', 'error', e.id, `${e.id}: 관계에는 범위(어디까지 유효한가)가 필요합니다`);
    if (rel.label_required && !String(e.label || '').trim()) add('E014', 'error', e.id, `${e.id}: "${rel.name}"에는 원표기 관계명(label)이 필요합니다`);
    if (!isStatus(e.status)) add('E008', 'error', e.id, `증거상태가 올바르지 않습니다: "${e.status}"`);
    else if (!(e.evidence || []).length && !['UNVERIFIED', 'ASSUMED', 'PLANNED', 'SIMULATED'].includes(e.status)) add('E007', 'error', e.id, `${e.id}: ${STATUS[e.status].ko} 관계에는 근거 위치가 있어야 합니다`);
    // 현행 판단에 대체된 노드를 쓰는가
    for (const end of [a, b]) if (end && end.status === 'SUPERSEDED' && e.status !== 'SUPERSEDED') add('E011', 'error', e.id, `${e.id}: 대체된 노드 ${end.id}를 현행 관계가 가리킵니다(이력이 아니면 ${end.supersededBy || '새 노드'}로 옮기세요)`);
  }
  // 필수 관계 제약
  const out = new Map(), inn = new Map();
  for (const e of g.edges || []) { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); (inn.get(e.to) || inn.set(e.to, []).get(e.to)).push(e); }
  for (const c of M.constraints || []) {
    for (const n of g.nodes || []) {
      if (n.type !== c.type || n.status === 'SUPERSEDED') continue;
      if (c.unless && (c.unless.in || []).includes((n.attrs || {})[c.unless.attr])) continue;
      if (c.when && !(c.when.in || []).includes((n.attrs || {})[c.when.attr])) continue;
      const list = (c.require.dir === 'out' ? out : inn).get(n.id) || [];
      const k = list.filter((e) => [].concat(c.require.rel).includes(e.rel) && e.status !== 'SUPERSEDED').length;
      if (k < (c.require.min || 1)) add(c.id, c.severity, n.id, `${n.id}(${n.name || n.type}): ${c.message}`);
    }
  }
  return { ok: !V.some((v) => v.severity === 'error'), errors: V.filter((v) => v.severity === 'error'), warnings: V.filter((v) => v.severity !== 'error'), all: V };
}
module.exports = { validate };

};
defs["onto/ingest"] = function (module, exports, require) {
'use strict';
/* P2 수집·정규화: 자료를 "후보" 대상·관계로 바꾼다. 후보는 전부 미확인이며, 사람이 확정하기 전에는 판단 입력이 되지 않는다.
   원자료 한 줄이 어느 노드에서 왔는지 origin으로 역추적할 수 있어야 한다(기획안 P2 종료 기준). */
const { basisClass } = require('./evidence');

/** statements.js가 lines.label에 쓰는 정규화와 같아야 한다(한글 사이 공백 제거). values.label은 원문이라 그대로 비교하면 실제 서식에서 어긋난다. */
const tidy = (l) => String(l).replace(/(?<=[가-힣])\s+(?=[가-힣])/g, '').replace(/\s+/g, ' ').trim();
const slug = (s) => String(s).replace(/[^0-9A-Za-z가-힣]+/g, '_').replace(/^_|_$/g, '');

/** 재무제표 읽기 결과(readStatements) → 후보 그래프.
 *  회사 1개(행위자), 표준 계정마다 지표 1개, 원자료 행의 당기·전기 값마다 기록 1개. */
function fromStatements(st, { company = '대상 기업', file = '재무제표' } = {}) {
  const nodes = [], edges = [];
  const origin = {};
  const cid = 'ACT-company';
  nodes.push({ id: cid, type: 'actor', name: company, status: 'UNVERIFIED', attrs: { role: '평가 대상 기업' }, origin: { file } });
  const stdBy = new Map(); // sheet|label → std
  for (const v of Object.values(st.values || {})) stdBy.set(`${v.sheet}|${tidy(v.label)}`, v.std);
  const metricIds = new Map();
  const ensureMetric = (std) => {
    if (metricIds.has(std)) return metricIds.get(std);
    const id = `MET-${slug(std)}`;
    metricIds.set(std, id);
    nodes.push({ id, type: 'metric', name: std, status: 'UNVERIFIED', attrs: { unit: st.units || '' }, origin: { file, std: true } });
    return id;
  };
  let n = 0;
  for (const ln of st.lines || []) {
    for (const [period, val] of [['당기', ln.cur], ['전기', ln.prior]]) {
      if (val === null || val === undefined || !Number.isFinite(val)) continue;
      n += 1;
      const id = `REC-${String(n).padStart(4, '0')}`;
      const loc = `${file} / ${ln.sheet} / ${ln.order + 1}번째 계정행`;
      nodes.push({ id, type: 'record', name: `${ln.label} ${period}`, status: 'UNVERIFIED', attrs: { label: ln.label, period, value: val, unit: st.units || '' }, origin: { file, sheet: ln.sheet, order: ln.order, period } });
      origin[id] = loc;
      edges.push({ id: `E-${id}-co`, rel: 'attributed_to', from: id, to: cid, scope: `${period} 결산`, status: 'UNVERIFIED', evidence: [loc] });
      const std = stdBy.get(`${ln.sheet}|${ln.label}`);
      if (std) edges.push({ id: `E-${id}-met`, rel: 'refers_to', from: id, to: ensureMetric(std), scope: `${period} 결산`, status: 'UNVERIFIED', evidence: [loc], note: '계정 이름으로 찾은 표준 계정 대응(사람이 확인 필요)' });
    }
  }
  return { version: 1, kind: 'candidate-graph', source: { file }, nodes, edges, origin };
}

/** 후보를 사람이 확정한다. 노드는 관측(근거 위치·확인자·확인일 필수)으로, 관계는 관측으로 바꾼다. 확정 기록은 덮어쓰지 않고 confirmation에 남는다. */
function confirm(g, ids, { by, at, source } = {}) {
  if (!by || !at) throw new Error('확정하려면 확인자와 확인일이 필요합니다');
  const set = new Set(ids);
  const done = [];
  const nodes = g.nodes.map((n) => {
    if (!set.has(n.id) || n.status !== 'UNVERIFIED') return n;
    const loc = source || g.origin?.[n.id];
    if (!loc) throw new Error(`${n.id}: 근거 위치(source)가 없어 확정할 수 없습니다`);
    done.push(n.id);
    return { ...n, status: 'OBSERVED', source: loc, confirmedBy: by, confirmedAt: at };
  });
  const edges = g.edges.map((e) => {
    if (!set.has(e.id) || e.status !== 'UNVERIFIED') return e;
    if (!(e.evidence || []).length && !source) throw new Error(`${e.id}: 근거 위치가 없어 확정할 수 없습니다`);
    done.push(e.id);
    return { ...e, status: 'OBSERVED', evidence: e.evidence?.length ? e.evidence : [source], confirmedBy: by, confirmedAt: at };
  });
  const missing = ids.filter((i) => !done.includes(i) && ![...g.nodes, ...g.edges].some((x) => x.id === i));
  if (missing.length) throw new Error(`없는 항목: ${missing.join(', ')}`);
  return { ...g, nodes, edges, confirmations: [...(g.confirmations || []), { ids: done, by, at }] };
}

/** 기각: 후보를 판단에서 영구히 뺀다(삭제하지 않고 상태로 남겨 이력 유지). */
function reject(g, ids, { by, at, reason } = {}) {
  if (!by || !at || !reason) throw new Error('기각하려면 확인자·확인일·사유가 필요합니다');
  const set = new Set(ids);
  return { ...g, rejected: [...(g.rejected || []), ...ids.filter((i) => [...g.nodes, ...g.edges].some((x) => x.id === i)).map((id) => ({ id, by, at, reason }))] , nodes: g.nodes.filter((n) => !set.has(n.id)), edges: g.edges.filter((e) => !set.has(e.id) && !set.has(e.from) && !set.has(e.to)) };
}

/** 판단 입력: 확정(관측·승인 중 근거 요건을 갖춘) 노드와, 양 끝이 모두 확정된 관계만. 나머지는 제외하고 사유를 돌려준다. */
function judgementInput(g) {
  const okNode = new Map();
  const excluded = [];
  for (const n of g.nodes) {
    const b = basisClass(n);
    if (b.class === 'fact') okNode.set(n.id, n);
    else excluded.push({ id: n.id, status: n.status, reason: b.reason || '확정 전' });
  }
  const edges = [];
  for (const e of g.edges) {
    const b = basisClass({ ...e, source: (e.evidence || [])[0], approver: e.approver, scope: e.scope });
    if (b.class === 'fact' && okNode.has(e.from) && okNode.has(e.to)) edges.push(e);
    else excluded.push({ id: e.id, status: e.status, reason: b.class !== 'fact' ? (b.reason || '확정 전') : '끝점 중 확정되지 않은 노드가 있음' });
  }
  return { nodes: [...okNode.values()], edges, excluded };
}

/** 역추적: 노드 id → 원자료 위치. 모든 후보 기록 노드는 위치를 가져야 한다. */
function traceAll(g) {
  const recs = g.nodes.filter((n) => n.type === 'record');
  const missing = recs.filter((n) => !g.origin?.[n.id]);
  return { total: recs.length, traced: recs.length - missing.length, missing: missing.map((n) => n.id) };
}
module.exports = { fromStatements, confirm, reject, judgementInput, traceAll };

};
defs["onto/finance"] = function (module, exports, require) {
'use strict';
/* 재무 슬라이스: 기존 재무 계산(비율·기준표 비교·증감 분해)을 "판정·산출" 노드로 그래프에 붙인다.
   산출 노드는 기준표(규칙 노드)를 적용받고, 계산에 쓰인 원자료 기록을 입력으로 가진다. 전부 미확인으로 시작한다(계산 결과는 사람이 확인하기 전까지 확정이 아님). */
const { DEFS } = require('../finance/ratios');
const { normLabel } = require('../finance/statements');
const { CASH, SGA } = require('../finance/decompose');

const num = (x) => (Number.isFinite(x) ? x : null);

function attachFinance(g, rep) {
  const nodes = [...g.nodes], edges = [...g.edges];
  const recBy = new Map(); // std → {cur:[ids], prior:[ids]}
  const stdOf = new Map(g.edges.filter((e) => e.rel === 'refers_to' && e.to.startsWith('MET-')).map((e) => [e.from, e.to.slice(4)]));
  for (const n of g.nodes.filter((x) => x.type === 'record')) {
    const std = stdOf.get(n.id); if (!std) continue;
    const slot = recBy.get(std) || recBy.set(std, { 당기: [], 전기: [] }).get(std);
    slot[n.attrs.period]?.push(n.id);
  }
  const inputs = (stds, withPrior) => [...new Set(stds.flatMap((s) => { const r = recBy.get(s.replace(/\s/g, '')) || recBy.get(s); return r ? [...r.당기, ...(withPrior ? r.전기 : [])] : []; }))];
  const rule = { id: 'RULE-benchmark', type: 'rule', name: `기준표 ${rep.benchmark.industry} / ${rep.benchmark.size} / ${rep.benchmark.stat === 'median' ? '중앙값' : '평균'}`, status: 'UNVERIFIED', attrs: { years: (rep.benchmark.years || []).join(','), sources: (rep.benchmark.sources || []).join('; ') } };
  nodes.push(rule);
  let formulaRule = null; // 기준표가 없는 비율용(산식만 적용)
  const add = (j, ins, noBench) => {
    nodes.push(j);
    if (noBench && !formulaRule) { formulaRule = { id: 'RULE-formula', type: 'rule', name: '교재 비율 산식(기준표 비교 없음)', status: 'UNVERIFIED', attrs: { sources: '기업진단 교재 재무비율분석의 산식. 한국은행 기준값을 아직 넣지 못해 판정하지 않음' } }; nodes.push(formulaRule); }
    const rl = noBench ? formulaRule : rule;
    edges.push({ id: `E-${j.id}-rule`, rel: 'governed_by', from: j.id, to: rl.id, scope: '비교 기준', status: 'UNVERIFIED', evidence: [rl.attrs.sources || '기준표'] });
    for (const r of ins) edges.push({ id: `E-${j.id}-in-${r}`, rel: 'uses_input', from: j.id, to: r, scope: '산출 입력', status: 'UNVERIFIED', evidence: [`${j.name} 계산 입력`] });
  };
  /** 표준 계정 목록에 없는 행(현금성 자산, 판관비)은 분해 계산과 같은 이름 규칙으로 기록을 찾는다. */
  const byLabel = (res) => g.nodes.filter((n) => n.type === 'record' && res.some((r) => r.test(normLabel(n.attrs.label || '')))).map((n) => n.id);
  const defBy = new Map(DEFS.map((d) => [d.name, d]));
  let k = 0;
  for (const r of rep.ratios) {
    if (r.value === null || r.value === undefined) continue;
    const d = defBy.get(r.name);
    const noBench = !r.benchmark; // 기준표에 없는 비율(교재 비율)은 기준표 규칙을 적용받지 않고 산식 규칙을 적용받는다
    add({ id: `JDG-${String(++k).padStart(2, '0')}`, type: 'judgement', name: r.name, status: 'UNVERIFIED', attrs: { name: r.name, category: d && d.category, value: r.value, unit: r.unit, status: r.status, relPct: num(r.rel), benchmark: r.benchmark ? num(r.benchmark.value) : null, formula: r.formula } },
      inputs(d ? d.need : [], !!(d && (d.avg || d.growth))), noBench);
  }
  const dc = rep.decomposition;
  if (dc && dc.available && dc.operating) {
    const mismatch = (dc.warnings || []).some((w) => /분해 합계/.test(w));
    const b = Object.fromEntries(dc.operating.bridge.map((x) => [x.name.slice(0, 2), x.shareOfChangePct]));
    const op = { id: 'JDG-op-bridge', type: 'judgement', name: '영업이익 증감 분해', status: 'UNVERIFIED', attrs: { name: '영업이익 증감 분해', opDelta: dc.operating.delta, volumeSharePct: b['매출'] ?? null, marginSharePct: b['매출'] === undefined ? null : dc.operating.bridge.find((x) => /마진/.test(x.name)).shareOfChangePct, sgaSharePct: dc.operating.bridge.find((x) => /판관비/.test(x.name)).shareOfChangePct, bridgeMismatch: mismatch } };
    if (!mismatch) add(op, inputs(['매출액', '영업이익'], true).concat(byLabel(SGA)));
  }
  const bal = dc && dc.balance;
  if (bal && bal.cash) add({ id: 'JDG-cash', type: 'judgement', name: '현금성 자산 변동', status: 'UNVERIFIED', attrs: { name: '현금성 자산 변동', cashChangePct: bal.cash.changePct, cashOfCurLiabPct: bal.cash.ofCurrentLiabilitiesPct } }, inputs(['유동부채'], true).concat(byLabel(CASH)));
  return { ...g, nodes, edges };
}
module.exports = { attachFinance };

};
defs["onto/action"] = function (module, exports, require) {
'use strict';
/* P4 실행·성과 루프: 조치를 그래프 노드로 다루고, 승인 범위 밖 실행을 규칙으로 막는다.
   계획은 실적이 아니고(증거상태 계획), 완료는 근거와 확인자가 있어야 관측이 되며, 활동 지표는 성과로 세지 않는다. 모든 함수는 새 그래프를 돌려준다. */
const KO = { by: '확인자(승인자)', at: '일자', evidence: '완료 근거', source: '근거 위치', reason: '사유', id: 'id', name: '이름', kind: '종류', period: '기간' };
const need = (o, keys, what) => { const m = keys.filter((k) => !o || !String(o[k] ?? '').trim()); if (m.length) throw new Error(`${what}: ${m.map((k) => KO[k] || k).join(', ')}이(가) 필요합니다`); };
const find = (g, id, type) => { const n = g.nodes.find((x) => x.id === id); if (!n) throw new Error(`없는 항목: ${id}`); if (type && n.type !== type) throw new Error(`${id}은(는) ${type}이(가) 아닙니다`); return n; };
const put = (g, node) => ({ ...g, nodes: g.nodes.map((n) => (n.id === node.id ? node : n)) });
const log = (g, ev) => ({ ...g, history: [...(g.history || []), ev] });

/** 과제 초안 등록: 상태 계획, 증거상태 PLANNED. 대상은 기존 노드여야 한다. */
function addAction(g, { id, name, targets = [], owner, due }) {
  need({ id, name }, ['id', 'name'], '조치 등록');
  if (g.nodes.some((n) => n.id === id)) throw new Error(`이미 있는 id: ${id}`);
  const edges = targets.map((t) => { find(g, t); return { id: `E-${id}-tgt-${t}`, rel: 'targets', from: id, to: t, scope: '조치 대상', status: 'PLANNED', evidence: [] }; });
  const node = { id, type: 'action', name, status: 'PLANNED', attrs: { state: '계획', owner: owner || '', due: due || '' } };
  return log({ ...g, nodes: [...g.nodes, node], edges: [...g.edges, ...edges] }, { at: due || '', what: `조치 ${id} 계획 등록` });
}

/** 승인: 승인자·일자·범위(대상 목록)·유효기간이 있어야 한다. 범위는 다른 조치로 복사되지 않는다(조치 1건에만 연결). */
function approve(g, actionId, { by, at, scopeIds, validUntil, source }) {
  const a = find(g, actionId, 'action');
  need({ by, at, source }, ['by', 'at', 'source'], '승인');
  if (!Array.isArray(scopeIds) || !scopeIds.length) throw new Error('승인: 범위(scopeIds 목록)이 필요합니다');
  for (const s of scopeIds) find(g, s);
  const id = `DEC-${actionId}-${(g.nodes.filter((n) => n.type === 'decision' && n.id.startsWith(`DEC-${actionId}-`)).length + 1)}`;
  const dec = { id, type: 'decision', name: `${a.name} 승인`, status: 'APPROVED', approver: by, scope: scopeIds.join(','), scopeIds, source, confirmedBy: by, confirmedAt: at, attrs: { outcome: '승인', validUntil: validUntil || '', revoked: false } };
  const edge = { id: `E-${id}`, rel: 'permits_within_scope', from: id, to: actionId, scope: scopeIds.join(','), status: 'APPROVED', approver: by, evidence: [source], confirmedBy: by, confirmedAt: at };
  return log({ ...g, nodes: [...g.nodes, dec], edges: [...g.edges, edge] }, { at, what: `${by}이(가) ${actionId} 승인(범위 ${scopeIds.join(',')})` });
}

function revoke(g, decisionId, { by, at, reason }) {
  const d = find(g, decisionId, 'decision'); need({ by, at, reason }, ['by', 'at', 'reason'], '철회');
  return log(put(g, { ...d, attrs: { ...d.attrs, revoked: true, revokedAt: at, revokedReason: reason } }), { at, what: `${by}이(가) ${decisionId} 철회: ${reason}` });
}

/** 유효한 승인이 조치의 모든 대상을 덮는지 검사. 막히면 사유를 돌려준다. */
function guard(g, actionId, at) {
  const a = find(g, actionId, 'action');
  const targets = g.edges.filter((e) => e.rel === 'targets' && e.from === actionId).map((e) => e.to);
  if (!targets.length) return { ok: false, reason: '조치 대상이 없습니다' };
  const decs = g.edges.filter((e) => e.rel === 'permits_within_scope' && e.to === actionId).map((e) => g.nodes.find((n) => n.id === e.from)).filter(Boolean);
  const valid = decs.filter((d) => d.status === 'APPROVED' && !d.attrs?.revoked && (!d.attrs?.validUntil || !at || at <= d.attrs.validUntil));
  if (!valid.length) return { ok: false, reason: decs.length ? '승인이 철회되었거나 유효기간이 지났습니다' : '승인이 없습니다' };
  const covered = new Set(valid.flatMap((d) => d.scopeIds || []));
  const out = targets.filter((t) => !covered.has(t));
  if (out.length) return { ok: false, reason: `승인 범위 밖 대상: ${out.join(', ')}`, outside: out };
  return { ok: true, reason: '' };
}

function start(g, actionId, { at, owner }) {
  const a = find(g, actionId, 'action');
  need({ at }, ['at'], '착수');
  if (a.attrs.state !== '계획') throw new Error(`${actionId}: 상태가 "${a.attrs.state}"라 착수할 수 없습니다`);
  const own = owner || a.attrs.owner; if (!own) throw new Error('착수: 담당자가 필요합니다');
  const gd = guard(g, actionId, at);
  if (!gd.ok) throw new Error(`착수 차단 — ${gd.reason}`);
  return log(put(g, { ...a, attrs: { ...a.attrs, state: '진행', owner: own, startedAt: at } }), { at, what: `${actionId} 착수` });
}

/** 완료: 진행 중이어야 하고 완료 근거·확인자·일자가 있어야 한다. 그제야 조치가 관측이 된다. 완료는 효과가 아니다. */
function complete(g, actionId, { at, evidence, by }) {
  const a = find(g, actionId, 'action');
  need({ at, evidence, by }, ['at', 'evidence', 'by'], '완료');
  if (a.attrs.state !== '진행') throw new Error(`${actionId}: 진행 중이 아니라 완료할 수 없습니다(현재 ${a.attrs.state})`);
  return log(put(g, { ...a, status: 'OBSERVED', source: evidence, confirmedBy: by, confirmedAt: at, attrs: { ...a.attrs, state: '완료', completedAt: at } }), { at, what: `${actionId} 완료(효과 판정은 별도 실측 필요)` });
}

/** 측정 기록: kind는 결과(result)/활동(activity). 근거 위치·확인자·일자 필수. 대상 지표는 metric 노드여야 한다. */
function measure(g, { id, metricId, actionId, kind, value, period, source, by, at }) {
  need({ id, kind, period, source, by, at }, ['id', 'kind', 'period', 'source', 'by', 'at'], '측정 기록');
  if (!['result', 'activity'].includes(kind)) throw new Error('측정 기록: kind는 result 또는 activity');
  if (!Number.isFinite(value)) throw new Error('측정 기록: 값은 숫자여야 합니다');
  find(g, metricId, 'metric'); if (actionId) find(g, actionId, 'action');
  const rec = { id, type: 'record', name: `${metricId} ${period}`, status: 'OBSERVED', source, confirmedBy: by, confirmedAt: at, attrs: { kind, value, period, actionId: actionId || '' } };
  const e = { id: `E-${id}`, rel: 'refers_to', from: id, to: metricId, scope: period, status: 'OBSERVED', evidence: [source], confirmedBy: by, confirmedAt: at };
  return log({ ...g, nodes: [...g.nodes, rec], edges: [...g.edges, e] }, { at, what: `측정 ${id} (${kind})` });
}

/** 성과 판정: 결과 기록만 본다. 기준선과 목표는 지표 노드 attrs(baseline,target,direction 'down'|'up')에서 읽는다. */
function outcome(g, actionId) {
  const a = find(g, actionId, 'action');
  const recs = g.nodes.filter((n) => n.type === 'record' && n.attrs?.actionId === actionId && n.status === 'OBSERVED');
  const res = recs.filter((r) => r.attrs.kind === 'result');
  const act = recs.filter((r) => r.attrs.kind === 'activity');
  const out = { actionId, state: a.attrs.state, results: res.length, activities: act.length, verdicts: [], notes: [] };
  if (a.attrs.state !== '완료') out.notes.push('완료되지 않은 조치라 성과를 판정하지 않습니다');
  if (act.length && !res.length) out.notes.push('활동 지표만 있습니다(성과 아님)');
  const byMetric = new Map();
  for (const r of res) { const e = g.edges.find((x) => x.rel === 'refers_to' && x.from === r.id); if (e) (byMetric.get(e.to) || byMetric.set(e.to, []).get(e.to)).push(r); }
  for (const [mid, list] of byMetric) {
    const m = find(g, mid); const { baseline, target, direction } = m.attrs || {};
    list.sort((x, y) => String(x.attrs.period).localeCompare(String(y.attrs.period)));
    const last = list[list.length - 1].attrs.value;
    if (![baseline, target].every(Number.isFinite) || !['down', 'up'].includes(direction)) { out.verdicts.push({ metric: mid, verdict: '판정 불가', reason: '기준선·목표·방향이 지표에 없습니다' }); continue; }
    const better = direction === 'down' ? last < baseline : last > baseline;
    const worse = direction === 'down' ? last > baseline : last < baseline;
    const hit = direction === 'down' ? last <= target : last >= target;
    out.verdicts.push({ metric: mid, baseline, target, latest: last, verdict: hit ? '목표 달성' : better ? '개선(목표 미달)' : worse ? '악화' : '변화 없음', single: list.length === 1 });
    if (list.length === 1) out.notes.push(`${mid}: 실측이 1회뿐이라 일시적 변동과 구분할 수 없습니다`);
  }
  if (a.attrs.state === '완료' && !res.length) out.verdicts.push({ verdict: '실측 없음' });
  return out;
}
module.exports = { addAction, approve, revoke, guard, start, complete, measure, outcome };

};
defs["onto/diagnose"] = function (module, exports, require) {
'use strict';
/* P3 진단 엔진: 정합성 위반 · 표준 격차 · 패턴 일치 → 가설(위치·근거 사슬·반례·확인 질문·강도 상한).
   강도는 확률이 아니라 근거 사슬 중 가장 약한 증거상태가 정하는 "상한"이다. */
const fs = require('fs');
const path = require('path');
const { validate } = require('./validate');
const { chainCap, STATUS } = require('./evidence');
const loadJson = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'knowledge', 'onto', f), 'utf8'));
const loadPatterns = () => loadJson('patterns.draft.json').patterns;
const loadStandard = (f) => loadJson(f);

function index(g) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n]));
  const out = new Map(), inn = new Map();
  for (const e of g.edges) { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); (inn.get(e.to) || inn.set(e.to, []).get(e.to)).push(e); }
  return { nodes, out, inn };
}
const live = (n) => n && n.status !== 'SUPERSEDED';
const fact = (o, label) => ({ id: o.id, label: label || o.name || o.id, status: o.status, source: o.source || (o.evidence || [])[0], confirmedBy: o.confirmedBy, confirmedAt: o.confirmedAt, approver: o.approver, scope: o.scope });

function detectors(ix) {
  return {
    'action-outside-approval-scope'(g) {
      const res = [];
      for (const a of g.nodes.filter((n) => n.type === 'action' && live(n))) {
        const targets = (ix.out.get(a.id) || []).filter((e) => e.rel === 'targets');
        const apps = (ix.inn.get(a.id) || []).filter((e) => e.rel === 'permits_within_scope' && live(ix.nodes.get(e.from)));
        for (const ap of apps) {
          const dec = ix.nodes.get(ap.from);
          const allowed = ap.scopeIds || dec.scopeIds;
          if (!Array.isArray(allowed)) continue; // 범위가 대상 목록으로 표현되지 않으면 판단하지 않음(문장형 범위는 사람이 읽어야 함)
          for (const t of targets) if (!allowed.includes(t.to)) res.push({ at: a, targetEdge: t, chain: [fact(a), fact(t, `조치→대상 ${t.to}`), fact(ap, `승인 범위 ${allowed.join(',')}`), fact(dec)], location: `${a.id} →(대상) ${t.to}  |  승인 ${dec.id} 범위 밖` });
        }
      }
      return res;
    },
    'judgement-uses-superseded-rule'(g) {
      const res = [];
      for (const e of g.edges) {
        if (e.rel !== 'governed_by' || e.status === 'SUPERSEDED') continue;
        const j = ix.nodes.get(e.from), r = ix.nodes.get(e.to);
        if (j && r && r.status === 'SUPERSEDED' && j.type === 'judgement') res.push({ at: j, chain: [fact(j), fact(e, '적용 관계'), fact(r, `기준 ${r.id}(대체됨 → ${r.supersededBy || '?'})`)], location: `${j.id} →(적용) ${r.id}[대체됨]` });
      }
      return res;
    },
    'judgement-attrs'(g, p) {
      const js = g.nodes.filter((n) => n.type === 'judgement' && live(n));
      const ok = (c, n) => {
        if (c.anyOf) return c.anyOf.some((x) => ok(x, n));
        if (n.attrs?.name !== c.name) return false;
        if (c.status) return c.status.includes(n.attrs.status);
        const v = n.attrs[c.attr]; if (!Number.isFinite(v)) return false;
        return { '<': v < c.value, '<=': v <= c.value, '>': v > c.value, '>=': v >= c.value }[c.op];
      };
      const names = (c) => (c.anyOf ? c.anyOf.flatMap(names) : [c.name]);
      const hits = [];
      for (const c of p.when) {
        const m = js.filter((n) => ok(c, n));
        if (!m.length) return [];
        hits.push(...m);
      }
      const uniq = [...new Map(hits.map((n) => [n.id, n])).values()];
      const chain = [];
      for (const n of uniq) {
        chain.push(fact(n, `${n.name}${n.attrs.value !== undefined ? ' ' + n.attrs.value + (n.attrs.unit || '') : ''}${n.attrs.status ? ' [' + n.attrs.status + ']' : ''}`));
        for (const e of (ix.out.get(n.id) || []).filter((x) => x.rel === 'uses_input')) { const r = ix.nodes.get(e.to); if (r) chain.push(fact(r, `입력 ${r.name}`)); }
      }
      const seen = new Set();
      const dedup = chain.filter((c) => !seen.has(c.id) && seen.add(c.id));
      return [{ chain: dedup, location: uniq.map((n) => n.id).join(' + ') }];
    },
    'judgement-unconfirmed-input'(g) {
      const res = [];
      for (const e of g.edges) {
        if (e.rel !== 'uses_input' || e.status === 'SUPERSEDED') continue;
        const j = ix.nodes.get(e.from), i = ix.nodes.get(e.to);
        if (j && i && live(j) && j.status !== 'UNVERIFIED' && ['UNVERIFIED', 'ASSUMED', 'PLANNED', 'SIMULATED'].includes(i.status)) res.push({ at: j, chain: [fact(j), fact(e, '입력 관계'), fact(i, `입력 ${i.id}`)], location: `${j.id} ←(입력) ${i.id}[${STATUS[i.status].ko}]` });
      }
      return res;
    },
  };
}

const ABSENT = { id: 'absence', label: '관계·기록의 부재(실제로 없는지 확인 전)', status: 'UNVERIFIED' };
function hyp(base, extra) {
  const cap = chainCap(extra.chain);
  return { ...base, ...extra, strength: cap.cap, confirmed: cap.confirmed, capReasons: cap.reasons };
}

function diagnose(g, M, { standards = [], patterns } = {}) {
  patterns = patterns || loadPatterns();
  const ix = index(g);
  const v = validate(g, M);
  const findings = [];
  // ① 정합성 위반(제약 위반만 가설 대상, 형식 오류는 입력 오류로 분리)
  const constraintCodes = new Set((M.constraints || []).map((c) => c.id));
  const inputErrors = v.errors.filter((x) => !constraintCodes.has(x.code));
  for (const w of v.all.filter((x) => constraintCodes.has(x.code))) {
    const n = ix.nodes.get(w.id);
    findings.push(hyp({ kind: '정합성 위반', code: w.code, title: w.message.replace(/^[^:]+: /, ''), cause: '필요한 관계가 기록되지 않았습니다. 실제로 없는 것인지, 기록만 안 된 것인지는 현장 확인이 필요합니다.', counter: '관계는 존재하나 자료에 반영되지 않았을 수 있습니다(부재 자체가 미확인).', confirm: ['이 항목과 연결되어야 할 기록이 실제로 있는가?'], directions: ['누락된 관계를 기록하거나, 없다면 업무 절차에 추가'] },
      { location: `${w.id}`, chain: n ? [fact(n), ABSENT] : [ABSENT], rels: [].concat((M.constraints.find((c) => c.id === w.code) || { require: { rel: [] } }).require.rel) }));
  }
  // ② 표준 격차
  for (const std of standards) for (const r of std.requirements) {
    if (r.exists) {
      const all = g.nodes.filter((n) => n.type === r.exists && live(n));
      if (!all.length) findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: r.text, cause: r.cause, counter: r.counter, confirm: r.confirm, directions: r.directions, absent: '자료에 없음(기록이 없는지, 제출되지 않았는지 구분 필요)' }, { location: `${std.name} ${r.id}`, chain: [ABSENT] }));
      else if (all.every((n) => n.status === 'UNVERIFIED')) findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: r.text + ' — 있으나 전부 미확인', cause: '기록은 있으나 확인되지 않았습니다.', counter: r.counter, confirm: r.confirm, directions: r.directions }, { location: `${std.name} ${r.id}`, chain: all.map((n) => fact(n)) }));
      continue;
    }
    for (const n of g.nodes.filter((x) => x.type === r.each && live(x))) {
      if (r.when && !(r.when.in || []).includes((n.attrs || {})[r.when.attr])) continue;
      const list = ((r.dir === 'out' ? ix.out : ix.inn).get(n.id) || []).filter((e) => e.rel === r.rel && e.status !== 'SUPERSEDED');
      if (list.length) continue;
      findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: `${n.id} ${n.name}: ${r.text}`, cause: r.cause, counter: r.counter, confirm: r.confirm, directions: r.directions, absent: '관계 없음(기록 부재인지 확인 불가)' }, { location: `${n.id}`, chain: [fact(n), ABSENT], rels: [r.rel] }));
    }
  }
  // ③ 패턴 일치
  const D = detectors(ix);
  for (const p of patterns) {
    const d = D[p.detector]; if (!d) continue;
    for (const m of d(g, p)) findings.push(hyp({ kind: '패턴 일치', code: p.id, title: p.title, cause: p.cause, counter: p.counter, confirm: p.confirm, directions: p.directions }, { location: m.location, chain: m.chain }));
  }
  // 같은 대상의 같은 관계 부재를 상위 모델 제약과 표준이 함께 잡으면 설명이 더 풍부한 표준 격차만 남긴다.
  const std = findings.filter((f) => f.kind === '표준 격차' && f.rels);
  for (let i = findings.length - 1; i >= 0; i--) { const f = findings[i]; if (f.kind === '정합성 위반' && f.rels && std.some((x) => x.location === f.location && x.rels.some((r) => f.rels.includes(r)))) findings.splice(i, 1); }
  const order = { 강: 0, 중: 1, 약: 2 };
  findings.sort((a, b) => order[a.strength] - order[b.strength]);
  return { inputErrors, findings, validation: { ok: v.ok, errors: v.errors.length, warnings: v.warnings.length } };
}

function toMarkdown(r) {
  const L = ['# 온톨로지 진단 결과 (초안)', '', '> 가설은 확정이 아니라 **검토 대상**입니다. 강도는 확률이 아니라 근거 사슬의 가장 약한 증거상태가 정한 상한입니다. 패턴·표준은 초안(미승인)입니다.', ''];
  if (r.inputErrors.length) { L.push('## 입력 오류 (진단 전에 고쳐야 함)'); r.inputErrors.forEach((e) => L.push(`- ${e.code} ${e.message}`)); L.push(''); }
  if (!r.findings.length) L.push('발견 없음(현재 그래프·표준·패턴 기준). 자료가 부족한 것일 수 있어 "문제 없음"으로 읽지 마세요.');
  r.findings.forEach((f, i) => {
    L.push(`## ${i + 1}. [${f.kind}] ${f.title}`, `- 위치: ${f.location}`, `- 강도 상한: **${f.strength}**${f.confirmed ? '' : ' (확정 아님)'}${f.capReasons.length ? ' — ' + f.capReasons.join('; ') : ''}`);
    if (f.absent) L.push(`- 부재의 성격: ${f.absent}`);
    L.push(`- 원인 가설: ${f.cause}`, `- 반례 후보: ${f.counter}`);
    if (f.chain.length) { L.push('- 근거 사슬:'); f.chain.forEach((c) => L.push(`  - [${STATUS[c.status]?.ko || c.status}] ${c.label}`)); }
    L.push('- 확인 질문:'); f.confirm.forEach((q) => L.push(`  - ${q}`));
    L.push('- 개선 방향:'); f.directions.forEach((d) => L.push(`  - ${d}`)); L.push('');
  });
  return L.join('\n');
}
module.exports = { diagnose, toMarkdown, loadStandard, loadPatterns };

};
defs["onto/assess"] = function (module, exports, require) {
'use strict';
/* 설문 슬라이스: 자체·공동 진단 분석 결과(assess.analyze)를 그래프에 붙인다.
   응답은 "주장(claim)"이고 전부 미확인이다. 영역별 점검(근거 없는 고득점, 평가자 인식 차이, 문서·재무 데이터와의 불일치, 선행 항목 모순)은
   산출(judgement) 노드가 되어 응답 주장을 입력으로 가진다. 패턴은 이 산출의 속성만 본다. 점수는 평가자의 판단이지 측정이 아니다. */
const AREA_NAME = (a) => `설문 영역 점검: ${a}`;
const CNT = { evidence: 'noEvidenceCnt', gap: 'generousGapCnt', doc: 'docConflictCnt', data: 'dataConflictCnt', chain: 'chainCnt' };

function attachAssessment(g, an, { company = '대상 기업', file = '응답표' } = {}) {
  const nodes = [...g.nodes], edges = [...g.edges];
  let act = nodes.find((n) => n.type === 'actor' && n.id === 'ACT-company');
  if (!act) { act = { id: 'ACT-company', type: 'actor', name: company, status: 'UNVERIFIED', attrs: { role: '평가 대상 기업' }, origin: { file } }; nodes.push(act); }
  const rule = { id: 'RULE-assess-bank', type: 'rule', name: '자체·공동 진단 문항은행(초안)', status: 'UNVERIFIED', attrs: { sources: '제가 작성한 초안 문항은행. 승인되지 않음' } };
  nodes.push(rule);
  const origin = { ...(g.origin || {}) };
  const claimsBy = new Map(); // item id → [claim id]
  for (const r of an.rows) {
    for (const [who, label] of [['self', '자체'], ['consultant', '컨설턴트']]) {
      if (r[who] === null || r[who] === undefined) continue;
      const id = `CLM-${r.id}-${who}`;
      nodes.push({ id, type: 'claim', name: `${r.id} ${label} ${r[who]}점`, status: 'UNVERIFIED', attrs: { item: r.id, area: r.area, sub: r.sub || '', who: label, score: r[who], evidence: r.evidence || '', question: r.question }, origin: { file, item: r.id } });
      origin[id] = `${file} ${r.id} ${label}`;
      edges.push({ id: `E-${id}-co`, rel: 'refers_to', from: id, to: act.id, scope: '응답 대상', status: 'UNVERIFIED', evidence: [`${file} ${r.id}`] });
      (claimsBy.get(r.id) || claimsBy.set(r.id, []).get(r.id)).push(id);
    }
  }
  const add = (j, ins) => {
    nodes.push(j);
    edges.push({ id: `E-${j.id}-rule`, rel: 'governed_by', from: j.id, to: rule.id, scope: '문항은행', status: 'UNVERIFIED', evidence: [rule.attrs.sources] });
    for (const c of [...new Set(ins)]) edges.push({ id: `E-${j.id}-in-${c}`, rel: 'uses_input', from: j.id, to: c, scope: '산출 입력', status: 'UNVERIFIED', evidence: [`${j.name} 계산 입력`] });
  };
  for (const a of an.areas) {
    const rows = an.rows.filter((r) => r.area === a.area);
    if (!rows.some((r) => r.answered)) continue;
    const cnt = Object.fromEntries(Object.values(CNT).map((k) => [k, 0]));
    const flagged = [];
    for (const r of rows) for (const f of r.flags) if (CNT[f.type]) { cnt[CNT[f.type]]++; flagged.push(r.id); }
    const attrs = { name: AREA_NAME(a.area), area: a.area, areaScore: a.score, answeredPct: a.total ? Math.round((a.answered / a.total) * 100) : 0, selfVsConsultant: a.selfVsConsultant, ...cnt };
    add({ id: `JDG-A-${a.area}`, type: 'judgement', name: AREA_NAME(a.area), status: 'UNVERIFIED', attrs }, rows.filter((r) => r.answered).flatMap((r) => claimsBy.get(r.id) || []));
  }
  return { ...g, nodes, edges, origin };
}
module.exports = { attachAssessment, AREA_NAME };

};
defs["onto/recovery"] = function (module, exports, require) {
'use strict';
/* 기업회생(진로제시 컨설팅) 슬라이스: recovery/ctp.analyze 결과를 그래프에 붙인다.
   조정률·매출 추정·할인율·상환 일정은 컨설턴트의 "가정"이므로 claim 노드(미확인)로 두고, 청산가치·계속기업가치 등은 그 가정을 입력으로 가진 산출이다.
   근거(basis)를 적은 가정은 근거 위치가 기록되어 확인(confirm)할 수 있고, 확인 전에는 산출의 증거 강도가 확정으로 올라가지 않는다. */
const RULE = { id: 'RULE-ctp', name: '진로제시 컨설팅(재무분석·회생) 산식 — 별지 제8호 서식 구조를 옮긴 초안', attrs: { sources: '사용자가 제공한 결과보고서 양식의 재무분석 구조. 산식은 제가 옮긴 초안이며 승인되지 않음' } };
const pct = (x) => (Number.isFinite(x) ? Math.round(x * 10000) / 100 : null);

function attachRecovery(g, res, model = {}, { company = '대상 기업', file = '회생 모델' } = {}) {
  const nodes = [...g.nodes], edges = [...g.edges], origin = { ...(g.origin || {}) };
  let act = nodes.find((n) => n.id === 'ACT-company');
  if (!act) { act = { id: 'ACT-company', type: 'actor', name: company, status: 'UNVERIFIED', attrs: { role: '진단 대상 기업' }, origin: { file } }; nodes.push(act); }
  nodes.push({ id: RULE.id, type: 'rule', name: RULE.name, status: 'UNVERIFIED', attrs: RULE.attrs });
  const basis = model.basis || {};
  const claim = (id, name, attrs, b) => {
    nodes.push({ id, type: 'claim', name, status: 'UNVERIFIED', attrs: { kind: '가정', basis: b || '', ...attrs }, origin: { file } });
    if (b) origin[id] = `${file} 가정 근거: ${b}`;
    edges.push({ id: `E-${id}-co`, rel: 'refers_to', from: id, to: act.id, scope: '가정 대상', status: 'UNVERIFIED', evidence: [`${file} ${name}`] });
    return id;
  };
  const adj = res.liquidation.assets.rows.filter((r) => r.rate !== 0).map((r, i) => claim(`CLM-R-adj-${i + 1}`, `실사조정: ${r.name} ${pct(r.rate)}% ${r.rate > 0 ? '감액' : '증액'}`, { key: 'adj', account: r.name, rate: r.rate }, r.basis));
  const sales = claim('CLM-R-sales', '매출 추정', { key: 'sales', values: res.projection.map((p) => p.sales).join(',') }, basis.sales);
  const cost = claim('CLM-R-cost', '원가율·판관비율·세율·투자 가정', { key: 'cost' }, basis.cost);
  const disc = claim('CLM-R-wacc', `할인율 ${pct(res.goingConcern.rate)}%, 영구성장률 ${pct(res.goingConcern.g)}%`, { key: 'wacc', rate: res.goingConcern.rate, g: res.goingConcern.g }, basis.wacc);
  const turn = res.affordableDebt ? claim('CLM-R-turnover', '회전율·연간 영업지출', { key: 'turnover' }, basis.turnover) : null;
  const svc = res.defense ? claim('CLM-R-debtsvc', '차입금 상환·이자 일정과 보유 현금', { key: 'debtsvc' }, basis.debtService) : null;
  const assump = [...adj, sales, cost, disc, turn, svc].filter(Boolean);

  const add = (j, ins) => {
    nodes.push(j);
    edges.push({ id: `E-${j.id}-rule`, rel: 'governed_by', from: j.id, to: RULE.id, scope: '산식', status: 'UNVERIFIED', evidence: [RULE.attrs.sources] });
    for (const c of [...new Set(ins)]) edges.push({ id: `E-${j.id}-in-${c}`, rel: 'uses_input', from: j.id, to: c, scope: '산출 입력', status: 'UNVERIFIED', evidence: [`${j.name} 계산 입력`] });
  };
  const J = (id, name, attrs) => ({ id, type: 'judgement', name, status: 'UNVERIFIED', attrs: { name, ...attrs } });
  const L = res.liquidation, G = res.goingConcern, C = res.compare;
  add(J('JDG-R-LIQ', '청산가치 산정', { liquidationValue: Math.round(L.liquidationValue), debt: Math.round(L.debt), coverage: L.coverage, recoveryPct: pct(L.recoveryRate), adjRatePct: L.assets.adjRatePct }), adj);
  add(J('JDG-R-GC', '계속기업가치(DCF)', { ev: Math.round(G.ev), equityValue: Math.round(G.equityValue), tvSharePct: G.tvSharePct, ratePct: pct(G.rate), gPct: pct(G.g) }), [sales, cost, disc]);
  add(J('JDG-R-CMP', '계속기업가치 대 청산가치', { excess: Math.round(C.excess), gcAhead: C.gcAhead ? 1 : 0, gcOverLiq: C.gcOverLiq, recoveryGcPct: pct(C.recoveryGoingConcern), recoveryLiqPct: pct(C.recoveryLiquidation) }), ['JDG-R-LIQ', 'JDG-R-GC']);
  if (res.affordableDebt) { const A = res.affordableDebt; add(J('JDG-R-DEBT', '적정차입금 대비 기존차입금', { affordable: A.affordable, existing: Math.round(A.existing), excessRatio: A.excessRatio, cycleDays: A.cycleDays }), [turn]); }
  if (res.defense) {
    const attrs = { horizon: 36, triggerMonths: res.defenseTriggerMonths };
    for (const d of res.defense) attrs[`defenseMonths${Math.round(d.scenario * 100)}`] = d.defenseMonths;
    attrs.worstDefenseMonths = Math.min(...res.defense.map((d) => d.defenseMonths));
    add(J('JDG-R-DEF', '차입금 방어기간', attrs), [svc, sales, cost]);
  }
  add(J('JDG-R-ASSUMP', '가정 근거 점검', { total: assump.length, noBasisCnt: nodes.filter((n) => assump.includes(n.id) && !n.attrs.basis).length }), assump);
  if (res.audit.length || model.reported) add(J('JDG-R-AUDIT', '산출 검산(보고서 수치 대조)', { issueCnt: res.audit.length, errorCnt: res.audit.filter((a) => a.severity === 'error').length, codes: [...new Set(res.audit.map((a) => a.code))].join(',') }), []);
  return { ...g, nodes, edges, origin };
}
const JUDGEMENT_NAMES = ['청산가치 산정', '계속기업가치(DCF)', '계속기업가치 대 청산가치', '적정차입금 대비 기존차입금', '차입금 방어기간', '가정 근거 점검', '산출 검산(보고서 수치 대조)'];
module.exports = { attachRecovery, JUDGEMENT_NAMES };

};
defs["recovery/ctp"] = function (module, exports, require) {
'use strict';
/* 기업회생(진로제시 컨설팅) 계산 로직 — 별지 제8호 서식의 재무분석 구조를 함수로 옮긴 초안.
   실사조정 → 청산가치 → 5년 추정 → 계속기업가치(DCF) → 비교 → 적정차입금 → 차입금 방어기간 순서다.
   모든 비율은 소수(0.2 = 20%), 금액은 한 단위로 통일(입력 단위 그대로). 조정률·할인율·매출 추정은 컨설턴트의 가정이며 이 코드가 정하지 않는다.
   현금흐름 부호: 운전자본 "증가"는 현금 유출이므로 양수로 입력한다. */
const { dcf } = require('../valuation/model');

const sum = (a) => a.reduce((s, x) => s + x, 0);
const fin = (x) => Number.isFinite(x);
const r0 = (x) => Math.round(x);
const r4 = (x) => Math.round(x * 10000) / 10000;

/** 실사조정: 계정별 조정률(양수=감액, 음수=증액). 조정률이 0이 아니면 근거(basis)가 있어야 한다. */
function adjustAssets(assets, rates = {}) {
  const warnings = [];
  const rows = assets.map((a) => {
    const spec = rates[a.name] ?? rates[a.cls];
    const rate = spec === undefined ? 0 : (typeof spec === 'number' ? spec : spec.rate);
    const basis = spec && typeof spec === 'object' ? (spec.basis || '') : '';
    if (!fin(a.book)) warnings.push(`${a.name}: 장부가가 숫자가 아닙니다`);
    if (rate !== 0 && !basis) warnings.push(`${a.name}: 조정률 ${r4(rate * 100)}%에 근거가 없습니다`);
    const adj = a.book * rate;
    return { name: a.name, cls: a.cls || '', book: a.book, rate, adj, after: a.book - adj, basis };
  });
  const book = sum(rows.map((r) => r.book)), after = sum(rows.map((r) => r.after));
  return { rows, book, after, adjTotal: book - after, adjRatePct: book ? r4(((book - after) / book) * 100) : 0, warnings };
}

/** 청산가치: 조정 후 자산 − 청산비용 − 부채(실사 증액 포함). 100%를 넘는 분은 채권자 몫이 아니라 주주 몫이므로 회수율은 100%로 자른다. */
function liquidation({ assets, liabilities, rates, costs = 0 }) {
  const a = adjustAssets(assets, rates);
  const debt = sum(liabilities.map((l) => l.book + (l.add || 0)));
  const distributable = a.after - costs;
  return {
    assets: a, debt, costs, liquidationValue: distributable, netAssets: distributable - debt,
    coverage: debt > 0 ? r4(distributable / debt) : null, recoveryRate: debt > 0 ? r4(Math.min(1, Math.max(0, distributable) / debt)) : 1,
    warnings: a.warnings,
  };
}

/** 5년 추정 → 자유현금흐름(FCFF). ebit 배열을 주면 그것을 쓴다. 세금은 영업이익이 양수일 때만 세율을 적용한다. */
function projectFcff(p) {
  const n = p.sales.length;
  const at = (arr, i, d = 0) => (Array.isArray(arr) ? (arr[i] ?? d) : (arr ?? d));
  const rows = [];
  for (let i = 0; i < n; i++) {
    const sales = p.sales[i];
    const cogs = p.ebit ? null : sales * at(p.cogsRatio, i);
    const sga = p.ebit ? null : sales * at(p.sgaRatio, i);
    const ebit = p.ebit ? p.ebit[i] : sales - cogs - sga;
    const tax = p.tax ? at(p.tax, i) : Math.max(0, ebit) * at(p.taxRate, i);
    const dep = at(p.depreciation, i), capex = at(p.capex, i), nwc = at(p.nwcIncrease, i);
    rows.push({ year: (p.years && p.years[i]) || i + 1, sales, cogs, sga, ebit, tax, nopat: ebit - tax, dep, capex, nwcIncrease: nwc, fcff: ebit - tax + dep - capex - nwc });
  }
  return rows;
}

/** 가중평균자본비용. 모두 소수. equityWeight는 자기자본 비중. */
function wacc({ ke, kd, taxRate = 0, equityWeight }) {
  if (![ke, kd, equityWeight].every(fin)) throw new Error('ke, kd, equityWeight가 필요합니다');
  if (equityWeight < 0 || equityWeight > 1) throw new Error('equityWeight는 0~1이어야 합니다');
  return r4(ke * equityWeight + kd * (1 - taxRate) * (1 - equityWeight));
}

/** 계속기업가치(DCF). 영구가치는 마지막 해 FCFF × (1+g) ÷ (r−g)를 마지막 해 계수로 할인한다. */
function goingConcern({ fcff, rate, g = 0, interestDebt = 0, nonOperating = 0, mid = false }) {
  if (!(rate > g)) throw new Error('할인율은 영구성장률보다 커야 합니다');
  const d = dcf(fcff, rate, g, mid);
  const ev = d.ev + nonOperating;
  const factors = fcff.map((_, i) => 1 / Math.pow(1 + rate, i + 1 - (mid ? 0.5 : 0)));
  return { rate, g, factors: factors.map(r4), pvFcff: d.pvFcf, pvTv: d.pvTv, tvSharePct: d.tvShare === null ? null : r4(d.tvShare * 100), nonOperating, ev, interestDebt, equityValue: ev - interestDebt };
}

/** 계속기업가치와 청산가치 비교. 채권자 회수율은 각각 부채 대비 min(1, 가치/부채)이다. */
function compare({ ev, liquidationValue, debt }) {
  const rec = (v) => (debt > 0 ? r4(Math.min(1, Math.max(0, v) / debt)) : 1);
  return { ev, liquidationValue, excess: ev - liquidationValue, gcAhead: ev > liquidationValue, gcOverLiq: liquidationValue > 0 ? r4(ev / liquidationValue) : null, recoveryGoingConcern: rec(ev), recoveryLiquidation: rec(liquidationValue) };
}

/** 영업주기를 감안한 적정 차입금 = 연간 영업지출 × 영업주기(일)/365. 영업주기 = 재고일수 + 매출채권일수 − 매입채무일수. */
function affordableDebt({ opex, turnover, existing, days = 365 }) {
  const { inventory, receivable, payable } = turnover;
  if (![inventory, receivable, payable].every((x) => fin(x) && x > 0)) throw new Error('회전율은 0보다 큰 숫자여야 합니다');
  const cycleDays = days / inventory + days / receivable - days / payable;
  const annualOpex = sum(Object.values(opex));
  const affordable = Math.max(0, (annualOpex * cycleDays) / days);
  return { cycleDays: r4(cycleDays), annualOpex, affordable: r0(affordable), existing, excessRatio: affordable > 0 ? r4(existing / affordable) : null };
}

/** 차입금 방어기간: 월별 누적 현금이 처음 0 아래로 내려가기 직전 달. 매출 시나리오는 영업현금흐름에 비례 적용(고정비 효과를 무시하는 단순화). */
function defense({ cash0 = 0, cfoAnnual, principalAnnual = [], interestAnnual = [], dueNow = 0, scenarios = [0.5, 0.7, 1], horizon = 36 }) {
  return scenarios.map((s) => {
    let cash = cash0 - dueNow, defenseMonths = null, minCash = cash;
    const cum = {};
    for (let m = 1; m <= horizon; m++) {
      const y = Math.min(cfoAnnual.length, Math.ceil(m / 12)) - 1;
      const v = (arr) => (arr[y] ?? arr[arr.length - 1] ?? 0) / 12;
      cash += (cfoAnnual[y] * s) / 12 - v(principalAnnual) - v(interestAnnual);
      minCash = Math.min(minCash, cash);
      if (cash < 0 && defenseMonths === null) defenseMonths = m - 1;
      if ([3, 6, 12, 24, 36].includes(m)) cum[m] = r0(cash);
    }
    if (cash0 - dueNow < 0) defenseMonths = 0;
    return { scenario: s, defenseMonths: defenseMonths === null ? horizon : defenseMonths, survivesHorizon: defenseMonths === null, minCash: r0(minCash), cashAt: cum };
  });
}

// ───────── 검산: 이미 작성된 보고서·계산서의 수치가 서로 맞는지 확인한다 ─────────
const near = (a, b, tol = 0.005) => fin(a) && fin(b) && Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
const issue = (code, severity, message, extra = {}) => ({ code, severity, message, ...extra });

/** DCF 표 검산. t: {rate, g, fcff[], factors[], pvFcff, pvTv, ev, nonOperating, enterpriseValue, interestDebt, equity, tvBasis} */
function auditDcfTable(t) {
  const out = [];
  const n = t.fcff.length;
  if (t.factors) {
    const exp = t.fcff.map((_, i) => 1 / Math.pow(1 + t.rate, i + 1));
    const bad = t.factors.map((f, i) => ({ i, f, e: exp[i] })).filter((x) => !near(x.f, x.e, 0.002));
    if (bad.length) out.push(issue('DF-MISMATCH', 'error', `현가계수가 1/(1+${r4(t.rate * 100)}%)^t와 다릅니다: ${bad.map((b) => `${b.i + 1}년차 ${r4(b.f)} (기대 ${r4(b.e)})`).join(', ')}`, { expected: exp.map(r4), actual: t.factors }));
    else if (t.factors.some((f, i) => i > 0 && f >= t.factors[i - 1])) out.push(issue('DF-NOT-DECREASING', 'error', '현가계수가 연차가 갈수록 줄어들지 않습니다'));
  }
  const f = t.factors || t.fcff.map((_, i) => 1 / Math.pow(1 + t.rate, i + 1));
  if (fin(t.pvFcff)) {
    const sumPv = sum(t.fcff.map((c, i) => c * f[i]));
    if (!near(t.pvFcff, sumPv, 0.01)) out.push(issue('PV-SUM', 'error', `추정기간 현재가치(${r0(t.pvFcff)})가 표의 현금흐름×현가계수 합(${r0(sumPv)})과 다릅니다`, { expected: r0(sumPv), actual: t.pvFcff }));
  }
  if (fin(t.tvBasis)) {
    const expect = t.fcff[n - 1] * (1 + (t.g || 0));
    if (!near(t.tvBasis, expect, 0.005)) out.push(issue('TV-BASIS', 'error', `영구가치 산식에 쓴 현금흐름(${r0(t.tvBasis)})이 마지막 해 FCFF×(1+g)(${r0(expect)})와 다릅니다. 세후영업이익 등 다른 항목을 쓴 것은 아닌지 확인하세요`, { expected: r0(expect), actual: t.tvBasis }));
  }
  if (fin(t.pvFcff) && fin(t.pvTv) && fin(t.ev) && !near(t.ev, t.pvFcff + t.pvTv + (t.nonOperating || 0), 0.005)) out.push(issue('EV-SUM', 'error', `기업가치(${r0(t.ev)})가 추정기간 현재가치+영구가치+비영업가치(${r0(t.pvFcff + t.pvTv + (t.nonOperating || 0))})와 다릅니다`));
  if (fin(t.ev) && fin(t.interestDebt) && fin(t.equity) && !near(t.equity, t.ev - t.interestDebt, 0.005)) out.push(issue('EQUITY-BRIDGE', 'error', `자기자본 가치(${r0(t.equity)})가 기업가치−이자부부채(${r0(t.ev - t.interestDebt)})와 다릅니다`, { expected: r0(t.ev - t.interestDebt), actual: t.equity }));
  return out;
}

/** 재무상태표 항등식과 합계 검산. b: {assets, liabilities, equity, assetRows[], liabRows[]} */
function auditBalance(b, label = '재무상태표') {
  const out = [];
  if ([b.assets, b.liabilities, b.equity].every(fin) && !near(b.assets, b.liabilities + b.equity, 0.001)) out.push(issue('BS-IDENTITY', 'error', `${label}: 자산총계(${r0(b.assets)})가 부채+자본(${r0(b.liabilities + b.equity)})과 다릅니다 (차이 ${r0(b.assets - b.liabilities - b.equity)})`));
  if (b.assetRows && fin(b.assets) && !near(sum(b.assetRows), b.assets, 0.001)) out.push(issue('BS-ASSET-SUM', 'error', `${label}: 자산 항목의 합(${r0(sum(b.assetRows))})이 자산총계(${r0(b.assets)})와 다릅니다`));
  if (b.liabRows && fin(b.liabilities) && !near(sum(b.liabRows), b.liabilities, 0.001)) out.push(issue('BS-LIAB-SUM', 'error', `${label}: 부채 항목의 합(${r0(sum(b.liabRows))})이 부채총계(${r0(b.liabilities)})와 다릅니다`));
  return out;
}

/** 같은 양이 보고서 여러 곳에 다르게 적혀 있는지 확인. groups: [{quantity, values:[{where, value}]}] */
function auditCrossRefs(groups, tol = 0.01) {
  const out = [];
  for (const g of groups) {
    const v = g.values.filter((x) => fin(x.value));
    if (v.length < 2) continue;
    const lo = Math.min(...v.map((x) => x.value)), hi = Math.max(...v.map((x) => x.value));
    if (!near(lo, hi, tol)) out.push(issue('XREF', 'error', `${g.quantity}이(가) 곳에 따라 다릅니다: ${v.map((x) => `${x.where} ${x.value}`).join(' / ')}`, { values: v }));
  }
  return out;
}

/** 서식 규칙: 차입금 방어기간이 6개월 미만이면 회생절차 진행가능성 분석 대상(별지 제8호 서식 종합의견 안내). */
const DEFENSE_TRIGGER_MONTHS = 6;

/** 모델 한 벌로 전체를 돌린다. model 구조는 docs/recovery-ctp.md 참고. */
function analyze(model) {
  const liq = liquidation({ assets: model.assets, liabilities: model.liabilities, rates: model.adjust, costs: model.liquidationCosts || 0 });
  const proj = projectFcff(model.projection);
  const rate = fin(model.discountRate) ? model.discountRate : wacc(model.wacc);
  const interestDebt = model.interestDebt ?? sum(model.liabilities.filter((l) => l.interestBearing).map((l) => l.book));
  const gc = goingConcern({ fcff: proj.map((r) => r.fcff), rate, g: model.g || 0, interestDebt, nonOperating: model.nonOperating || 0, mid: !!model.midYear });
  const cmp = compare({ ev: gc.ev, liquidationValue: liq.liquidationValue, debt: liq.debt });
  const existing = model.existingDebt ?? interestDebt;
  const debt = model.opex && model.turnover ? affordableDebt({ opex: model.opex, turnover: model.turnover, existing }) : null;
  const def = model.defense ? defense({ cfoAnnual: model.defense.cfoAnnual || proj.map((r) => r.fcff), ...model.defense }) : null;
  const audit = [];
  const rep = model.reported;
  if (rep) {
    if (rep.dcf) audit.push(...auditDcfTable(rep.dcf));
    for (const b of rep.balances || []) audit.push(...auditBalance(b.values, b.label));
    if (rep.crossRefs) audit.push(...auditCrossRefs(rep.crossRefs));
  }
  return { liquidation: liq, projection: proj, goingConcern: gc, compare: cmp, affordableDebt: debt, defense: def, audit, defenseTriggerMonths: DEFENSE_TRIGGER_MONTHS };
}

module.exports = { adjustAssets, liquidation, projectFcff, wacc, goingConcern, compare, affordableDebt, defense, auditDcfTable, auditBalance, auditCrossRefs, analyze, DEFENSE_TRIGGER_MONTHS };

};
defs["valuation/model"] = function (module, exports, require) {
'use strict';
/*
 * 가치평가 계산 핵심. 기본값(할인율·로열티율 등)을 일절 두지 않는다: 모든 입력은 사용자 가정이며
 * 출처가 없으면 "근거 미제출"로 기록된다. 결과는 단일 값이 아니라 비관/기준/낙관 범위다.
 */
const SC = ['비관', '기준', '낙관'];
const DAY = 86400000;

/** { value, source, evidence } 래퍼를 풀고 가정 등록부에 기록한다. 래퍼 없이 값만 주면 출처 없음으로 기록. */
function A(raw, label, reg) {
  if (raw === undefined || raw === null) return undefined;
  let value = raw, source = '', evidence = '';
  if (typeof raw === 'object' && !Array.isArray(raw) && 'value' in raw) { value = raw.value; source = String(raw.source || ''); evidence = String(raw.evidence || ''); }
  if (value === undefined || value === null) return undefined;
  reg.push({ label, value, source, evidence });
  return value;
}

function triple(v, label, errs) {
  if (typeof v === 'number' && Number.isFinite(v)) return { 비관: v, 기준: v, 낙관: v, _scalar: true };
  if (v && SC.every((k) => Number.isFinite(v[k]))) return v;
  errs.push(`${label}: 비관/기준/낙관 값이 모두 필요합니다 (예: {"비관":0.14,"기준":0.12,"낙관":0.10}).`);
  return null;
}

/** 현금흐름 현재가치. midYear면 기중 발생 가정(t-0.5). */
function pv(cfs, r, mid = false) {
  return cfs.reduce((a, cf, i) => a + cf / Math.pow(1 + r, i + 1 - (mid ? 0.5 : 0)), 0);
}

function dcf(fcf, r, g, mid = false) {
  if (!(r > g)) return null;
  const n = fcf.length;
  const pvFcf = pv(fcf, r, mid);
  const tv = (fcf[n - 1] * (1 + g)) / (r - g);
  const pvTv = tv / Math.pow(1 + r, n - (mid ? 0.5 : 0));
  const ev = pvFcf + pvTv;
  return { pvFcf, pvTv, ev, tvShare: ev > 0 ? pvTv / ev : null };
}

/** 로열티 면제법. 법적 만료·경제적 수명 중 짧은 쪽까지, 세후 로열티 절감액의 현재가치. */
function ipLife(ip, valDate) {
  const exp = Date.parse(ip.expiry);
  let L = Number.isFinite(exp) ? Math.max(0, (exp - valDate) / (365.25 * DAY)) : NaN;
  if (Number.isFinite(ip.economicLifeYears)) L = Math.min(L, ip.economicLifeYears);
  return L;
}

function ipValue(ip, s, valDate, { royaltyMult = 1, discountShift = 0, mid = false } = {}) {
  const L = ipLife(ip, valDate);
  if (!(L > 0)) return { value: 0, life: Math.max(0, L || 0), expired: true };
  const full = Math.floor(L + 0.01);
  let frac = L - full; if (frac < 0.01) frac = 0;
  const need = full + (frac > 0 ? 1 : 0);
  const rev = ip.revenue[s];
  if (rev.length < need) return { error: `${ip.name}: 남은 수명 ${L.toFixed(1)}년에 필요한 ${need}년치 귀속 매출이 없습니다 (${rev.length}년치 입력됨).` };
  const r = ip.discountRate[s] + discountShift, roy = ip.royaltyRate[s] * royaltyMult, tax = ip.taxRate;
  let v = 0;
  for (let i = 0; i < need; i++) {
    const w = i < full ? 1 : frac;
    v += (w * rev[i] * roy * (1 - tax)) / Math.pow(1 + r, i + 1 - (mid ? 0.5 : 0));
  }
  return { value: v * (ip.status === '출원' ? ip.probabilityOfGrant : 1), life: L, need };
}

module.exports = { SC, A, triple, pv, dcf, ipLife, ipValue };

};
defs["valuation/techvalue"] = function (module, exports, require) {
'use strict';
/*
 * 기술가치평가(수익접근·DCF) 계산 골격. 사용자의 교육 자료(기술가치평가 과정)의 논리를 내 말로 옮긴 것이며,
 * 기본값(할인율·TCT·점수·산업기술요소)은 일절 두지 않는다: 모든 입력은 사용자가 근거와 함께 준다.
 * 흐름: 경제적 수명 → 적용기간 → 유효수명 → 현금흐름 추정기간 → 사업가치(기존 pv) → 기술기여도 → 기술가치.
 */
const { pv } = require('./model');

const need = (v, label, errs) => { if (!(typeof v === 'number' && Number.isFinite(v))) { errs.push(`${label}: 숫자가 필요합니다`); return false; } return true; };

/**
 * 기술의 경제적 수명 = 조정 인용특허수명(TCT 중앙값) × (1 + 평점합계/20), 평점합계는 -20~+20 (10개 요인).
 * 적용기간 = 경제적 수명 − 등록 후 경과년수. 유효수명 = min(적용기간, 법적 잔존기간).
 */
function economicLife({ tct, factorScores, yearsSinceRegistration, legalRemainingYears }) {
  const errs = [], warnings = [];
  need(tct, 'TCT(인용특허수명) 중앙값', errs); need(yearsSinceRegistration, '등록 후 경과년수', errs); need(legalRemainingYears, '법적 잔존기간', errs);
  if (!Array.isArray(factorScores) || !factorScores.length) errs.push('기술수명 영향요인 평점이 필요합니다');
  if (errs.length) return { errors: errs };
  const sum = factorScores.reduce((a, b) => a + b, 0);
  const clamped = Math.max(-20, Math.min(20, sum));
  if (clamped !== sum) warnings.push(`평점 합계 ${sum}를 범위(-20~+20)로 잘랐다`);
  if (factorScores.length !== 10) warnings.push(`요인 수가 ${factorScores.length}개다(교재 기준은 10개)`);
  const economic = tct * (1 + clamped / 20);
  const applied = Math.max(0, economic - yearsSinceRegistration);
  const effective = Math.min(applied, Math.max(0, legalRemainingYears));
  return { errors: [], warnings, scoreSum: clamped, economicLife: economic, appliedPeriod: applied, effectiveLife: effective, cappedByLaw: applied > legalRemainingYears };
}

/** 기술기여도 = 산업기술요소 × 개별기술강도. 산업기술요소 = 최대실현 무형자산가치비율 × 평균기술자산비율. */
function techFactor({ industryFactor, intangibleRatio, techAssetRatio, techScore, bizScore, techWeight, bizWeight }) {
  const errs = [], warnings = [];
  let ind = industryFactor;
  if (ind === undefined) {
    if (need(intangibleRatio, '최대실현 무형자산가치비율', errs) & need(techAssetRatio, '평균기술자산비율', errs)) ind = intangibleRatio * techAssetRatio;
  } else need(ind, '산업기술요소', errs);
  need(techScore, '기술성 점수', errs); need(bizScore, '사업성 점수', errs); need(techWeight, '기술성 가중치', errs); need(bizWeight, '사업성 가중치', errs);
  if (errs.length) return { errors: errs };
  const strength = techScore * techWeight + bizScore * bizWeight; // 교재 예: 34×100% + 39×100% = 73%
  if (strength < 0 || strength > 1.0001) warnings.push(`개별기술강도 ${(strength * 100).toFixed(1)}%가 0~100%를 벗어났다: 점수·가중치의 척도를 확인`);
  return { errors: [], warnings, industryFactor: ind, strength, factor: ind * strength };
}

/**
 * 기술가치. 사업가치는 추정 현금흐름(현금흐름 추정기간 = 사업화 투자기간 + 유효수명)의 현재가치.
 * cashflows: 해마다 현금흐름 배열. 유효수명보다 길면 잘라 계산하고, 짧으면 경고한다.
 */
function techValue({ life, factor, cashflows, discountRate, investYears = 0, mid = false }) {
  const errs = [], warnings = [];
  need(discountRate, '할인율', errs);
  if (!Array.isArray(cashflows) || !cashflows.length) errs.push('현금흐름이 필요합니다');
  if (!life || life.errors?.length) errs.push('경제적 수명 계산이 먼저 필요합니다');
  if (!factor || factor.errors?.length) errs.push('기술기여도 계산이 먼저 필요합니다');
  if (errs.length) return { errors: errs };
  const horizon = Math.floor(investYears + life.effectiveLife); // 교재 화면: 적용기간 8.22→8년, 7.45→7년(내림)
  if (cashflows.length < horizon) warnings.push(`현금흐름 ${cashflows.length}년치가 추정기간 ${horizon}년보다 짧다`);
  if (cashflows.length > horizon) warnings.push(`현금흐름 ${cashflows.length}년치 중 ${horizon}년까지만 쓴다(유효수명 초과분 제외)`);
  const used = cashflows.slice(0, horizon);
  const businessValue = pv(used, discountRate, mid);
  const value = businessValue * factor.factor;
  if (factor.factor > 0.5) warnings.push(`기술기여도 ${(factor.factor * 100).toFixed(1)}%: 높다 — 경영·투자요인을 함께 공제했는지 확인`);
  return { errors: [], warnings, horizon, businessValue, techFactor: factor.factor, techValue: value };
}

/** 기술수명 영향요인 10개(교재 화면의 항목명). 0 = 보통, 우위면 가점·열위면 감점. */
const LIFE_FACTORS = {
  기술요인: ['대체기술 출현가능성', '기술적 우월성', '유사·경쟁기술의 존재(수)', '모방 용이성', '권리 범위'],
  시장요인: ['시장 집중도(주도기업 존재)', '시장경쟁의 변화', '시장경쟁성', '예상 시장점유율', '신제품 출현빈도'],
};

/**
 * 로열티공제(면제)법 변형: 기술가치 = Σ 로열티율×매출액/(1+r)^t × 조정계수. DCF와 달리 현금흐름 대신 로열티 절감액을 쓴다.
 * 로열티율은 유사 거래사례·업종 통계에서 사용자가 정해 출처와 함께 넣고, 조정계수는 기술성·시장성·사업성 평점으로 사용자가 정한다.
 */
function royaltyReliefValue({ sales, royaltyRate, discountRate, adjustment, life, mid = false }) {
  const errs = [], warnings = [];
  need(royaltyRate, '로열티율', errs); need(discountRate, '할인율', errs); need(adjustment, '조정계수', errs);
  if (!Array.isArray(sales) || !sales.length) errs.push('매출액이 필요합니다');
  if (!life || life.errors?.length) errs.push('경제적 수명 계산이 먼저 필요합니다');
  if (errs.length) return { errors: errs };
  const horizon = Math.floor(life.effectiveLife); // 교재 화면: 적용기간 8.22년 → 유효수명 8년(내림)
  if (sales.length < horizon) warnings.push(`매출액 ${sales.length}년치가 수명 ${horizon}년보다 짧다`);
  const saved = sales.slice(0, horizon).map((x) => x * royaltyRate);
  const base = pv(saved, discountRate, mid);
  return { errors: [], warnings, horizon, royaltySaved: saved, baseValue: base, adjustment, techValue: base * adjustment };
}

/**
 * 기술 할인율(WACC) = (CAPM+규모프리미엄+기술사업화 위험프리미엄) × 자기자본비율 + 타인자본비용 × 타인자본비율 × (1−법인세율).
 * 비율은 소수. 위험프리미엄은 체크리스트 평점에서 산업별 표로 구하는데 그 표는 자료에 없으므로 값 자체를 사용자가 넣는다.
 */
function techWacc({ capm, riskPremium, equityRatio, debtCost, taxRate }) {
  const errs = [];
  need(capm, 'CAPM(+규모 프리미엄)', errs); need(riskPremium, '기술사업화 위험프리미엄', errs); need(equityRatio, '자기자본비율', errs); need(debtCost, '타인자본비용', errs); need(taxRate, '법인세율', errs);
  if (errs.length) return { errors: errs };
  const ke = capm + riskPremium;
  return { errors: [], costOfEquity: ke, wacc: ke * equityRatio + debtCost * (1 - equityRatio) * (1 - taxRate) };
}

/** 연도별 순현금흐름 = 세후영업이익 + 감가상각비 − 자본적지출 − 운전자본증가 + 투자액 회수. */
function netCashflows(rows) {
  return rows.map((r) => r.noplat + (r.dep || 0) - (r.capex || 0) - (r.nwc || 0) + (r.recovery || 0));
}

module.exports = { economicLife, techFactor, techValue, royaltyReliefValue, techWacc, netCashflows, LIFE_FACTORS };

};
defs["finance/competitiveness"] = function (module, exports, require) {
'use strict';
/*
 * 기업 경쟁력 점수화(교육 자료 17번 기본분석의 논리를 내 말로 옮김).
 * 지표별로 같은 업종 분포에서 기업이 차지하는 백분위를 1~100점으로 보고, 30점 이하는 위험요인(Risk Factor)으로 표시한다.
 * 4개 범주(성장성·안정성·활동성·가치) 점수의 평균이 총평균 점수다. 분포 자료(업종 내 기업별 값)는 사용자가 출처와 함께 준다:
 * 한국은행 통계편은 평균·중앙값만 있어 이 점수를 만들 수 없다.
 */
const RISK_CUTOFF = 30;

/** 낮을수록 좋은 지표(부채비율 등)는 lowerBetter로 뒤집는다. 점수 = 기업보다 나쁜 값의 비율 × 100, 1~100으로 자른다. */
function percentileScore(value, distribution, { lowerBetter = false } = {}) {
  if (!Number.isFinite(value)) return { error: '기업 값이 숫자가 아닙니다' };
  const d = (distribution || []).filter(Number.isFinite);
  if (d.length < 5) return { error: `업종 분포 값이 ${d.length}개뿐이다(5개 이상 필요)` };
  const worse = d.filter((x) => (lowerBetter ? x > value : x < value)).length;
  const score = Math.max(1, Math.min(100, Math.round((worse / d.length) * 100)));
  return { score, risk: score <= RISK_CUTOFF, n: d.length };
}

/** items: [{name, category, value, distribution, lowerBetter}] → 지표별 점수, 범주 평균, 총평균, 위험요인 목록. */
function competitiveness(items) {
  const rows = [], errors = [];
  for (const it of items) {
    const r = percentileScore(it.value, it.distribution, { lowerBetter: it.lowerBetter });
    if (r.error) { errors.push(`${it.name}: ${r.error}`); continue; }
    rows.push({ name: it.name, category: it.category, value: it.value, score: r.score, risk: r.risk });
  }
  const cats = {};
  for (const r of rows) (cats[r.category] ||= []).push(r.score);
  const byCategory = Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const vals = Object.values(byCategory);
  return { rows, errors, byCategory, total: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, riskFactors: rows.filter((r) => r.risk).map((r) => r.name) };
}

/** 교재의 표기: 고유위험 할인율 = 지역 부도율 × (1 − 총평균 점수/100). 교재 예시 값(0.43%·52.75점 → 0.25%)은 이 식으로 재현되지 않는다(0.20%). */
function specificRiskDiscount(regionDefaultRate, totalScore) {
  if (![regionDefaultRate, totalScore].every(Number.isFinite)) return { error: '지역 부도율과 총평균 점수가 필요합니다' };
  return { rate: regionDefaultRate * (1 - totalScore / 100) };
}

module.exports = { RISK_CUTOFF, percentileScore, competitiveness, specificRiskDiscount };

};
defs["util"] = function (module, exports, require) {
'use strict';

const toArr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

/** 비교용 정규화 키: NFKC, 소문자, 글자/숫자 외 제거 */
function normKey(s) {
  return String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function bigrams(s) {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

/** Sørensen–Dice 유사도 (bigram) */
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a), B = bigrams(b);
  let inter = 0;
  for (const [g, c] of A) if (B.has(g)) inter += Math.min(c, B.get(g));
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

function localName(iri) {
  const m = String(iri).match(/[^#/:]+(?=[#/:]*$)/);
  return m ? decodeURIComponent(m[0]) : String(iri);
}

/** 자연어/셀에서 뽑은 라벨의 장식 제거 */
function cleanLabel(s) {
  return String(s)
    .replace(/\*\*|__|`/g, '')
    .replace(/^[\s"'“”‘’「」『』<>\[\]]+|[\s"'“”‘’「」『』<>\[\]]+$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s, n) {
  s = String(s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

module.exports = { toArr, normKey, dice, localName, cleanLabel, truncate };

};
defs["finance/statements"] = function (module, exports, require) {
'use strict';
const { normKey } = require('../util');

/** 표준 계정 ← 회사별 표기. approx=true는 기준 산식과 범위가 다를 수 있는 표기. */
const ACCOUNTS = {
  매출액: { names: ['매출액', '매출', '영업수익', '순매출액'] },
  영업이익: { names: ['영업이익', '영업손익', '영업이익손실'] },
  당기순이익: { names: ['당기순이익', '당기순손익', '당기순이익손실'] },
  이자비용: { names: ['이자비용', '금융비용', '금융원가'] },
  자산총계: { names: ['자산총계', '자산총액', '총자산', '자산계'] },
  유동자산: { names: ['유동자산'] },
  재고자산: { names: ['재고자산'] },
  무형자산: { names: ['무형자산'] },
  매출채권: { names: ['매출채권', '외상매출금'], approx: ['매출채권및기타채권', '매출채권및기타유동채권'] },
  비유동자산: { names: ['비유동자산'] },
  비유동부채: { names: ['비유동부채', '고정부채'] },
  현금및현금성자산: { names: ['현금및현금성자산'] },
  부채총계: { names: ['부채총계', '부채총액', '총부채', '부채계'] },
  유동부채: { names: ['유동부채'] },
  자본총계: { names: ['자본총계', '자본총액', '자기자본', '순자산', '자본계'] },
};
const LOOKUP = new Map();
for (const [std, d] of Object.entries(ACCOUNTS)) {
  d.names.forEach((n) => LOOKUP.set(normKey(n), { std, approx: false }));
  (d.approx || []).forEach((n) => LOOKUP.set(normKey(n), { std, approx: true }));
}

function parseNum(v) {
  let s = String(v ?? '').trim();
  if (!s || /^[-—–]$/.test(s)) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/^[△▲▽-]/.test(s)) { neg = true; s = s.replace(/^[△▲▽-]\s*/, ''); }
  s = s.replace(/[,\s원]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return neg ? -Number(s) : Number(s);
}

const normLabel = (s) =>
  normKey(String(s).replace(/^\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[(（]\s*\d+\s*[)）]|\d+(?=[.)]))\s*[.)]?\s*/u, '').replace(/[(（](?:손실|이익|손익)[)）]/g, ''));

const DEBT_RE = /차입금|사채/;
const RELATED_RE = /주임종|주주|임원|종업원|대표이사|특수관계|대주주|관계회사|관계사/;
const UNIT_RE = /단위\s*[:：]?\s*(백만원|천원|만원|억원|원)/;

/** docs: readCorpus 결과. 표 형식(csv/xlsx)만 재무제표로 읽는다. */
function readStatements(docs) {
  const values = {};
  const unmapped = [], ambiguous = [], warnings = [], approx = [];
  const units = new Set();
  const lines = []; // 모든 행(당기·전기 금액이 있는 것) — 증감 분해용
  const debt = []; // 재무상태표의 차입금·사채 행(회사별 계정 이름이 달라 표준 계정으로 묶지 않고 사실 확인용으로만 모은다)
  let tables = 0;
  for (const d of docs) {
    for (const t of d.tables) {
      // 합계잔액시산표는 차변·대변 누계 표라 당기·전기 재무제표가 아니다. 읽으면 누계 금액이 재무 항목으로 섞여 비율이 전부 틀어진다.
      const head = t.rows.slice(0, 8).map((r) => r.join(' ')).join(' ').replace(/\s+/g, '');
      if (/시산표|합계잔액/.test(head) || (/차변/.test(head) && /대변/.test(head))) { warnings.push(`${t.sheet}: 시산표(차변·대변 누계표)는 재무제표가 아니라 제외했습니다. 재무상태표·손익계산서를 입력하세요.`); continue; }
      let unit = 'unknown';
      for (const r of t.rows.slice(0, 8)) for (const c of r) { const m = UNIT_RE.exec(String(c)); if (m) unit = m[1]; }
      // 당기/전기 머리글 열 찾기. "제 2(당)기 2025년 1월 1일부터…" 같은 제목 줄(연·월이 들어 있는 긴 문장)은 머리글이 아니므로 제외한다.
      // 제목 줄을 머리글로 오인하면 당기 자리에 전기 금액이 들어가 결과가 조용히 틀린다(실제 결산서에서 발생).
      const isHead = (c, re) => { const x = String(c); return re.test(x) && !/\d{4}\s*년|\d+\s*월|부터|까지/.test(x) && x.replace(/\s+/g, '').length <= 14; };
      let ci = -1, pi = -1;
      for (const r of t.rows.slice(0, 10)) {
        let c1 = -1, p1 = -1;
        r.forEach((c, i) => {
          if (c1 < 0 && isHead(c, /(당\s*기|\(\s*당\s*\))/)) c1 = i;
          if (p1 < 0 && isHead(c, /(전\s*기|\(\s*전\s*\))/)) p1 = i;
        });
        if (c1 >= 0 && p1 >= 0 && c1 !== p1) { ci = c1; pi = p1; break; }
      }
      let used = 0;
      const tblDebt = [];
      for (const r of t.rows) {
        const li = r.findIndex((c) => String(c).trim() !== '' && parseNum(c) === null);
        if (li < 0) continue;
        const label = String(r[li]).trim();
        let cur, prior;
        if (ci >= 0 && pi >= 0) {
          // 머리글 셀이 병합되어 있으면 실제 금액은 머리글 열의 바로 오른쪽에 있다. 당기 창 = [ci, pi), 전기 창 = [pi, 끝).
          // 한 창에 숫자가 여러 개면(세부 금액 + 합계) 가장 오른쪽 값이 합계 열이다.
          const lastNum = (from, to) => { const xs = r.slice(from, to).map(parseNum).filter((x) => x !== null); return xs.length ? xs[xs.length - 1] : null; };
          if (pi > ci) { cur = lastNum(ci, pi); prior = lastNum(pi, r.length); }
          else { cur = lastNum(ci, r.length); prior = lastNum(pi, ci); } // 전기가 왼쪽인 표
        }
        else { const nums = r.slice(li + 1).map(parseNum).filter((x) => x !== null); cur = nums[0] ?? null; prior = nums[1] ?? null; }
        if (cur === null) continue;
        used++;
        lines.push({ label: label.replace(/(?<=[가-힣])\s+(?=[가-힣])/g, '').replace(/\s+/g, ' ').trim(), key: normLabel(label), roman: /^\s*[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*[.)]/u.test(label), cur, prior, sheet: t.sheet, order: lines.length });
        if (DEBT_RE.test(label.replace(/\s+/g, '')) && !/총계|합계|이자|충당|비용|수익/.test(label.replace(/\s+/g, ''))) tblDebt.push({ label: label.replace(/\s+/g, ' ').trim(), cur, prior, related: RELATED_RE.test(label.replace(/[\s.·,/]+/g, '')) });
        const hit = LOOKUP.get(normLabel(label));
        if (!hit) { unmapped.push({ label, cur, sheet: t.sheet }); continue; }
        const rec = { std: hit.std, label, cur, prior, unit, sheet: t.sheet, approx: hit.approx };
        if (hit.approx) approx.push(rec);
        if (values[hit.std]) {
          if (values[hit.std].cur !== cur) ambiguous.push({ std: hit.std, kept: values[hit.std], other: rec });
          continue;
        }
        values[hit.std] = rec;
      }
      if (used) { tables++; units.add(unit); }
      if (tblDebt.length && values.자산총계 && values.자산총계.sheet === t.sheet) debt.push(...tblDebt.map((x) => ({ ...x, sheet: t.sheet })));
    }
  }
  if (!tables) warnings.push('재무제표로 읽을 수 있는 표(csv/xlsx)가 없습니다. PDF는 표 추출 오류 위험이 커서 지원하지 않습니다 — 엑셀로 변환해 입력하세요.');
  return { values, unmapped, ambiguous, approx, units: [...units], warnings, debt, lines };
}

module.exports = { readStatements, parseNum, ACCOUNTS, normLabel };

};
defs["finance/ratios"] = function (module, exports, require) {
'use strict';

/** 비율 정의. better: 'high'|'low'. need: 필요한 표준 계정. avg: 기초·기말 평균 대상 계정. */
const DEFS = [
  { name: '매출채권회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '매출채권'], avg: '매출채권', f: (v) => v.매출액 / v.매출채권, formula: '매출액 ÷ 매출채권' },
  { name: '재고자산회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '재고자산'], avg: '재고자산', f: (v) => v.매출액 / v.재고자산, formula: '매출액 ÷ 재고자산' },
  { name: '총자산회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '자산총계'], avg: '자산총계', f: (v) => v.매출액 / v.자산총계, formula: '매출액 ÷ 자산총계' },
  { name: '부채비율', category: '안정성', unit: '%', better: 'low', need: ['부채총계', '자본총계'], f: (v) => (v.부채총계 / v.자본총계) * 100, formula: '부채총계 ÷ 자본총계 × 100', positive: ['자본총계'] },
  { name: '유동비율', category: '유동성', unit: '%', better: 'high', need: ['유동자산', '유동부채'], f: (v) => (v.유동자산 / v.유동부채) * 100, formula: '유동자산 ÷ 유동부채 × 100' },
  { name: '당좌비율', category: '유동성', unit: '%', better: 'high', need: ['유동자산', '재고자산', '유동부채'], f: (v) => ((v.유동자산 - v.재고자산) / v.유동부채) * 100, formula: '(유동자산 − 재고자산) ÷ 유동부채 × 100' },
  { name: '자기자본비율', category: '안정성', unit: '%', better: 'high', need: ['자본총계', '자산총계'], f: (v) => (v.자본총계 / v.자산총계) * 100, formula: '자본총계 ÷ 자산총계 × 100' },
  { name: '매출액영업이익률', category: '수익성', unit: '%', better: 'high', need: ['영업이익', '매출액'], f: (v) => (v.영업이익 / v.매출액) * 100, formula: '영업이익 ÷ 매출액 × 100' },
  { name: '매출액순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '매출액'], f: (v) => (v.당기순이익 / v.매출액) * 100, formula: '당기순이익 ÷ 매출액 × 100' },
  { name: '총자산순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '자산총계'], avg: '자산총계', f: (v) => (v.당기순이익 / v.자산총계) * 100, formula: '당기순이익 ÷ 자산총계 × 100' },
  { name: '자기자본순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '자본총계'], avg: '자본총계', f: (v) => (v.당기순이익 / v.자본총계) * 100, formula: '당기순이익 ÷ 자본총계 × 100', positive: ['자본총계'] },
  { name: '이자보상배율', category: '안정성', unit: '배', better: 'high', need: ['영업이익', '이자비용'], f: (v) => v.영업이익 / v.이자비용, formula: '영업이익 ÷ 이자비용' },
  { name: '매출액증가율', category: '성장성', unit: '%', better: 'high', need: ['매출액'], growth: '매출액', formula: '(당기 매출액 ÷ 전기 매출액 − 1) × 100' },
  // 기업진단 교재(재무비율분석)에 있으나 한국은행 기준표에는 아직 넣지 못한 비율. 기준값이 없으면 '기준없음'으로 표시하고 판정하지 않는다.
  { name: '비유동장기적합률', category: '안정성', unit: '%', better: 'low', twoSided: true, need: ['비유동자산', '비유동부채', '자본총계'], f: (v) => (v.비유동자산 / (v.자본총계 + v.비유동부채)) * 100, formula: '비유동자산 ÷ (자본총계 + 비유동부채) × 100', positive: ['자본총계'], reference: '교재 재무비율분석(100% 수준이 적정, 너무 높거나 낮으면 불량)' },
  { name: '현금비율', category: '유동성', unit: '%', better: 'high', need: ['현금및현금성자산', '유동부채'], f: (v) => (v.현금및현금성자산 / v.유동부채) * 100, formula: '현금 및 현금성자산 ÷ 유동부채 × 100', reference: '교재 재무비율분석(초단기 채무지급능력)' },
  { name: '총자산증가율', category: '성장성', unit: '%', better: 'high', need: ['자산총계'], growth: '자산총계', formula: '(당기말 총자산 ÷ 전기말 총자산 − 1) × 100', reference: '교재 재무비율분석' },
];

const r2 = (x) => Math.round(x * 100) / 100;

/** 계산 전 무결성 점검. error가 있으면 비율을 신뢰할 수 없으므로 호출 측이 경고를 최상단에 둔다. */
function integrity(values, units) {
  const issues = [];
  const v = (k) => values[k]?.cur;
  if (units.length > 1) issues.push({ severity: 'error', message: `표마다 단위가 다릅니다 (${units.join(', ')}). 대차대조표와 손익계산서의 단위를 맞추세요. 단위가 다르면 회전율·이자보상배율 등이 틀립니다.` });
  if (units.includes('unknown')) issues.push({ severity: 'warn', message: '표에서 "단위: 천원" 같은 표기를 찾지 못했습니다. 모든 표의 단위가 같은지 직접 확인하세요.' });
  if ([v('자산총계'), v('부채총계'), v('자본총계')].every((x) => x !== undefined)) {
    const diff = Math.abs(v('자산총계') - (v('부채총계') + v('자본총계')));
    if (diff / Math.abs(v('자산총계')) > 0.005) issues.push({ severity: 'error', message: `자산총계(${v('자산총계')})가 부채총계+자본총계(${v('부채총계') + v('자본총계')})와 ${(100 * diff / Math.abs(v('자산총계'))).toFixed(1)}% 차이 납니다. 계정 매핑 오류나 누락 행일 가능성이 큽니다.` });
  }
  if (v('유동자산') !== undefined && v('자산총계') !== undefined && v('유동자산') > v('자산총계')) issues.push({ severity: 'error', message: '유동자산이 자산총계보다 큽니다.' });
  if (v('유동부채') !== undefined && v('부채총계') !== undefined && v('유동부채') > v('부채총계')) issues.push({ severity: 'error', message: '유동부채가 부채총계보다 큽니다.' });
  if (v('매출액') !== undefined && v('매출액') <= 0) issues.push({ severity: 'warn', message: '매출액이 0 이하입니다. 회전율·이익률은 의미가 없습니다.' });
  return issues;
}

/** method: 'avg'(기초·기말 평균, 전기가 있을 때) | 'end'(기말). 사용한 방법을 결과에 기록한다. */
function compute(values, method = 'avg') {
  const out = [];
  for (const d of DEFS) {
    const missing = d.need.filter((k) => values[k] === undefined);
    if (missing.length) { out.push({ ...d, value: null, skipped: `필요 계정 없음: ${missing.join(', ')}` }); continue; }
    if (d.growth) {
      const x = values[d.growth];
      if (x.prior === null || x.prior === 0) out.push({ ...d, value: null, skipped: `전기 ${d.growth} 없음` });
      else out.push({ ...d, value: r2((x.cur / x.prior - 1) * 100), basis: '당기/전기' });
      continue;
    }
    const cur = Object.fromEntries(d.need.map((k) => [k, values[k].cur]));
    let basis = '기말';
    if (d.avg && method === 'avg' && values[d.avg].prior !== null) { cur[d.avg] = (values[d.avg].cur + values[d.avg].prior) / 2; basis = `${d.avg} 기초·기말 평균`; }
    const bad = (d.positive || []).find((k) => cur[k] <= 0);
    const denomKey = d.need[d.need.length - 1];
    if (bad) { out.push({ ...d, value: null, skipped: `${bad}이(가) 0 이하(자본잠식 가능)라 비율이 무의미합니다` }); continue; }
    if (cur[denomKey] === 0) { out.push({ ...d, value: null, skipped: `${denomKey}이(가) 0` }); continue; }
    out.push({ ...d, value: r2(d.f(cur)), basis });
  }
  return out;
}

module.exports = { compute, integrity, DEFS };

};
defs["finance/benchmark"] = function (module, exports, require) {
'use strict';
const fs = require('fs');
const path = require('path');
const { parseCsv, readXlsxSheets } = require('../adapters/table');
const { normKey } = require('../util');

const COLS = { industry: ['업종', 'industry'], size: ['규모', '규모구분', 'size'], metric: ['지표', '비율', 'metric'], value: ['평균', '값', 'value', 'mean'], median: ['중앙값', 'median'], year: ['기준연도', '연도', 'year'], source: ['출처', 'source'], formula: ['산식', 'formula'] };

async function loadBenchmark(file) {
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  const rows = ext === '.xlsx' ? (await readXlsxSheets(buf))[0].rows : parseCsv(buf.toString('utf8'));
  return parseBenchmarkRows(rows);
}

/** 표 행(머리글 포함) → 기준 데이터. 브라우저 번들에서도 쓴다. */
function parseBenchmarkRows(rows) {
  const head = rows[0].map(normKey);
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, al]) => [k, head.findIndex((h) => al.map(normKey).includes(h))]));
  for (const k of ['industry', 'size', 'metric', 'value']) if (idx[k] < 0) throw new Error(`기준표에 '${COLS[k][0]}' 열이 없습니다 (열: ${rows[0].join(', ')})`);
  const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const data = rows.slice(1).filter((r) => get(r, 'metric')).map((r) => ({
    industry: get(r, 'industry'), size: get(r, 'size'), metric: get(r, 'metric'),
    value: get(r, 'value') ? Number(get(r, 'value').replace(/,/g, '')) : NaN, median: get(r, 'median') ? Number(get(r, 'median').replace(/,/g, '')) : null,
    year: get(r, 'year'), source: get(r, 'source'), formula: get(r, 'formula'),
  })).filter((r) => Number.isFinite(r.value) || Number.isFinite(r.median));
  if (!data.length) throw new Error('기준표에 숫자 값이 있는 행이 없습니다.');
  return data;
}

/** 비교에 쓸 통계량 선택. 평균은 일부 대기업에 좌우되므로 중앙값을 고를 수 있다. 해당 통계량이 없는 행은 제외된다. */
function byStat(data, stat = 'mean') {
  const rows = stat === 'median'
    ? data.filter((d) => Number.isFinite(d.median)).map((d) => ({ ...d, value: d.median, source: `${d.source} [중앙값 기준]` }))
    : data.filter((d) => Number.isFinite(d.value));
  if (!rows.length) throw new Error(`기준표에 ${stat === 'median' ? '중앙값' : '평균'} 값이 있는 행이 없습니다.`);
  return rows;
}

function select(data, industry, size) {
  const combos = [...new Set(data.map((d) => `${d.industry} / ${d.size}`))];
  const pick = industry || size ? data.filter((d) => (!industry || normKey(d.industry) === normKey(industry)) && (!size || normKey(d.size) === normKey(size))) : (combos.length === 1 ? data : null);
  if (!pick || !pick.length) throw new Error(`기준표에서 업종/규모를 특정하지 못했습니다. --industry, --size로 지정하세요. 가능한 조합: ${combos.join(' | ')}`);
  const sel = new Set(pick.map((d) => `${d.industry} / ${d.size}`));
  if (sel.size > 1) throw new Error(`여러 조합이 걸렸습니다. 더 구체적으로 지정하세요: ${[...sel].join(' | ')}`);
  return pick;
}

const TH = { similar: 0.1, caution: 0.3 }; // 기준 대비 상대 차이

function status(better, v, b) {
  if (b === 0) return { status: '판단불가', rel: null };
  const rel = better === 'high' ? (v - b) / Math.abs(b) : (b - v) / Math.abs(b); // +면 기준보다 유리
  const s = rel >= TH.similar ? '유리' : rel > -TH.similar ? '유사' : rel > -TH.caution ? '주의' : '미흡';
  return { status: s, rel: Math.round(rel * 1000) / 10 };
}

const HYP = {
  매출채권회전율: ['매출채권 회수가 느리거나 장기 미회수 채권이 쌓여 있을 가능성', '거래처별 채권 연령 분석(aging), 대손충당금 설정률, 최근 12개월 회수 기간 추이'],
  재고자산회전율: ['과잉·장기 재고 또는 진부화 재고가 있을 가능성', '품목별 재고 연령, 장기 미출고 품목, 평가손실 설정 여부'],
  총자산회전율: ['매출에 기여하지 못하는 유휴·과다 투자 자산이 있을 가능성', '자산별 가동률과 매출 기여도, 최근 투자 자산의 활용 현황'],
  부채비율: ['차입 의존도가 높아 재무 안정성이 취약할 가능성', '차입금 만기 구조, 금리, 이자보상배율과 현금흐름으로 상환 여력 확인'],
  유동비율: ['단기 상환 자금이 부족해 유동성 압박이 있을 가능성', '현금흐름표, 향후 6개월 만기 도래 부채와 예상 현금 유입 대조'],
  당좌비율: ['재고를 빼면 단기 상환 여력이 더 작아 즉시 지급 능력이 부족할 가능성', '현금·예금·매출채권 등 당좌자산 구성, 재고 제외 후 유동부채 대비 여력, 단기 자금 계획'],
  총자산순이익률: ['자산 규모에 비해 순이익이 작아 자산 활용 또는 이익 구조가 업종 대비 불리할 가능성', '이익률(영업·순)과 자산회전율 중 어느 쪽이 낮은지(ROA = 이익률 × 회전율 분해)'],
  자기자본순이익률: ['자기자본 대비 수익이 낮거나(이익 구조) 자본 구성이 업종과 다를 가능성', '순이익률·자산회전율·재무 레버리지(자산/자본)로 분해해 낮은 원인 구간 확인'],
  자기자본비율: ['자본 기반이 얇아 외부 충격에 취약할 가능성', '이익잉여금 추이, 증자·배당 이력, 자본 항목 구성'],
  매출액영업이익률: ['원가 구조나 판매가격, 판관비 중 일부가 업종 대비 불리할 가능성', '원가·판관비 항목별 매출 대비 비중 추이와 주요 제품별 수익성'],
  매출액순이익률: ['영업 외 비용(이자·평가손실 등)이 순이익을 깎고 있을 가능성', '영업이익률과의 격차 원인(영업외손익, 법인세) 분해'],
  이자보상배율: ['영업이익으로 이자를 감당하는 여력이 낮을 가능성', '이자비용 구성(금리·차입 규모)과 영업이익 변동성'],
  매출액증가율: ['성장 정체 또는 역성장일 가능성', '고객·제품별 매출 추이, 단가 vs 물량 분해'],
};

function compare(ratios, bench) {
  const byMetric = new Map(bench.map((b) => [normKey(b.metric), b]));
  const matched = new Set();
  const rows = ratios.map((r) => {
    const b = byMetric.get(normKey(r.name));
    if (b) matched.add(normKey(r.name));
    if (r.value === null) return { ...r, benchmark: null, status: '계산불가' }; // 계산 못 한 비율은 기준과 비교하지 않는다(표시도 하지 않음)
    if (!b) return { ...r, benchmark: null, status: '기준없음' };
    if (r.twoSided) return { ...r, benchmark: b, status: '해석필요', rel: null }; // 너무 높아도 낮아도 불량(100% 부근이 적정)이라 한쪽 방향 판정을 하지 않는다
    return { ...r, benchmark: b, ...status(r.better, r.value, b.value), unstable: r.unit === '%' && Math.abs(b.value) < 1 };
  });
  const unusedMetrics = bench.filter((b) => !matched.has(normKey(b.metric))).map((b) => b.metric);
  const hypotheses = rows.filter((r) => r.status === '주의' || r.status === '미흡').map((r) => ({
    metric: r.name, status: r.status, hypothesis: (HYP[r.name] || ['기준 대비 벗어난 원인은 별도 확인이 필요합니다', '산식·입력 계정과 업종 특성 확인'])[0], verify: (HYP[r.name] || ['', '산식·입력 계정과 업종 특성 확인'])[1],
    evidence: `${r.name} ${r.value}${r.unit} vs 기준 ${r.benchmark.value}${r.unit} (기준 대비 ${r.rel}%, ${r.basis})`,
  }));
  return { rows, hypotheses, unusedMetrics };
}

module.exports = { loadBenchmark, parseBenchmarkRows, select, compare, byStat };

};
defs["finance/decompose"] = function (module, exports, require) {
'use strict';
/* 손익 증감 분해: 영업이익·순이익이 전기 대비 왜 바뀌었는지를 매출총이익(규모·마진) / 판관비 항목 / 영업외 / 세금으로 나눈다.
   계정 이름(한국 결산서 관행)으로 행을 찾으므로 결과는 사람이 확인해야 한다. 원인이 아니라 "어디서 변했는가"만 보여준다. */
const one = (ls, res) => ls.find((l) => res.some((r) => r.test(l.key)));
const R = {
  rev: [/^매출액$/, /^영업수익$/], cogs: [/^매출원가$/], gp: [/^매출총이익$/, /^매출총손익$/],
  sga: [/^판매비와관리비$/, /^판매비와일반관리비$/, /^판관비$/], op: [/^영업이익$/, /^영업손익$/, /^영업이익손실$/],
  nonIn: [/^영업외수익$/], nonOut: [/^영업외비용$/], pre: [/^법인세비용차감전/, /^법인세차감전/, /^세전이익$/], tax: [/^법인세등$/, /^법인세비용$/],
  ni: [/^당기순이익$/, /^당기순손익$/, /^당기순이익손실$/],
};
const CASH = [/^현금및현금성자산$/, /^현금$/, /^보통예금$/, /^당좌예금$/, /^정기예금$/];
const sign = (x) => (x > 0 ? 1 : x < 0 ? -1 : 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

function decompose(lines, values = {}) {
  const out = { available: false, warnings: [] };
  const sheets = [...new Set(lines.map((l) => l.sheet))];
  const isSheet = sheets.find((s) => { const ls = lines.filter((l) => l.sheet === s); return one(ls, R.op) && one(ls, R.rev) && (one(ls, R.cogs) || one(ls, R.gp)); });
  if (!isSheet) { out.warnings.push('손익계산서(매출·매출원가·영업이익)를 찾지 못해 증감 분해를 하지 않았습니다.'); return out; }
  const ls = lines.filter((l) => l.sheet === isSheet);
  const g = Object.fromEntries(Object.entries(R).map(([k, v]) => [k, one(ls, v)]));
  if (!g.rev || !g.op || g.rev.prior == null || g.op.prior == null) { out.warnings.push('전기 금액이 없어 증감 분해를 하지 않았습니다.'); return out; }
  const cur = (k) => g[k]?.cur ?? 0, pri = (k) => g[k]?.prior ?? 0;
  const gp = g.gp ? { cur: g.gp.cur, prior: g.gp.prior } : { cur: cur('rev') - cur('cogs'), prior: pri('rev') - pri('cogs') };
  const sga = { cur: cur('sga'), prior: pri('sga') };
  out.available = true; out.sheet = isSheet;
  const dOp = cur('op') - pri('op');
  const gpm = { cur: gp.cur / cur('rev'), prior: gp.prior / pri('rev') };
  // 매출총이익 변화 = 매출 규모 효과(전기 마진 유지) + 마진 효과(당기 매출 기준)
  const volume = (cur('rev') - pri('rev')) * gpm.prior, margin = cur('rev') * (gpm.cur - gpm.prior);
  out.summary = { revenue: { cur: cur('rev'), prior: pri('rev'), changePct: pct(cur('rev') - pri('rev'), pri('rev')) }, grossMargin: { cur: Math.round(gpm.cur * 1000) / 10, prior: Math.round(gpm.prior * 1000) / 10 },
    sgaRatio: { cur: Math.round((sga.cur / cur('rev')) * 1000) / 10, prior: Math.round((sga.prior / pri('rev')) * 1000) / 10 }, opMargin: { cur: Math.round((cur('op') / cur('rev')) * 1000) / 10, prior: Math.round((pri('op') / pri('rev')) * 1000) / 10 } };
  const bridge = [
    { name: '매출 규모 변화(전기 마진 유지 가정)', delta: Math.round(volume) },
    { name: '매출총이익률 변화(마진 효과)', delta: Math.round(margin) },
    { name: '판관비 변화', delta: -(sga.cur - sga.prior) },
  ];
  const sumOp = bridge.reduce((a, b) => a + b.delta, 0);
  if (Math.abs(sumOp - dOp) > Math.max(2, Math.abs(dOp) * 0.001)) out.warnings.push(`영업이익 분해 합계(${sumOp})가 보고된 영업이익 변화(${dOp})와 다릅니다. 판관비·매출원가 행 인식을 확인하세요.`);
  out.operating = { cur: cur('op'), prior: pri('op'), delta: dOp, bridge: bridge.map((b) => ({ ...b, shareOfChangePct: dOp ? pct(b.delta, dOp) : null })) };
  const below = [];
  if (g.nonIn) below.push({ name: '영업외수익 변화', delta: cur('nonIn') - pri('nonIn') });
  if (g.nonOut) below.push({ name: '영업외비용 변화', delta: -(cur('nonOut') - pri('nonOut')) });
  if (g.tax) below.push({ name: '법인세 변화', delta: -(cur('tax') - pri('tax')) });
  if (g.ni) {
    const dNi = cur('ni') - pri('ni'), sum = dOp + below.reduce((a, b) => a + b.delta, 0);
    out.net = { cur: cur('ni'), prior: pri('ni'), delta: dNi, steps: [{ name: '영업이익 변화', delta: dOp }, ...below], unexplained: dNi - sum };
    if (Math.abs(dNi - sum) > Math.max(2, Math.abs(dNi) * 0.001)) out.warnings.push(`순이익 변화 ${dNi} 중 ${dNi - sum}은 인식한 행으로 설명되지 않습니다(영업외·세금 행 확인).`);
    // 순이익의 질: 영업외 순이익이 세전이익에서 차지하는 비중
    if (g.pre && cur('pre') > 0) { const non = cur('nonIn') - cur('nonOut'); out.quality = { nonOperatingNet: non, shareOfPretaxPct: pct(non, cur('pre')) }; }
  }
  // 판관비 항목: 판관비 행 뒤 ~ 영업이익 행 앞의 세부 행 (번호 없는 행)
  if (g.sga && g.op && g.sga.order < g.op.order) {
    const kids = ls.filter((l) => l.order > g.sga.order && l.order < g.op.order && !l.roman && l.prior != null);
    const dS = sga.cur - sga.prior;
    out.sgaItems = kids.map((l) => ({ label: l.label, cur: l.cur, prior: l.prior, delta: l.cur - l.prior, changePct: l.prior ? pct(l.cur - l.prior, l.prior) : null, isNew: l.prior === 0 && l.cur > 0,
      shareOfSgaChangePct: dS ? pct(l.cur - l.prior, dS) : null, shareOfOpChangePct: dOp ? pct(-(l.cur - l.prior), dOp) : null }))
      .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }
  // 제조원가명세서 항목(세부 행)의 매출 대비 비중 변화
  const ms = sheets.find((s) => s !== isSheet && lines.some((l) => l.sheet === s && /^당기총제조비용$/.test(l.key)));
  if (ms) {
    const ml = lines.filter((l) => l.sheet === ms), total = one(ml, [/^당기총제조비용$/]);
    const skip = /합계|총제조|재고|대체|제품제조원가|^원재료비$|^노무비$|^경비$/;
    out.mfgItems = ml.filter((l) => !l.roman && l.prior != null && !skip.test(l.key)).map((l) => ({ label: l.label, cur: l.cur, prior: l.prior, delta: l.cur - l.prior, changePct: l.prior ? pct(l.cur - l.prior, l.prior) : null,
      ofRevenuePct: { cur: pct(l.cur, cur('rev')), prior: pct(l.prior, pri('rev')) }, ofMfgCostPct: total ? { cur: pct(l.cur, total.cur), prior: pct(l.prior, total.prior) } : null }))
      .filter((x) => x.cur || x.prior).sort((a, b) => Math.abs(b.ofRevenuePct.cur - b.ofRevenuePct.prior) - Math.abs(a.ofRevenuePct.cur - a.ofRevenuePct.prior)).slice(0, 8);
    if (total) out.mfgTotal = { cur: total.cur, prior: total.prior, changePct: pct(total.cur - total.prior, total.prior) };
  }
  // 재무상태표: 큰 변동 계정, 현금·유동부채 급변
  const bsSheet = sheets.find((s) => lines.some((l) => l.sheet === s && /^자산총계$/.test(l.key)));
  if (bsSheet) {
    const bl = lines.filter((l) => l.sheet === bsSheet && l.prior != null), ta = one(bl, [/^자산총계$/]);
    const big = bl.filter((l) => !l.roman && !/총계$/.test(l.key) && ta && l.prior > 0 && Math.abs(l.cur - l.prior) / l.prior >= 0.5 && Math.abs(l.cur - l.prior) >= ta.cur * 0.03)
      .map((l) => ({ label: l.label, cur: l.cur, prior: l.prior, delta: l.cur - l.prior, changePct: pct(l.cur - l.prior, l.prior) })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const cash = bl.filter((l) => CASH.some((r) => r.test(l.key)));
    const cc = cash.reduce((a, l) => a + l.cur, 0), cp = cash.reduce((a, l) => a + l.prior, 0);
    const cl = one(bl, [/^유동부채$/]);
    out.balance = { bigMovers: big, cash: cash.length ? { cur: cc, prior: cp, changePct: pct(cc - cp, cp), ofCurrentLiabilitiesPct: cl && cl.cur ? pct(cc, cl.cur) : null } : null,
      currentLiabilities: cl ? { cur: cl.cur, prior: cl.prior, changePct: pct(cl.cur - cl.prior, cl.prior) } : null };
    const f = [];
    if (out.balance.cash && out.balance.cash.changePct !== null && out.balance.cash.changePct <= -50) f.push(`현금성 자산이 ${-out.balance.cash.changePct}% 감소했습니다.`);
    if (out.balance.cash && out.balance.cash.ofCurrentLiabilitiesPct !== null && out.balance.cash.ofCurrentLiabilitiesPct < 20) f.push(`현금성 자산이 유동부채의 ${out.balance.cash.ofCurrentLiabilitiesPct}%에 그칩니다.`);
    if (cl && cl.prior && (cl.cur - cl.prior) / cl.prior <= -0.5) f.push(`유동부채가 ${-pct(cl.cur - cl.prior, cl.prior)}% 감소했습니다. 상환인지 장기 재분류인지 확인하지 않으면 유동비율 개선을 지속 가능한 것으로 볼 수 없습니다.`);
    out.balance.flags = f;
  }
  const z = lines.find((l) => /기초/.test(l.key) && l.prior === 0);
  if (z) out.warnings.push('전기 기초 잔액이 0인 행이 있습니다. 설립 초기 연도라면 전기와의 비교가 정상적인 증감이 아닐 수 있습니다.');
  return out;
}

const n = (x) => (x === null || x === undefined ? '-' : Number(x).toLocaleString('ko-KR'));
const sg = (x) => (x > 0 ? '+' : '') + n(x);
function toMarkdown(d) {
  if (!d || !d.available) return d && d.warnings.length ? ['## 손익 증감 분해', ...d.warnings.map((w) => `- ⚠ ${w}`), ''].join('\n') : '';
  const L = ['## 손익 증감 분해 (전기 대비)', '> 계정 이름으로 찾은 행으로 계산한 "어디서 변했는가"입니다. 원인은 확정이 아니며 사람이 확인하세요.', ''];
  d.warnings.forEach((w) => L.push(`- ⚠ ${w}`));
  const s = d.summary;
  L.push(`- 매출 ${n(s.revenue.prior)} → ${n(s.revenue.cur)} (${s.revenue.changePct}%), 매출총이익률 ${s.grossMargin.prior}% → ${s.grossMargin.cur}%, 판관비율 ${s.sgaRatio.prior}% → ${s.sgaRatio.cur}%, 영업이익률 ${s.opMargin.prior}% → ${s.opMargin.cur}%`);
  L.push('', `### 영업이익 ${n(d.operating.prior)} → ${n(d.operating.cur)} (${sg(d.operating.delta)})`);
  d.operating.bridge.forEach((b) => L.push(`- ${b.name}: ${sg(b.delta)}${b.shareOfChangePct !== null ? ` (변화의 ${b.shareOfChangePct}%)` : ''}`));
  if (d.net) { L.push('', `### 당기순이익 ${n(d.net.prior)} → ${n(d.net.cur)} (${sg(d.net.delta)})`); d.net.steps.forEach((b) => L.push(`- ${b.name}: ${sg(b.delta)}`)); if (d.quality) L.push(d.quality.nonOperatingNet > 0 ? `- 영업외 순이익 ${n(d.quality.nonOperatingNet)}이 세전이익의 ${d.quality.shareOfPretaxPct}% — 본업 이익이 아니므로 일회성 여부 확인` : `- 영업외 순손익은 ${n(d.quality.nonOperatingNet)}(이자비용 등 포함)으로 순이익을 부풀리지 않음`); }
  if (d.sgaItems && d.sgaItems.length) { L.push('', '### 판관비 항목 (변동 큰 순)'); d.sgaItems.slice(0, 8).forEach((x) => L.push(`- ${x.label}: ${n(x.prior)} → ${n(x.cur)} (${sg(x.delta)}${x.changePct !== null ? `, ${x.changePct}%` : x.isNew ? ', 신규' : ''}) — 판관비 증가의 ${x.shareOfSgaChangePct ?? '-'}%, 영업이익 변화의 ${x.shareOfOpChangePct ?? '-'}%`)); }
  if (d.mfgItems && d.mfgItems.length) { L.push('', '### 제조원가 항목 (매출 대비 비중 변화 큰 순)'); d.mfgItems.forEach((x) => L.push(`- ${x.label}: 매출 대비 ${x.ofRevenuePct.prior}% → ${x.ofRevenuePct.cur}% (${sg(x.delta)}${x.changePct !== null ? `, ${x.changePct}%` : ''})`)); }
  if (d.balance) {
    L.push('', '### 재무상태표 급변');
    if (d.balance.cash) L.push(`- 현금성 자산 ${n(d.balance.cash.prior)} → ${n(d.balance.cash.cur)} (${d.balance.cash.changePct}%)${d.balance.cash.ofCurrentLiabilitiesPct !== null ? `, 유동부채 대비 ${d.balance.cash.ofCurrentLiabilitiesPct}%` : ''}`);
    d.balance.bigMovers.slice(0, 8).forEach((x) => L.push(`- ${x.label}: ${n(x.prior)} → ${n(x.cur)} (${x.changePct}%)`));
    d.balance.flags.forEach((f) => L.push(`- ⚠ ${f}`));
  }
  return L.join('\n') + '\n';
}
module.exports = { decompose, toMarkdown, CASH, SGA: [/^판매비와관리비$/, /^판매비와일반관리비$/, /^판관비$/] };

};
defs["finance/index"] = function (module, exports, require) {
'use strict';
const { readStatements } = require('./statements');
const { compute, integrity } = require('./ratios');
const { select, compare, byStat } = require('./benchmark');
const D = require('./decompose');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NOTICE = '이 결과는 제공된 재무제표와 기준표만으로 계산한 참고 자료이며 공식 평가·감정·회계감사가 아닙니다. 외부에 제출할 때는 입력 자료, 기준표 출처·기준연도, 산식과 계산 기준(기말/평균)을 함께 밝히고, 제출처의 요건에 맞는 자격 있는 기관의 확인이 필요한지 먼저 확인하세요. "가설"로 표시된 항목은 원인이 확정된 것이 아니라 검증 대상입니다.';

/** 부채 구성 사실: 차입금 합계·특수관계자 차입 비중·암묵 이자율. 계정 이름으로 찾은 값이라 사람이 확인해야 한다. */
function debtFacts(st, ratios) {
  if (!st.debt.length || !st.values.부채총계) return null;
  const sum = (k, f = () => true) => st.debt.filter(f).reduce((a, x) => a + (x[k] || 0), 0);
  const cur = sum('cur'), prior = sum('prior'), rel = sum('cur', (x) => x.related);
  const liab = st.values.부채총계.cur;
  if (!(cur > 0) || !(liab > 0)) return null;
  const avg = st.debt.some((x) => x.prior !== null) && prior > 0 ? (cur + prior) / 2 : cur;
  const int = st.values.이자비용 ? st.values.이자비용.cur : null;
  return { borrowings: cur, shareOfLiabilities: Math.round((cur / liab) * 1000) / 10, related: rel, relatedShareOfBorrowings: Math.round((rel / cur) * 1000) / 10,
    impliedRatePct: int !== null ? Math.round((int / avg) * 1000) / 10 : null, rows: st.debt.map((x) => `${x.label}: ${x.cur}${x.related ? ' (주주·임원 등 표기)' : ''}`) };
}

function run(docs, bench, { industry, size, method = 'avg', stat = 'mean' } = {}) {
  const st = readStatements(docs);
  const checks = integrity(st.values, st.units);
  const blocked = checks.some((c) => c.severity === 'error') || !Object.keys(st.values).length;
  const sel = select(byStat(bench, stat), industry, size);
  const warnings = [...st.warnings];
  if (stat === 'median') { const only = [...new Set(bench.filter((d) => !Number.isFinite(d.median)).map((d) => d.metric))]; if (only.length) warnings.push(`중앙값이 없는 지표는 비교에서 제외했습니다(평균만 있음): ${only.join(', ')}. 평균 비교는 --stat mean.`); }
  if (sel.some((b) => /예시/.test(b.source))) warnings.push('⚠ 기준표 값이 "예시값(실제 통계 아님)"입니다. 이 결과를 실제 판단이나 제출에 쓰지 마세요.');
  const ratios = compute(st.values, method);
  const cmp = blocked ? { rows: ratios.map((r) => ({ ...r, benchmark: null, status: '검증필요' })), hypotheses: [], unusedMetrics: [] } : compare(ratios, sel);
  const years = [...new Set(sel.map((b) => b.year).filter(Boolean))];
  return {
    generatedAt: new Date().toISOString(), notice: NOTICE, blocked, warnings, integrity: checks,
    benchmark: { stat, industry: sel[0].industry, size: sel[0].size, years, sources: [...new Set(sel.map((b) => b.source).filter(Boolean))] },
    method, units: st.units,
    mapping: Object.values(st.values).map((v) => ({ std: v.std, label: v.label, cur: v.cur, prior: v.prior, sheet: v.sheet, approx: v.approx })),
    approx: st.approx.map((a) => `"${a.label}"을(를) ${a.std}로 간주했습니다 (기타채권 포함 가능 — 기준 산식과 다를 수 있음)`),
    ambiguous: st.ambiguous.map((a) => `${a.std}: "${a.kept.label}"(${a.kept.cur})을 사용했고 "${a.other.label}"(${a.other.cur})은 무시했습니다`),
    unmapped: st.unmapped.map((u) => `${u.sheet}: ${u.label} (${u.cur})`),
    ratios: cmp.rows.map((r) => ({ name: r.name, formula: r.formula, basis: r.basis, unit: r.unit, value: r.value, skipped: r.skipped, status: r.status, rel: r.rel, unstable: r.unstable, benchmark: r.benchmark && { value: r.benchmark.value, year: r.benchmark.year, source: r.benchmark.source, formula: r.benchmark.formula } })),
    debt: debtFacts(st, ratios),
    decomposition: blocked ? null : D.decompose(st.lines, st.values),
    hypotheses: cmp.hypotheses, unusedBenchmarkMetrics: cmp.unusedMetrics,
  };
}

function toMarkdown(r) {
  const L = ['# 재무제표 비율 진단 (기준표 비교)', '', `> ${r.notice}`, ''];
  r.warnings.forEach((w) => L.push(`> ${w}`));
  r.integrity.forEach((c) => L.push(`> [${c.severity === 'error' ? '오류' : '경고'}] ${c.message}`));
  if (r.blocked) L.push('', '**입력 검증 오류가 있어 비율 비교와 가설을 생성하지 않았습니다.** 아래 계정 매핑을 확인하고 입력을 고쳐 다시 실행하세요.');
  L.push('', `- 비교 기준: ${r.benchmark.industry} / ${r.benchmark.size}${r.benchmark.stat === 'median' ? ' / 중앙값 기준' : ' / 평균 기준'}${r.benchmark.years.length ? ` / ${r.benchmark.years.join(',')}년` : ''}${r.benchmark.sources.length ? ` / 출처: ${r.benchmark.sources.join(', ')}` : ''}`, `- 계산 기준: ${r.method === 'avg' ? '기초·기말 평균(전기 값이 있을 때), 없으면 기말' : '기말'}`, '', '## 비율');
  for (const x of r.ratios) L.push(`- ${x.name}: ${x.value === null ? `계산 안 함 (${x.skipped || '검증 필요'})` : `${x.value}${x.unit} [${x.basis}]`}${x.benchmark ? ` vs 기준 ${x.benchmark.value}${x.unit} → **${x.status}** (유리한 방향 기준 ${x.rel}%${x.unstable ? ', 기준이 0에 가까워 상대 차이는 참고용' : ''})` : ''}  _산식: ${x.formula}_`);
  if (r.debt) L.push('', '## 부채 구성 (계정 이름으로 찾은 값 — 사람이 확인하세요)', `- 차입금·사채 합계 ${r.debt.borrowings} (부채총계의 ${r.debt.shareOfLiabilities}%)${r.debt.related ? `, 그중 주주·임원 등으로 표기된 항목 ${r.debt.related} (${r.debt.relatedShareOfBorrowings}%)` : ''}${r.debt.impliedRatePct !== null ? `, 이자비용 ÷ 평균 차입금 ≈ ${r.debt.impliedRatePct}%` : ''}`, ...r.debt.rows.map((x) => `  - ${x}`));
  if (r.decomposition) L.push('', D.toMarkdown(r.decomposition));
  L.push('', '## 검증할 가설');
  if (!r.hypotheses.length) L.push('- 없음');
  for (const h of r.hypotheses) L.push(`- [${h.status}] ${h.metric}: ${h.hypothesis}\n  - 근거: ${h.evidence}\n  - 검증: ${h.verify}`);
  if (r.diagnosis) {
    L.push('', '## 원인 가설과 개선 방향 (요약)', `> 기준표 대비 "주의·미흡" 비율에서 끌어낸 후보이며 확정이 아닙니다. 확인 질문·개선 방향 전체는 ${r.diagnosis.file}에 있습니다. ${r.diagnosis.kbNote}`);
    if (!r.diagnosis.top.length) L.push('- 기준 대비 주의·미흡 비율이 없어 원인 후보를 만들지 않았습니다.');
    r.diagnosis.top.forEach((h, i) => L.push(`${i + 1}. [${h.category}] ${h.name} (증거 강도: ${h.strength}) — 근거: ${h.signals.map((s) => s.label || s.metric || s.name).join(', ')}\n   - 먼저 할 일: ${h.directions[0] ? h.directions[0].action : ''}`));
  }
  L.push('', '## 계정 매핑 (사람이 확인하세요)');
  r.mapping.forEach((m) => L.push(`- ${m.label} → ${m.std}: 당기 ${m.cur}${m.prior !== null ? `, 전기 ${m.prior}` : ''}${m.approx ? ' (근사)' : ''}`));
  r.approx.concat(r.ambiguous.map((a) => '중복 후보: ' + a)).forEach((a) => L.push(`- ⚠ ${a}`));
  if (r.unmapped.length) L.push('', `매핑되지 않은 행 ${r.unmapped.length}개 (비율 계산에 쓰이지 않음): ${r.unmapped.slice(0, 15).join('; ')}${r.unmapped.length > 15 ? ' …' : ''}`);
  if (r.unusedBenchmarkMetrics.length) L.push('', `기준표에는 있으나 계산하지 않은 지표: ${r.unusedBenchmarkMetrics.join(', ')}`);
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const SC = { 유리: '#1b7f3b', 유사: '#475569', 주의: '#9a6700', 미흡: '#b3261e', 검증필요: '#b3261e' };
  const rows = r.ratios.map((x) => `<tr><td>${esc(x.name)}<br><small>${esc(x.formula)}</small></td><td>${x.value === null ? `<small>${esc(x.skipped || '검증 필요')}</small>` : `${x.value}${esc(x.unit)}<br><small>${esc(x.basis)}</small>`}</td><td>${x.benchmark ? `${x.benchmark.value}${esc(x.unit)}<br><small>${esc([x.benchmark.year, x.benchmark.source].filter(Boolean).join(' · '))}</small>` : '-'}</td><td>${x.benchmark ? `<b style="color:${SC[x.status]}">${esc(x.status)}</b><br><small>${x.rel}%${x.unstable ? '<br>기준이 0에 가까워 상대 차이는 참고용' : ''}</small>` : `<small>${esc(x.status)}</small>`}</td></tr>`).join('');
  const hyp = r.hypotheses.map((h) => `<tr><td><b style="color:${SC[h.status]}">${esc(h.status)}</b></td><td>${esc(h.metric)}</td><td>${esc(h.hypothesis)}<div class="ev">${esc(h.evidence)}</div></td><td>${esc(h.verify)}</td></tr>`).join('');
  const map = r.mapping.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.std)}${m.approx ? ' <small>(근사)</small>' : ''}</td><td>${m.cur}</td><td>${m.prior ?? ''}</td><td><small>${esc(m.sheet)}</small></td></tr>`).join('');
  const dg = r.diagnosis ? `<h2>원인 가설과 개선 방향 (요약)</h2><div class="note">기준표 대비 "주의·미흡" 비율에서 끌어낸 후보이며 확정이 아닙니다. ${esc(r.diagnosis.kbNote)} 확인 질문·개선 방향 전체: <a href="${esc(r.diagnosis.htmlFile)}">${esc(r.diagnosis.file)}</a></div>${r.diagnosis.top.length ? `<table><tr><th>강도</th><th>원인 후보</th><th>근거 비율</th><th>먼저 할 일</th></tr>${r.diagnosis.top.map((h) => `<tr><td>${esc(h.strength)}</td><td><b>[${esc(h.category)}] ${esc(h.name)}</b><div class="ev">${esc(h.description)}</div></td><td>${esc(h.signals.map((s) => s.label || s.metric || s.name).join(', '))}</td><td>${esc(h.directions[0] ? h.directions[0].action : '')}</td></tr>`).join('')}</table>` : '<p>기준 대비 주의·미흡 비율이 없어 원인 후보를 만들지 않았습니다.</p>'}` : '';
  const notes = [...r.warnings, ...r.integrity.map((c) => `[${c.severity === 'error' ? '오류' : '경고'}] ${c.message}`), ...r.approx, ...r.ambiguous.map((a) => '중복 후보: ' + a)];
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>재무비율 진단</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff;margin-bottom:12px}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.err{background:#fdecea;border-color:#b3261e}.ev{color:#5a6475;font-size:12px;margin-top:4px}small{color:#5a6475}
</style></head><body><main><h1>재무제표 비율 진단 (기준표 비교)</h1><small>${esc(r.generatedAt)} · 기준 ${esc(r.benchmark.industry)} / ${esc(r.benchmark.size)}</small>
<div class="note">${esc(r.notice)}</div>${notes.map((n) => `<div class="note${/오류|예시값/.test(n) ? ' err' : ''}">${esc(n)}</div>`).join('')}
${r.blocked ? '<div class="note err"><b>입력 검증 오류로 비율 비교와 가설을 생성하지 않았습니다.</b></div>' : ''}
<h2>비율</h2><table><tr><th>지표</th><th>회사</th><th>기준</th><th>판정</th></tr>${rows}</table>
${r.debt ? `<h2>부채 구성 <small>(계정 이름으로 찾은 값 — 사람이 확인하세요)</small></h2><p>차입금·사채 합계 <b>${r.debt.borrowings}</b> (부채총계의 ${r.debt.shareOfLiabilities}%)${r.debt.related ? `, 그중 주주·임원 등으로 표기된 항목 ${r.debt.related} (${r.debt.relatedShareOfBorrowings}%)` : ''}${r.debt.impliedRatePct !== null ? `, 이자비용 ÷ 평균 차입금 ≈ ${r.debt.impliedRatePct}%` : ''}<br><small>${r.debt.rows.map(esc).join(' · ')}</small></p>` : ''}
${r.decomposition ? `<pre style="white-space:pre-wrap;background:#fff;padding:10px">${esc(D.toMarkdown(r.decomposition))}</pre>` : ''}
<h2>검증할 가설 (${r.hypotheses.length}건)</h2>${r.hypotheses.length ? `<table><tr><th>상태</th><th>지표</th><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table>` : '<p>없음</p>'}
${dg}
<h2>계정 매핑 — 사람이 확인하세요</h2><table><tr><th>원본 계정</th><th>표준 계정</th><th>당기</th><th>전기</th><th>위치</th></tr>${map}</table>
${r.unmapped.length ? `<p><small>매핑되지 않은 행 ${r.unmapped.length}개: ${esc(r.unmapped.slice(0, 20).join('; '))}</small></p>` : ''}</main></body></html>`;
}

module.exports = { run, toMarkdown, toHtml };

};
defs["diagnosis/match"] = function (module, exports, require) {
'use strict';
/* 신호 × 지식베이스 → 원인 가설 순위. 확률처럼 보이는 숫자는 내지 않고 강/중/약으로만 표시한다. */

const band = (s) => (s >= 0.8 ? '강' : s >= 0.5 ? '중' : '약');
const combine = (ws) => 1 - ws.reduce((a, w) => a * (1 - Math.min(w, 0.95)), 1);
const fill = (t, target) => String(t).replace(/\{target\}/g, target || '해당 대상');

function matches(trig, s) {
  if (trig.signal === 'hot') return s.type === 'hot' && (trig.dim === '*' || trig.dim === s.dim);
  if (trig.signal === 'defect-type') return s.type === 'defect-type' && (trig.match || []).some((k) => String(s.typeName).includes(k));
  if (trig.signal === 'ratio') return s.type === 'ratio' && trig.metric === s.metric && (!trig.status || trig.status.includes(s.status));
  if (trig.signal === 'pattern') return s.type === 'pattern' && trig.name === s.name;
  if (trig.signal === 'assess') return s.type === 'assess' && trig.item === s.item;
  if (trig.signal === 'gap') return s.type === 'gap' && trig.requirement === s.requirement && (!trig.status || trig.status.includes(s.status));
  return trig.signal === s.type;
}

/** answers: { "<causeId>@<target>" | "<causeId>": { q1: "yes"|"no" } } */
function rank(kb, signals, { answers = {}, gap = null, topN = 6, perTarget = 2 } = {}) {
  const usable = signals.filter((s) => s.type !== 'good');
  const inst = [];
  for (const c of kb.causes) {
    const hit = new Map(); // target -> signals
    const global = [];
    const aux = []; // 다른 종류 대상의 유형 신호: 대상 가설이 이미 있을 때만 보조 증거로 붙음
    const hotDims = c.triggers.filter((t) => t.signal === 'hot');
    for (const s of usable) {
      if (!c.triggers.some((t) => matches(t, s))) continue;
      // 유형 신호는 그 원인이 다루는 요인 종류(설비·공정…)의 대상에만 붙는다(설비 원인이 작업자에 붙는 어색함 방지)
      const foreign = s.type === 'defect-type' && s.target !== null && hotDims.length > 0 && !hotDims.some((t) => t.dim === '*' || t.dim === s.dim);
      if (foreign) aux.push(s);
      else if (s.target === null || s.type === 'diffuse') global.push(s);
      else (hit.get(s.target) || hit.set(s.target, []).get(s.target)).push(s);
    }
    if (hit.size) global.push(...aux);
    if (!hit.size && !global.length) continue;
    // aggregate: 여러 대상의 신호를 한 가설로 합친다(예: 제도 요건 여러 개가 한 원인을 가리킴)
    if (c.aggregate && hit.size) { global.push(...[...hit.values()].flat()); hit.clear(); }
    const groups = hit.size ? [...hit].map(([target, ss]) => ({ target, ss: [...ss, ...global] })) : [{ target: null, ss: global }];
    for (const g of groups) {
      const ans = { ...(answers[c.id] || {}), ...(answers[`${c.id}@${g.target}`] || {}) };
      // 종합 가설은 약한 증거를 여러 개 모았다고 강해지지 않도록 가장 강한 신호 + 소폭 가산으로 계산
      // 설문 신호만으로 이뤄진 종합 원인: 문항이 많이 낮을수록(범위), 더 낮을수록(정도) 강하게. 한 문항만 낮으면 약, 전부 0점이어도 설문만으로는 0.7(중)을 넘지 않는다.
      const assessOnly = c.aggregate && c.triggers.every((t) => t.signal === 'assess');
      const hitItems = assessOnly ? [...new Set(g.ss.filter((s) => s.type === 'assess').map((s) => s.item))] : [];
      let score = assessOnly && hitItems.length ? 0.2 + 0.5 * (hitItems.length / c.triggers.length) * (g.ss.filter((s) => s.type === 'assess').reduce((a, s) => a + s.weight, 0) / hitItems.length / 0.5) : c.aggregate ? Math.min(0.95, Math.max(...g.ss.map((s) => s.weight)) + Math.min(0.15, 0.05 * (g.ss.length - 1))) : combine(g.ss.map((s) => s.weight));
      const qs = c.confirm.map((q) => {
        const a = ans[q.id] ?? null;
        const state = a === null ? 'open' : a === q.supports ? 'supports' : 'contradicts';
        return { id: q.id, q: fill(q.q, g.target), answer: a, state };
      });
      const sup = qs.filter((x) => x.state === 'supports').length, con = qs.filter((x) => x.state === 'contradicts').length;
      score = Math.max(0, Math.min(0.99, score + 0.12 * sup - 0.25 * con));
      const excluded = con > 0 && con >= sup + 1 && con >= Math.ceil(qs.length / 2);
      const reqs = (c.requirements || []).map((id) => {
        const r = gap && gap.results.find((x) => x.req.id === id);
        return { id, title: r ? r.req.title : null, status: r ? r.status : '미점검' };
      });
      inst.push({
        causeId: c.id, category: c.category, name: c.name, description: c.description, target: g.target, score, strength: excluded ? '배제 후보' : band(score),
        signals: g.ss.map((s) => ({ type: s.type, label: s.label, fact: s.fact, note: s.note, status: s.status })), questions: qs,
        openQuestions: qs.filter((x) => x.state === 'open').length,
        directions: c.directions.map((d) => ({ horizon: d.horizon, action: fill(d.action, g.target), metric: fill(d.metric, g.target) })),
        cross: [...(c.cross || []), ...((c.related || []).length ? [`불량 데이터 진단의 원인 후보와 연결: ${c.related.join(', ')} (같은 약점이 불량 데이터에서도 보이면 우선순위를 올려 확인)`] : [])], requirements: reqs, related: c.related || [], source: c.source, status: c.status, excluded,
        weakEvidence: g.ss.every((s) => s.status === 'explained'),
      });
    }
  }
  inst.sort((a, b) => (a.excluded - b.excluded) || (b.score - a.score) || a.causeId.localeCompare(b.causeId) || String(a.target).localeCompare(String(b.target)));
  // 같은 대상에 후보가 몰려 경쟁 가설을 밀어내지 않도록 대상당 최대 perTarget개만 상위에 올린다
  const cnt = new Map(), top = [];
  for (const x of inst.filter((y) => !y.excluded)) {
    if (top.length >= topN) break;
    const k = x.target ?? '';
    if (x.target && (cnt.get(k) || 0) >= perTarget) continue;
    cnt.set(k, (cnt.get(k) || 0) + 1);
    top.push(x);
  }
  return { top, rest: inst.filter((x) => !top.includes(x)), all: inst };
}

module.exports = { rank, band };

};
defs["diagnosis/signals"] = function (module, exports, require) {
'use strict';
/* 기존 분석 결과(quality/flow)를 공통 "신호"로 바꾼다. 신호 = 데이터가 확인한 사실. 원인은 여기서 말하지 않는다. */

const uniq = (a) => [...new Map(a.map((x) => [`${x.dim}\u0000${x.value}`, x])).values()];
const SEP = '분리하려면 다른 요인 조합의 생산 기록(예: 같은 작업자가 다른 설비에서 한 작업)이나 교차 투입 시험이 필요함';
const pct = (x) => `${(x * 100).toFixed(2)}%`;
const W = { hot: 1.0, 'hot-overlap': 0.6, 'hot-explained': 0.25, 'period-out': 0.5, persistent: 0.6, diffuse: 0.6, rework: 0.6, 'process-defect': 0.8 };

function fromQuality(q, { target = null } = {}) {
  const out = [];
  if (!q.ok) return out;
  for (const h of q.hypotheses) {
    if (h.kind === '집중') {
      const ex = uniq(h.explainedBy || []), ov = uniq(h.overlaps || []).filter((o) => !ex.some((e) => e.dim === o.dim && e.value === o.value));
      const explained = ex.length > 0, overlap = ov.length > 0;
      out.push({
        type: 'hot', dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: explained ? W['hot-explained'] : overlap ? W['hot-overlap'] : W.hot,
        status: explained ? 'explained' : overlap ? 'overlap' : 'clear',
        fact: `${h.dim} ${h.value}: 불량률 ${pct(h.rate)} vs 나머지 ${pct(h.restRate)} (${h.rr ? h.rr.toFixed(1) + '배, ' : ''}q=${h.q.toFixed(4)}, ${h.units}개)`,
        note: explained ? `${ex.map((x) => `${x.dim} ${x.value}`).join(', ')}에 딸려 높아 보일 수 있음 — 원인은 그쪽일 가능성` : overlap ? `${ov.map((x) => `${x.dim} ${x.value}`).join(', ')}와 생산이 겹쳐 효과를 분리할 수 없음(경쟁 가설). ${SEP}` : '',
        rate: h.rate, restRate: h.restRate,
      });
    } else if (h.kind === '우수') {
      out.push({ type: 'good', dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: 0, status: uniq(h.overlaps || []).length ? 'overlap' : 'clear',
        fact: `${h.dim} ${h.value}: 불량률 ${pct(h.rate)} vs 나머지 ${pct(h.restRate)} (q=${h.q.toFixed(4)})`, note: uniq(h.overlaps || []).length ? `${uniq(h.overlaps).map((x) => `${x.dim} ${x.value}`).join(', ')}와 겹쳐 있어 이 대상의 효과인지 불확실` : '' });
    }
  }
  const per = q.periods || [];
  const outs = per.filter((p) => p.out);
  if (outs.length) {
    out.push({ type: 'period-out', target: null, weight: W['period-out'], status: 'clear', fact: `관리한계(3σ)를 넘은 기간 ${outs.length}개: ${outs.map((p) => `${p.period}(${pct(p.rate)})`).join(', ')}`, note: '' });
    let run = 0, best = 0;
    for (const p of per) { run = p.out ? run + 1 : 0; best = Math.max(best, run); }
    if (best >= 3) out.push({ type: 'persistent', target: null, weight: W.persistent, status: 'clear', fact: `관리한계 이탈이 ${best}개 기간 연속됨(일시적 변동이 아닌 지속 상태)`, note: '' });
  }
  const hotClear = out.filter((s) => s.type === 'hot' && s.status !== 'explained');
  if (target !== null && q.overall.rate > target && !hotClear.length) {
    out.push({ type: 'diffuse', target: null, weight: W.diffuse, status: 'clear', fact: `전체 불량률 ${pct(q.overall.rate)}가 목표 ${pct(target)}보다 높은데 특정 설비·작업자 등에 집중된 곳이 없음(전반적·시스템 수준 문제 가능성)`, note: '' });
  }
  return out;
}

function fromFlow(f) {
  const out = [];
  if (!f || !f.ok) return out;
  for (const h of f.hypotheses) {
    if (h.kind === '불량집중') out.push({ type: 'process-defect', dim: '공정', value: h.process, target: `공정 ${h.process}`, weight: W['process-defect'], status: 'clear', fact: `공정 ${h.process}: ${h.evidence}`, note: '' });
    else if (h.kind === '재작업') out.push({ type: 'rework', target: h.process, weight: W.rework, status: 'clear', fact: `재작업 ${h.process}: ${h.evidence}`, note: '' });
  }
  return out;
}

/** 불량 유형 신호: 특정 요인에 치우친 유형(대상 연결) + 전체에서 우세한 유형(전체) */
function fromTypes(q) {
  const t = q && q.types;
  if (!t) return [];
  const out = [];
  for (const h of t.hypotheses) {
    if (h.kind === '유형집중') out.push({ type: 'defect-type', typeName: h.type, dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: 0.7, status: 'clear', fact: `${h.dim} ${h.value}: 불량 중 "${h.type}" ${(h.share * 100).toFixed(0)}% vs 나머지 ${(h.restShare * 100).toFixed(0)}% (q=${h.q.toFixed(4)})`, note: '' });
    else if (h.kind === '유형우세') out.push({ type: 'defect-type', typeName: h.type, target: null, weight: 0.5, status: 'clear', fact: `전체 불량의 ${(h.share * 100).toFixed(0)}%가 "${h.type}" 유형`, note: '' });
  }
  return out;
}

/** 재무 비율 판정 → 신호. 유리·유사는 신호를 만들지 않는다. 미흡 > 주의. 복합 패턴도 신호로 낸다. */
// 비율 하나가 기준에 못 미친다는 사실만으로는 원인을 단정할 수 없으므로, 확인 질문 답변 없이는 '강'이 나오지 않게 0.8 미만으로 둔다.
const RW = { 미흡: 0.7, 주의: 0.5 };
function fromFinance(fin) {
  if (!fin || fin.blocked) return [];
  const out = [];
  const by = new Map(fin.ratios.map((r) => [r.name, r]));
  for (const r of fin.ratios) {
    if (!r.benchmark || !['미흡', '주의'].includes(r.status)) continue;
    out.push({ type: 'ratio', metric: r.name, label: r.name, target: r.name, status: r.status, weight: RW[r.status],
      fact: `${r.name}: ${r.value}${r.unit} vs 기준 ${r.benchmark.value}${r.unit} → ${r.status} (유리한 방향 기준 ${r.rel}%)`, note: '' });
  }
  const v = (n) => (by.get(n) && by.get(n).value !== null ? by.get(n).value : null);
  const op = v('매출액영업이익률'), net = v('매출액순이익률'), g = v('매출액증가율');
  if (op !== null && net !== null && op > 0 && net < 0) out.push({ type: 'pattern', name: 'profit-gap', label: '영업이익 흑자·순이익 적자', target: null, weight: 0.7, status: 'clear', fact: `영업이익률 ${op}%인데 순이익률 ${net}% — 영업이익은 흑자이나 순이익은 적자`, note: '' });
  const weakProfit = ['매출액영업이익률', '매출액순이익률'].some((n) => ['미흡', '주의'].includes(by.get(n)?.status) || (v(n) !== null && v(n) <= 0 && n === '매출액순이익률'));
  if (g !== null && g > 0 && weakProfit && by.get('매출액증가율')?.status !== '미흡') out.push({ type: 'pattern', name: 'growth-without-profit', label: '성장 대비 이익 부진', target: null, weight: 0.6, status: 'clear', fact: `매출액증가율 ${g}%이나 이익률은 기준에 못 미치거나 적자 — 성장이 이익으로 이어지지 않음`, note: '' });
  const eq = by.get('자기자본비율');
  if (eq && eq.value !== null && eq.value <= 0) out.push({ type: 'pattern', name: 'capital-erosion', label: '자본잠식', target: null, weight: 0.9, status: 'clear', fact: `자기자본비율 ${eq.value}% — 자본잠식 상태`, note: '자본잠식은 외부 거래·공시에 영향을 줄 수 있어 전문가 확인이 필요합니다' });
  // ROA = 이익률 × 회전율. ROA가 낮은데 회전율이 양호하면 원인은 자산 활용이 아니라 이익률(원가·가격) 쪽이다.
  const roa = by.get('총자산순이익률'), turn = by.get('총자산회전율');
  if (roa && ['미흡', '주의'].includes(roa.status) && turn && turn.benchmark && ['유리', '유사'].includes(turn.status)) out.push({ type: 'pattern', name: 'roa-margin-driven', label: '총자산순이익률 부진(회전율은 양호)', target: null, weight: 0.65, status: 'clear', fact: `총자산순이익률 ${roa.value}%는 기준 ${roa.benchmark.value}%에 못 미치지만 총자산회전율은 ${turn.value}회로 기준 ${turn.benchmark.value}회 대비 ${turn.status} — 자산 활용보다 이익률이 원인일 가능성`, note: '' });
  const d = fin.debt;
  if (d && d.relatedShareOfBorrowings >= 30 && fin.ratios.find((r) => r.name === '부채비율' && ['미흡', '주의'].includes(r.status))) out.push({ type: 'pattern', name: 'related-party-debt', label: '주주·임원 등 표기 차입 비중 큼', target: null, weight: 0.7, status: 'clear', fact: `차입금 ${Math.round(d.borrowings)}이 부채의 ${d.shareOfLiabilities}%이고 그중 주주·임원 등으로 표기된 차입이 ${d.relatedShareOfBorrowings}%${d.impliedRatePct !== null ? `, 이자비용/평균 차입금 ≈ ${d.impliedRatePct}%` : ''}`, note: '계정 이름으로 찾은 값입니다. 실제 계약·이자 조건은 확인이 필요합니다' });
  // 증감 분해에서 나온 패턴(전기 대비 "어디서 변했는가"). 분해 합계가 보고값과 맞지 않으면(경고) 쓰지 않는다.
  const dc = fin.decomposition;
  if (dc && dc.available && !dc.warnings.some((w) => /다릅니다/.test(w))) {
    const op = dc.operating, sgaB = op.bridge.find((b) => /판관비/.test(b.name)), mgB = op.bridge.find((b) => /마진/.test(b.name));
    if (op.delta < 0 && sgaB && sgaB.shareOfChangePct >= 50) {
      const top = (dc.sgaItems || [])[0];
      out.push({ type: 'pattern', name: 'sga-driven-decline', label: '영업이익 감소의 절반 이상이 판관비 증가', target: null, weight: 0.7, status: 'clear',
        fact: `영업이익 ${op.delta} 감소 중 판관비 증가가 ${sgaB.shareOfChangePct}%${top ? `, 판관비 항목 중 ${top.label} ${top.delta >= 0 ? '+' : ''}${top.delta}(판관비 증가의 ${top.shareOfSgaChangePct}%)` : ''}`, note: '계정 이름으로 찾은 값입니다. 항목 내용은 확인이 필요합니다' });
    }
    if (op.delta < 0 && mgB && mgB.shareOfChangePct >= 30) out.push({ type: 'pattern', name: 'gross-margin-decline', label: '매출총이익률 하락이 영업이익 감소의 큰 부분', target: null, weight: 0.6, status: 'clear', fact: `영업이익 감소의 ${mgB.shareOfChangePct}%가 매출총이익률 하락(마진 효과)`, note: '' });
    const b = dc.balance;
    if (b && b.cash && ((b.cash.changePct !== null && b.cash.changePct <= -50) || (b.cash.ofCurrentLiabilitiesPct !== null && b.cash.ofCurrentLiabilitiesPct < 20)))
      out.push({ type: 'pattern', name: 'cash-squeeze', label: '현금성 자산 급감 또는 유동부채 대비 과소', target: null, weight: 0.65, status: 'clear', fact: `현금성 자산 ${b.cash.prior} → ${b.cash.cur}(${b.cash.changePct}%)${b.cash.ofCurrentLiabilitiesPct !== null ? `, 유동부채 대비 ${b.cash.ofCurrentLiabilitiesPct}%` : ''}`, note: '유동비율이 높아도 현금이 얇으면 지급 여력이 제한됩니다' });
  }
  return out;
}

const GW = { 불일치: 0.9, 부분: 0.6, 미확인: 0.3 };
/** 표준 모델 점검 결과의 미충족 요건 → 신호. '미확인'은 문서에서 확인하지 못했다는 뜻이라 가중치를 낮게 둔다. */
function fromGap(gap) {
  if (!gap) return [];
  return gap.results.filter((r) => r.status !== '충족').map((r) => ({
    type: 'gap', requirement: r.req.id, dim: r.req.domain, value: r.req.title, target: `${r.req.id} ${r.req.title}`, status: r.status,
    weight: GW[r.status] * (r.req.priority === '필수' ? 1 : 0.8),
    fact: `${r.req.id} ${r.req.title}: ${r.status}${(r.evidence || [])[0] ? ` — ${r.evidence[0]}` : ''}`,
    note: r.status === '미확인' ? '문서에서 확인하지 못했다는 뜻이며 실제로 없다는 뜻은 아닐 수 있음' : '',
  }));
}

/**
 * 자체·공동 진단 결과(assess.analyze 반환값 또는 그 JSON)에서 낮은 문항을 신호로 만든다.
 * 설문은 판단이라 데이터 신호보다 약하게 다룬다: 0.5/0.4/0.25. 한 원인에 여러 문항이 걸려도 단독으로 '강'이 되지 않는다.
 */
function fromAssess(rep) {
  if (!rep || !Array.isArray(rep.rows)) return [];
  const out = [];
  for (const r of rep.rows) {
    if (!r.answered || r.basis === null || r.basis > 1.5) continue;
    const disputed = r.flags.some((f) => f.type === 'gap');
    // 평가자 간 2점 이상 차이가 있으면 점수가 확정적이지 않으므로 20% 낮춘다
    const weight = Math.round((r.basis <= 0.5 ? 0.5 : r.basis <= 1 ? 0.4 : 0.25) * (disputed ? 0.8 : 1) * 1000) / 1000;
    const who = r.self !== null && r.consultant !== null ? ` (자체 ${r.self} / 컨설턴트 ${r.consultant})` : r.self !== null ? ' (자체평가만)' : ' (컨설턴트 평가만)';
    out.push({ type: 'assess', item: r.id, label: `${r.id} ${r.sub || ''}`.trim(), target: null, status: r.basis <= 0.5 ? '없음' : r.basis <= 1 ? '관행' : '미흡', weight,
      fact: `${r.id} ${r.question} — ${r.basis}점${who}`, note: disputed ? '평가자 간 2점 이상 차이가 있어 점수가 확정적이지 않음' : '설문 응답(판단)에서 나온 신호입니다. 문서·현장으로 확인하세요' });
  }
  return out;
}

module.exports = { fromQuality, fromFlow, fromGap, fromTypes, fromFinance, fromAssess, W };

};
defs["tableutil"] = function (module, exports, require) {
'use strict';
/* 실제 엑셀 추출 파일 대응: 제목 행 뒤의 머리글 탐지, 합계 행 제거 */
const { normKey } = require('./util');

const SUMMARY = new Set(['합계', '총계', '소계', '총합', '총합계', '계', '전체', 'total', 'subtotal', 'sum', 'grandtotal', '평균', 'average', 'avg'].map(normKey));

// "생산수량(EA)", "불량 수량", "호기(설비)"처럼 단위·부연 괄호가 붙은 머리글도 인식: 괄호 제거본과 원본 둘 다 비교
const keys = (h) => [normKey(h), normKey(String(h ?? '').replace(/[(\[（【][^)\]）】]*[)\]）】]/g, ''))];
const findCol = (head, aliases) => { const al = new Set(aliases.map(normKey)); return head.findIndex((h) => keys(h).some((k) => k && al.has(k))); };

/**
 * 상위 maxScan행 안에서 머리글 행을 찾는다. required의 모든 열 그룹을 찾을 수 있는 첫 행을 고른다.
 * 반환: { headIdx, head, body } 또는 null
 */
function findHeader(rows, required, maxScan = 25) {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const head = rows[i];
    if (!head || head.filter((c) => String(c ?? '').trim()).length < 2) continue;
    if (required.every((al) => findCol(head, al) >= 0)) return { headIdx: i, head, body: rows.slice(i + 1) };
  }
  return null;
}

/** 합계·소계 행인지: 앞쪽 3개 셀 중 하나가 합계 표기 */
function isSummaryRow(r) {
  // 정확히 합계 표기일 때만: '합계산업' 같은 이름은 합계 행이 아니다
  return r.slice(0, 3).some((c) => { const k = normKey(String(c ?? '')); return k && (SUMMARY.has(k) || /^(합계|소계|총계|total|subtotal)\d*$/.test(k)); });
}

/** 설명·메모용 시트(작성법, 사용법, 안내, 설명, README, 메모)는 데이터가 아니다 */
const GUIDE_SHEET = /(작성법|사용법|안내|설명|읽어|guide|readme|instruction|메모|note)/i;
// 엑셀 시트 이름(파일명#시트명)에만 적용한다. CSV 파일명에 'notes'가 들어 있다고 데이터를 버리면 안 된다.
const isGuideSheet = (name) => String(name || '').includes('#') && GUIDE_SHEET.test(String(name).split('#').pop());

module.exports = { findCol, findHeader, isSummaryRow, isGuideSheet };

};
defs["assess/index"] = function (module, exports, require) {
'use strict';
/**
 * 자체·공동 진단: 기업이 스스로(자체평가) 또는 컨설턴트와 함께(공동평가) 문항별 운영 수준(0~3)을 매기면
 *  - 영역별 수준과 응답 범위,
 *  - 평가자 간 인식 차이(특히 자체평가가 더 후한 경우),
 *  - 근거 없는 고득점, 문서·재무 데이터와 어긋나는 응답,
 *  - 우선 개선 항목과 개선 방향
 * 을 정리한다. 점수는 통계가 아니라 평가자의 판단이며, 이 모듈은 그 판단의 일관성과 근거를 점검한다.
 */
const { findCol, findHeader, isGuideSheet } = require('../tableutil');

const SELF = ['자체점수', '자체평가', '자가점수', '자가평가', '자체', 'self'];
const CONS = ['컨설턴트점수', '컨설턴트평가', '외부점수', '외부평가', '평가자점수', '컨설턴트', 'consultant'];
const EVID = ['근거', '근거문서', '증빙', '근거(문서기록명)', 'evidence'];
const IDS = ['항목id', '항목번호', '번호', 'id'];
const BAND = (x) => (x === null ? '응답 부족' : x < 1 ? '초기(없음~관행)' : x < 2 ? '기초(관행 위주)' : x < 2.5 ? '운영(문서화)' : '체계(점검·개선)');
const PW = { 필수: 2, 권장: 1 };
const r1 = (x) => Math.round(x * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function parseScore(v) {
  const s = String(v ?? '').trim();
  if (s === '') return { v: null };
  const n = Number(s.replace(/[^\d.]/g, ''));
  if (!/^\d(\.0+)?$/.test(s.replace(/[점\s]/g, '')) || !Number.isFinite(n) || n < 0 || n > 3) return { v: null, bad: s };
  return { v: n };
}

/** 응답 표 읽기. tables = readCorpus의 d.tables 합. who: 'self'|'consultant'|undefined(열 이름으로 판단) */
function readResponses(tables, items, who) {
  const res = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  const ids = new Set(items.map((i) => i.id));
  for (const t of tables) {
    if (isGuideSheet(t.sheet)) continue;
    const h = findHeader(t.rows, [IDS]);
    if (!h) continue;
    const ci = { id: findCol(h.head, IDS), self: findCol(h.head, SELF), cons: findCol(h.head, CONS), ev: findCol(h.head, EVID) };
    // 점수 열이 하나뿐이고 평가자를 지정했으면 그 평가자의 열로 본다("점수" 열)
    if (ci.self < 0 && ci.cons < 0) { const one = findCol(h.head, ['점수', 'score', '평가']); if (one >= 0) { if (who === 'consultant') ci.cons = one; else ci.self = one; } }
    // --self/--consultant로 평가자를 지정했고 점수 열이 하나뿐이면, 열 이름과 무관하게 지정한 평가자의 점수로 본다
    if (who === 'consultant' && ci.cons < 0 && ci.self >= 0) { ci.cons = ci.self; ci.self = -1; }
    else if (who === 'self' && ci.self < 0 && ci.cons >= 0) { ci.self = ci.cons; ci.cons = -1; }
    if (ci.self < 0 && ci.cons < 0) continue;
    for (const r of h.body) {
      const id = String(r[ci.id] ?? '').trim().toUpperCase();
      if (!ids.has(id)) continue;
      res.found++;
      const put = (col, key) => { if (col < 0) return; const p = parseScore(r[col]); if (p.bad) res.warnings.push(`${id}: 점수 '${p.bad}'는 0~3의 정수가 아니어서 미응답으로 처리했습니다.`); if (p.v !== null) { if (res[key][id] !== undefined && res[key][id] !== p.v) res.warnings.push(`${id}: ${key === 'self' ? '자체' : '컨설턴트'} 점수가 여러 번 입력되어 나중 값을 썼습니다.`); res[key][id] = p.v; } };
      put(ci.self, 'self'); put(ci.cons, 'consultant');
      if (ci.ev >= 0 && String(r[ci.ev] ?? '').trim()) res.evidence[id] = String(r[ci.ev]).trim();
    }
  }
  return res;
}

/** opts: gap(문서 점검 결과, gap/analyze), finance(finance.run 결과) */
function analyze(bank, resp, opts = {}) {
  const gapBy = new Map(((opts.gap && opts.gap.results) || []).map((r) => [r.req.id, r.status]));
  const ratioBy = new Map(((opts.finance && !opts.finance.blocked && opts.finance.ratios) || []).map((r) => [r.name, r]));
  const rows = bank.items.map((it) => {
    const s = resp.self[it.id] ?? null, c = resp.consultant[it.id] ?? null;
    const have = [s, c].filter((x) => x !== null);
    const basis = have.length ? mean(have) : null; // 두 평가자가 모두 답했으면 평균, 하나면 그 값
    const flags = [];
    if (s !== null && c !== null && Math.abs(s - c) >= 2) flags.push({ type: 'gap', text: `평가자 인식 차이: 자체 ${s} vs 컨설턴트 ${c}${s > c ? ' — 자체평가가 더 후함(근거 확인 필요)' : ' — 자체평가가 더 박함'}` });
    else if (s !== null && c !== null && s - c === 1) flags.push({ type: 'note', text: `자체 ${s} vs 컨설턴트 ${c} (1점 차이)` });
    if (have.length && Math.max(...have) >= 2 && !resp.evidence[it.id]) flags.push({ type: 'evidence', text: '2점 이상인데 근거(문서·기록명)가 없음 — 근거 확인 전에는 점수를 신뢰하기 어려움' });
    const gs = it.requirement ? gapBy.get(it.requirement) : null;
    if (gs && have.length) {
      if (Math.max(...have) >= 2 && gs === '불일치') flags.push({ type: 'doc', text: '응답은 2점 이상이지만 제출 문서 점검 결과는 "불일치"' });
      else if (Math.max(...have) >= 3 && gs === '미확인') flags.push({ type: 'doc', text: '응답은 3점이지만 제출 문서에서는 근거를 찾지 못함(미확인)' });
      else if (Math.max(...have) <= 1 && gs === '충족') flags.push({ type: 'doc', text: '응답은 낮지만 제출 문서에는 요건이 충족되어 있음(응답이 박한지 문서가 실제로 쓰이지 않는지 확인)' });
    }
    const rt = it.ratio ? ratioBy.get(it.ratio) : null;
    if (rt && rt.benchmark && have.length && Math.max(...have) >= 2 && ['미흡', '주의'].includes(rt.status)) flags.push({ type: 'data', text: `응답은 ${Math.max(...have)}점이지만 재무 데이터의 ${rt.name}이(가) 기준 대비 ${rt.status}(${rt.value}${rt.unit} vs ${rt.benchmark.value}${rt.unit}) — 절차가 있어도 성과로 이어지지 않았을 수 있음` });
    return { ...it, self: s, consultant: c, basis, answered: have.length > 0, evidence: resp.evidence[it.id] || '', flags, docStatus: gs || null };
  });

  // 선행 관계(requires): 앞 단계가 사실상 없는데 뒤 단계가 잘 운영된다는 응답은 서로 모순되기 쉽다
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const r of rows) {
    if (!r.answered || r.basis < 2 || !r.requires) continue;
    const weak = r.requires.map((id) => byId.get(id)).filter((p) => p && p.answered && p.basis <= 0.5);
    if (weak.length) r.flags.push({ type: 'chain', text: `선행 항목 ${weak.map((p) => `${p.id}(${p.basis}점)`).join(', ')}이(가) 거의 없는데 이 항목은 ${r.basis}점 — 앞 단계 없이 운영되기 어려우니 응답 근거를 확인` });
  }
  const areas = bank.areas.map((a) => {
    const xs = rows.filter((r) => r.area === a);
    const ans = xs.filter((r) => r.answered);
    const sc = xs.map((r) => r.self).filter((v) => v !== null), cc = xs.map((r) => r.consultant).filter((v) => v !== null);
    const enough = xs.length > 0 && ans.length / xs.length >= 0.6;
    const score = enough ? r1(mean(ans.map((r) => r.basis))) : null;
    const subs = [...new Set(xs.map((r) => r.sub).filter(Boolean))].map((name) => {
      const ys = xs.filter((r) => r.sub === name), ya = ys.filter((r) => r.answered);
      return { name, total: ys.length, answered: ya.length, score: ya.length ? r1(mean(ya.map((r) => r.basis))) : null };
    });
    return { area: a, subs, uncovered: subs.filter((x) => !x.answered).map((x) => x.name), total: xs.length, answered: ans.length, score, band: BAND(score), self: sc.length ? r1(mean(sc)) : null, consultant: cc.length ? r1(mean(cc)) : null,
      selfVsConsultant: sc.length && cc.length ? r1(mean(xs.filter((r) => r.self !== null && r.consultant !== null).map((r) => r.self - r.consultant))) : null };
  });

  const weak = rows.filter((r) => r.answered && r.basis <= 1.5)
    .sort((x, y) => (PW[y.priority] - PW[x.priority]) || (x.basis - y.basis) || (y.flags.length - x.flags.length))
    .map((r) => ({ id: r.id, area: r.area, question: r.question, priority: r.priority, score: r.basis, action: r.action, flags: r.flags }));
  const unanswered = rows.filter((r) => !r.answered).map((r) => r.id);
  const flagged = rows.filter((r) => r.flags.some((f) => f.type !== 'note'));
  const fin = opts.finance && !opts.finance.blocked ? dataScore(opts.finance) : null;
  return { areas, rows, weak, unanswered, flagged: flagged.map((r) => ({ id: r.id, area: r.area, question: r.question, flags: r.flags.filter((f) => f.type !== 'note') })), finance: fin,
    raters: { self: Object.keys(resp.self).length, consultant: Object.keys(resp.consultant).length }, warnings: resp.warnings };
}

/** 재무 데이터 기반 수준: 기준과 비교된 비율만, 유리 3·유사 2·주의 1·미흡 0. 설문 점수와 섞지 않고 따로 보여 준다. */
function dataScore(fin) {
  const W = { 유리: 3, 유사: 2, 주의: 1, 미흡: 0 };
  const cmp = fin.ratios.filter((r) => r.benchmark && r.status in W);
  if (!cmp.length) return null;
  return { compared: cmp.length, score: r1(mean(cmp.map((r) => W[r.status]))), ratios: cmp.map((r) => ({ name: r.name, status: r.status, value: r.value, unit: r.unit, benchmark: r.benchmark.value })) };
}

module.exports = { readResponses, analyze, BAND, parseScore, dataScore };

};
defs["assess/causes"] = function (module, exports, require) {
'use strict';
/* 자체·공동 진단 결과 → 원인 후보 순위. CLI(bin/assess.js)와 브라우저 앱이 같이 쓴다. */
const { rank } = require('../diagnosis/match');
const { fromAssess, fromFinance } = require('../diagnosis/signals');

const mergeKbs = (ks) => ({ name: '품질·생산·재무·인사·마케팅 체계 원인·개선 지식베이스 (초안)', version: ks.map((k) => k.version).join(' + '), note: ks.map((k) => k.note).join(' / '), causes: ks.flatMap((k) => k.causes) });

/** rep: assess.analyze 결과, kb: 원인 KB, finance: finance.run 결과(선택, 막히지 않은 것만 신호로 씀) */
function rankAssess(rep, { kb, finance = null, answers = {}, topN = 10 } = {}) {
  const fin = finance && !finance.blocked ? finance : null;
  const signals = [...fromAssess(rep), ...(fin ? fromFinance(fin) : [])];
  const ranked = rank(kb, signals, { answers, topN });
  // 설문으로 나온 체계 원인이 재무 데이터 원인과 같은 방향이면 교차 확인으로 표시한다
  const present = new Set(ranked.all.filter((x) => !x.excluded).map((x) => x.causeId));
  for (const x of ranked.top) {
    const both = (x.related || []).filter((id) => present.has(id) && /^FR-/.test(id));
    if (both.length && /^FX-/.test(x.causeId)) x.cross = [`재무 데이터도 같은 방향: ${both.join(', ')} — 설문과 데이터가 일치하므로 우선 확인`, ...x.cross];
  }
  return { signals, ranked };
}
module.exports = { rankAssess, mergeKbs };

};
defs["assess/csv"] = function (module, exports, require) {
'use strict';
/* 응답을 CSV로 내보낸다. 열 이름은 readResponses가 인식하는 이름이라 그대로 다시 불러올 수 있다(담당자·컨설턴트가 따로 답한 파일을 합칠 때). */
const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function toCsv(bank, resp, { cons = true } = {}) {
  const head = ['항목ID', '영역', '하위영역', '질문', '자체점수', ...(cons ? ['컨설턴트점수'] : []), '근거'];
  const L = [head.join(',')];
  for (const it of bank.items) {
    const s = resp.self[it.id], c = resp.consultant[it.id];
    L.push([it.id, it.area, it.sub || '', it.question, s ?? '', ...(cons ? [c ?? ''] : []), resp.evidence[it.id] || ''].map(q).join(','));
  }
  return '\uFEFF' + L.join('\r\n') + '\r\n';
}
module.exports = { toCsv };

};
defs["project/index"] = function (module, exports, require) {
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
const today = () => (typeof process !== 'undefined' && process.env && process.env.ONTO_TODAY) || new Date().toISOString().slice(0, 10);
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const num = (v, name) => { const n = Number(String(v).replace(/,/g, '')); if (v === undefined || v === null || v === '' || !Number.isFinite(n)) throw new Error(`${name}은(는) 숫자여야 합니다 ("${v}").`); return n; };
const nextId = (arr, p) => `${p}-${String(arr.reduce((m, x) => Math.max(m, Number(x.id.split('-')[1])), 0) + 1).padStart(3, '0')}`;

function init({ name, company = '' }) {
  if (!name) throw new Error('프로젝트 이름이 필요합니다.');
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
  if (!String(did || '').trim()) throw new Error('한 일이 필요합니다.');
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
  if (!String(r.metric || '').trim()) throw new Error('지표 이름이 필요합니다.');
  if (r.task) findTask(p, r.task);
  const rec = { id: nextId(p.results, 'R'), date: today(), task: r.task || null, metric: String(r.metric).trim(), kind, unit: r.unit || '', periodBase: r.periodBase || '', periodActual: r.periodActual || '', source: String(r.source || '').trim(), note: r.note || '' };
  rec.baseline = num(r.baseline, '기준값');
  rec.target = num(r.target, '목표값');
  if (kind === 'outcome') {
    if (!['lower', 'higher'].includes(r.better)) throw new Error('결과 지표에는 좋은 방향(낮을수록 또는 높을수록)이 필요합니다(낮을수록 좋은지 높을수록 좋은지).');
    rec.better = r.better;
    if (r.better === 'lower' ? !(rec.target < rec.baseline) : !(rec.target > rec.baseline)) throw new Error(`목표(${rec.target})가 기준(${rec.baseline})보다 좋은 방향이 아닙니다(${r.better === 'lower' ? '낮을수록' : '높을수록'} 좋음).`);
  }
  if (r.actual !== undefined && r.actual !== '') {
    rec.actual = num(r.actual, '실측값');
    if (!rec.source) throw new Error('실측값에는 출처(측정 자료·기록 이름)가 필요합니다. 출처 없이는 입력만으로 성과를 확정하지 않습니다.');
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

};
defs["project/report"] = function (module, exports, require) {
'use strict';
const JSZip = require('jszip');
const P = require('./index');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NOTICE = [
  '이 문서는 검토용 초안입니다. 과제 초안은 실행 승인이 아니고, 과제 완료는 효과를 뜻하지 않으며, 최종 승인·발행·외부 제출은 사람이 별도로 합니다.',
  '원인 후보는 초안 지식베이스와 설문·데이터 신호에서 나온 가설이며 확정이 아닙니다. 성과 수치는 입력된 실측과 출처에 근거하고, 과제와 수치 변화 사이의 인과는 확인되지 않았습니다.',
];
const n = (x, u = '') => (x === null || x === undefined ? '-' : `${x}${u ? ' ' + u : ''}`);

/** 보고서를 블록 배열로 만든다: {h:1|2, t} / {p} / {li} / {table:{head,rows}} — md·html·docx가 같은 본문을 쓴다. */
function blocks(p) {
  const S = P.summarize(p);
  const B = [{ h: 1, t: `${p.name} — 진단·개선 기록 보고서 (초안)` }];
  NOTICE.forEach((t) => B.push({ note: t }));
  B.push({ p: `${p.company ? p.company + ' / ' : ''}작성 기준일 ${P.today()} / 프로젝트 생성 ${p.created}` });

  B.push({ h: 2, t: '1. 접수 자료' });
  if (!p.intake.length) B.push({ p: '접수 기록이 없습니다.' });
  else B.push({ table: { head: ['접수', '파일', '크기(byte)', '날짜', '보안', '해시(앞 12자)', '비고'], rows: p.intake.map((x) => [x.id, x.file, x.bytes, x.date, x.security, x.sha256.slice(0, 12), x.duplicateOf ? `${x.duplicateOf}과 동일 내용` : x.note]) } }, { p: '접수는 내용 확인이나 승인이 아닙니다. 같은 해시는 같은 내용의 파일입니다.' });

  B.push({ h: 2, t: '2. 진단 요약 (원인 가설)' });
  if (!p.causes.length) B.push({ p: '진단 결과가 연결되지 않았습니다.' });
  else B.push({ table: { head: ['원인', '증거 강도', '가설', '출처'], rows: p.causes.map((c) => [c.causeId + (c.target ? ` (${c.target})` : ''), c.strength, c.name, c.source]) } }, { p: '"증거 강도"는 상대 표시이며 확률이 아닙니다. 원인이 확정된 것이 아닙니다.' });

  B.push({ h: 2, t: '3. 과제' });
  B.push({ p: `전체 ${S.total}건: ${P.TASK_STATUS.map((s) => `${s} ${S.tasks[s]}`).join(' / ')}` });
  if (S.overdue.length) B.push({ warn: `기한이 지난 미완료 과제: ${S.overdue.join(', ')}` });
  if (S.noProgress.length) B.push({ warn: `계획·진행 상태인데 진행 기록이 없는 과제: ${S.noProgress.join(', ')}` });
  if (p.tasks.length) B.push({ table: { head: ['과제', '내용', '원인', '시기', '담당', '기한', '상태', '검증 지표'], rows: p.tasks.map((t) => [t.id, t.title, `${t.causeId}(${t.causeStrength})`, t.horizon, n(t.owner), n(t.due), t.status, t.metric]) } });

  B.push({ h: 2, t: '4. 진행 기록' });
  if (!p.progress.length) B.push({ p: '진행 기록이 없습니다.' });
  else B.push({ table: { head: ['기록', '과제', '날짜', '한 일', '확인한 결과', '근거 자료'], rows: p.progress.map((x) => [x.id, x.task, x.date, x.did, n(x.result), n(x.evidence)]) } });

  B.push({ h: 2, t: '5. 성과' });
  const o = S.outcomes;
  B.push({ p: `결과 지표 ${p.results.filter((r) => r.kind === 'outcome').length}건 중 실측 ${o.measured}건 / 개선 ${o.improved}건 / 목표 달성 ${o.achieved}건 / 악화 ${o.worse}건 / 실측 없음 ${o.unmeasured}건` });
  const out = p.results.filter((r) => r.kind === 'outcome');
  if (out.length) B.push({ table: { head: ['기록', '과제', '지표', '좋은 방향', '기준', '목표', '실측', '판정', '목표 달성도', '실측 출처', '기준·실측 기간'], rows: out.map((r) => { const e = P.evalResult(r); return [r.id, n(r.task), r.metric, r.better === 'lower' ? '낮을수록' : '높을수록', n(r.baseline, r.unit), n(r.target, r.unit), n(r.actual, r.unit), e.verdict, e.attainment !== undefined ? `${e.attainment}%` : '-', n(r.source), `${n(r.periodBase)} → ${n(r.periodActual)}`]; }) } });
  out.forEach((r) => P.warningsOf(r).forEach((w) => B.push({ warn: `${r.id} ${r.metric}: ${w}` })));
  if (S.doneWithoutResult.length) B.push({ warn: `완료 과제 중 실측 결과 지표가 없는 과제: ${S.doneWithoutResult.join(', ')} (완료만으로는 효과를 알 수 없음)` });
  const act = p.results.filter((r) => r.kind === 'activity');
  if (act.length) { B.push({ h: 3, t: '활동 지표 (성과 아님)' }); B.push({ table: { head: ['기록', '과제', '지표', '기준', '목표', '실측', '출처'], rows: act.map((r) => [r.id, n(r.task), r.metric, n(r.baseline, r.unit), n(r.target, r.unit), n(r.actual, r.unit), n(r.source)]) } }, { p: '활동 지표는 한 일의 양을 잰 것으로 개선 건수에 포함하지 않습니다.' }); }

  B.push({ h: 2, t: '6. 한계와 확인할 사항' });
  ['원인 지식베이스와 문항은 초안(일반론)이며 귀사 방법론으로 검증되지 않았습니다.', '성과 수치는 도구가 실측 여부를 검증하지 못합니다. 출처 자료와 대조가 필요합니다.', '결과 지표 1회 측정은 잠정이며, 변동 범위와 다른 요인(계절·수주 변화 등)을 배제하지 못했습니다.', ...(p.notes || [])].forEach((t) => B.push({ li: t }));
  return B;
}

function toMarkdown(p) {
  const L = [];
  for (const b of blocks(p)) {
    if (b.h) L.push('', '#'.repeat(b.h) + ' ' + b.t);
    else if (b.note) L.push(`> ${b.note}`);
    else if (b.warn) L.push(`> ⚠ ${b.warn}`);
    else if (b.p) L.push('', b.p);
    else if (b.li) L.push(`- ${b.li}`);
    else if (b.table) { const c = (x) => String(x ?? '').replace(/\|/g, '/').replace(/\n/g, ' '); L.push('', `| ${b.table.head.join(' | ')} |`, `|${b.table.head.map(() => '---').join('|')}|`, ...b.table.rows.map((r) => `| ${r.map(c).join(' | ')} |`)); }
  }
  return L.join('\n').replace(/^\n/, '') + '\n';
}
function toHtml(p) {
  const H = blocks(p).map((b) => b.h ? `<h${b.h}>${esc(b.t)}</h${b.h}>` : b.note ? `<div class="note">${esc(b.note)}</div>` : b.warn ? `<div class="warn">⚠ ${esc(b.warn)}</div>` : b.p ? `<p>${esc(b.p)}</p>` : b.li ? `<li>${esc(b.li)}</li>` : `<table><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${b.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`).join('\n');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(p.name)} — 진단·개선 기록</title><style>body{font:14px/1.6 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}table{width:100%;border-collapse:collapse;background:#fff;margin:8px 0}th,td{padding:6px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top;font-size:13px}th{background:#eef0f4}.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.warn{color:#9a4b00;margin:4px 0}</style></head><body><main>${H}</main></body></html>`;
}

const run = (t, o = '') => `<w:r><w:rPr>${o}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const para = (t, o = '', ppr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${run(t, o)}</w:p>`;
async function toDocx(p) {
  const body = blocks(p).map((b) => {
    if (b.h) return para(b.t, `<w:b/><w:sz w:val="${b.h === 1 ? 36 : b.h === 2 ? 28 : 24}"/>`, '<w:spacing w:before="240" w:after="80"/>');
    if (b.note) return para(b.note, '<w:i/><w:color w:val="7A5200"/>');
    if (b.warn) return para('⚠ ' + b.warn, '<w:color w:val="9A4B00"/>');
    if (b.p) return para(b.p);
    if (b.li) return para('• ' + b.li);
    const cell = (t, bold) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(String(t ?? ''), `${bold ? '<w:b/>' : ''}<w:sz w:val="18"/>`)}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tr>${b.table.head.map((h) => cell(h, true)).join('')}</w:tr>${b.table.rows.map((r) => `<w:tr>${r.map((c) => cell(c)).join('')}</w:tr>`).join('')}</w:tbl>${para('')}`;
  }).join('');
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports = { toMarkdown, toHtml, toDocx, blocks, NOTICE };

};
defs["adapters/table"] = function (module, exports, require) {
'use strict';
function detectDelimiter(text) {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  const c = { ',': 0, '\t': 0, ';': 0 };
  for (const ch of head) if (ch in c) c[ch]++;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
}

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const d = detectDelimiter(text);
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}


const readXlsxSheets = async () => { throw new Error('브라우저에서는 xlsx 기준표를 직접 읽지 않습니다'); };
module.exports = { parseCsv, readXlsxSheets };
};

function norm(from, p) {
  if (!p.startsWith('.')) return p;
  const parts = from.split('/').slice(0, -1).concat(p.split('/'));
  const st = [];
  for (const x of parts) { if (x === '.' || x === '') continue; if (x === '..') st.pop(); else st.push(x); }
  return st.join('/');
}
function load(name) {
  if (cache[name]) return cache[name].exports;
  if (!defs[name]) throw new Error('모듈 없음: ' + name);
  const m = { exports: {} }; cache[name] = m;
  defs[name](m, m.exports, (p) => { const n = norm(name, p); return ["fs","path","crypto","jszip"].includes(n) ? {} : load(n); });
  return m.exports;
}
const F = load('finance/index'), B = load('finance/benchmark'), D = load('finance/decompose'), M = load('diagnosis/match'), S = load('diagnosis/signals'), T = load('adapters/table'), A = load('assess/index'), AC = load('assess/causes'), AV = load('assess/csv'), PJ = load('project/index'), PR = load('project/report');
const OM = load('onto/model'), OV = load('onto/validate'), OI = load('onto/ingest'), OF = load('onto/finance'), OD = load('onto/diagnose'), OE = load('onto/evidence'), OA = load('onto/action'), OS = load('onto/assess');
const ST = load('finance/statements');
const RC = load('recovery/ctp'), ORC = load('onto/recovery'), TV = load('valuation/techvalue'), CP = load('finance/competitiveness');
global.Diag = {
  Onto: {
    model: OM.check, validate: OV.validate, basisClass: OE.basisClass, chainCap: OE.chainCap, STATUS: OE.STATUS,
    /** docs+기준표 → 후보 그래프(전부 미확인). 산출 노드 포함 */
    build: (docs, bench, opts, meta) => { const rep = F.run(docs, bench, opts || {}); if (rep.blocked) return { blocked: true, report: rep }; return { blocked: false, report: rep, graph: OF.attachFinance(OI.fromStatements(ST.readStatements(docs), meta || {}), rep) }; },
    confirm: OI.confirm, reject: OI.reject, judgementInput: OI.judgementInput, traceAll: OI.traceAll,
    /** 설문: 자체·컨설턴트 응답 문서 → 기존 그래프(없으면 빈 그래프)에 주장·영역 점검 노드를 붙인다(전부 미확인) */
    attachSurvey: (g, bank, selfDocs, consDocs, meta) => {
      const resp = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
      for (const [docs, who] of [[selfDocs, 'self'], [consDocs, 'consultant']]) for (const d of docs) {
        const r = A.readResponses(d.tables, bank.items, who);
        if (!r.found) { resp.warnings.push(d.name + ': 항목ID와 점수 열이 있는 표를 찾지 못했습니다.'); continue; }
        Object.assign(resp.self, r.self); Object.assign(resp.consultant, r.consultant); Object.assign(resp.evidence, r.evidence); resp.warnings.push(...r.warnings); resp.found += r.found;
      }
      if (!resp.found) return { graph: null, warnings: resp.warnings };
      return { graph: OS.attachAssessment(g || { nodes: [], edges: [] }, A.analyze(bank, resp), meta || {}), warnings: resp.warnings };
    },
    /** 기업회생 모델 → 계산 결과와 후보 그래프(전부 미확인) */
    recovery: (model, base, meta) => { const res = RC.analyze(model); return { res, graph: ORC.attachRecovery(base || { nodes: [], edges: [] }, res, model, meta || {}) }; },
    diagnose: OD.diagnose, diagnosisMarkdown: OD.toMarkdown, action: OA,
  },
  parseCsv: T.parseCsv,
  parseBenchmark: (rows) => B.parseBenchmarkRows(rows),
  /** docs: [{tables:[{sheet, rows}]}] */
  runFinance: (docs, bench, opts) => F.run(docs, bench, opts || {}),
  financeMarkdown: F.toMarkdown,
  decomposeMarkdown: D.toMarkdown,
  signalsFromFinance: S.fromFinance,
  rank: M.rank,
  readResponses: A.readResponses,
  analyzeAssess: A.analyze,
  rankAssess: AC.rankAssess,
  mergeKbs: AC.mergeKbs,
  responsesCsv: AV.toCsv,
  TechValue: TV,
  Competitiveness: CP,
  Project: PJ,
  projectMarkdown: PR.toMarkdown,
};
})(typeof window !== 'undefined' ? window : globalThis);
