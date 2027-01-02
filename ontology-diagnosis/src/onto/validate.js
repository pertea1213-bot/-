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
