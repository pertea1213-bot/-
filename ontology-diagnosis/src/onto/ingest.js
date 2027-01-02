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
