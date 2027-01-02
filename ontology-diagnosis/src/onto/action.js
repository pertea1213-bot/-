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
