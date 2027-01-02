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
