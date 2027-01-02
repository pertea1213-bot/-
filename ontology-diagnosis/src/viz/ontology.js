'use strict';
const { layered, SEV, esc } = require('./svg');

const RANK = { error: 3, warn: 2, info: 1 };
const LEGEND = `<div class="legend"><span style="border-color:${SEV.error}">오류 관련</span><span style="border-color:${SEV.warn}">경고 관련</span><span style="border-color:${SEV.info}">참고 관련</span><span style="border-color:${SEV.none}">이슈 없음</span><span style="border-style:dashed">점선 테두리=자연어에서 추출(추정)</span> · 실선 화살표=상위(subClassOf) · 긴 점선=부분(partOf) · 짧은 점선=인스턴스 · 초록=동의 · 빨강 점선=배타 · 회색 점선=기타 관계</div>`;

/** 진단 결과(issues)를 색으로 얹은 온톨로지 관계도. 노드가 많으면 이슈 관련 노드와 그 이웃만 그린다. */
function ontologyGraph(g, issues, { maxNodes = 120 } = {}) {
  const sev = new Map(), msgs = new Map();
  for (const is of issues) for (const n of is.nodes) {
    if ((RANK[is.severity] || 0) > (RANK[sev.get(n.id)] || 0)) sev.set(n.id, is.severity);
    (msgs.get(n.id) || msgs.set(n.id, []).get(n.id)).push(`${is.rule} ${is.title}`);
  }
  let ids = [...g.nodes.keys()].filter((id) => g.nodes.get(id).type !== 'property');
  let note = '';
  if (ids.length > maxNodes) {
    const keep = new Set([...sev.keys()].filter((id) => RANK[sev.get(id)] >= 2));
    for (const e of g.edges) { if (keep.has(e.from)) keep.add(e.to); if (keep.has(e.to)) keep.add(e.from); }
    let shown = [...keep].filter((id) => g.nodes.has(id)).slice(0, maxNodes);
    if (!shown.length) shown = ids.slice(0, maxNodes);
    note = `전체 노드 ${ids.length}개 중 오류·경고와 관련된 ${shown.length}개와 그 이웃만 표시했습니다.`;
    ids = shown;
  }
  const set = new Set(ids);
  const nodes = ids.map((id) => {
    const n = g.nodes.get(id);
    const s = sev.get(id);
    return { id, label: n.label, color: s ? SEV[s] : SEV.none, dashed: n.origins.size === 1 && n.origins.has('nl'),
      title: `${n.label}${n.definition ? `\n정의: ${n.definition}` : '\n(정의 없음)'}${msgs.has(id) ? `\n이슈: ${[...new Set(msgs.get(id))].join(', ')}` : ''}` };
  });
  const edges = g.edges.filter((e) => set.has(e.from) && set.has(e.to)).map((e) => ({ from: e.from, to: e.to, rel: e.rel, title: `${e.rel === 'related' ? e.name : e.rel}${e.origin === 'nl' ? ` (자연어 추출, 신뢰도 ${e.conf})` : ''}` }));
  return { svg: layered(nodes, edges), html: `<div class="graph">${note ? `<div class="note">${esc(note)}</div>` : ''}${LEGEND}<div class="scroll">${layered(nodes, edges)}</div></div>`, nodeCount: nodes.length, edgeCount: edges.length };
}

module.exports = { ontologyGraph };
