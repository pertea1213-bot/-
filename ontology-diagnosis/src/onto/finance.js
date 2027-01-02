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
