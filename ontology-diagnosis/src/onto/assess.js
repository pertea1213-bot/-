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
