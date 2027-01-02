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
