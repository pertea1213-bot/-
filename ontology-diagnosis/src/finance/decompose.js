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
