'use strict';
const { SC, A, triple, dcf, ipLife, ipValue } = require('./model');

const NOTICE = '이 결과는 사용자가 입력한 가정으로 계산한 참고용 범위 추정이며 공식 가치평가·감정·세무·회계 의견이 아닙니다. 투자유치·담보·세무·현물출자·M&A 등 외부 제출 용도에는 제출처 요건에 맞는 자격 있는 평가기관의 확인이 필요한지 먼저 확인하세요. 결과는 입력 가정이 바뀌면 크게 달라집니다. 단일 금액으로 인용하지 말고 범위와 가정을 함께 제시하세요.';
const RULE_DOUBLE = '수익접근·시장접근의 기업가치에는 특허 가치가 이미 포함되어 있어 둘을 더하지 않습니다. 특허 가치는 자산접근에서만 장부가 대비 조정으로 반영하며, 특허 합계가 기업가치에서 차지하는 비중은 정합성 점검으로만 사용합니다.';
const r0 = (x) => (x === null || x === undefined ? null : Math.round(x));

function run(raw, stmt = { values: {}, units: [] }) {
  const reg = [], errors = [], warnings = [], secErr = { 자산: [], 수익: [], 시장: [], 특허: [] };
  const out = { notice: NOTICE, doubleCountRule: RULE_DOUBLE, errors, warnings, register: reg, approaches: {}, ips: [], sensitivity: {}, reconciliation: [], hypotheses: [] };
  const val = (k) => stmt.values[k]?.cur;

  // 공통 전제
  const unit = raw.unit;
  const vd = Date.parse(raw.valuationDate);
  if (!unit) errors.push('unit(금액 단위, 예: "천원")이 필요합니다.');
  if (!Number.isFinite(vd)) errors.push('valuationDate(평가 기준일, YYYY-MM-DD)가 필요합니다.');
  if (unit && stmt.units.length && !stmt.units.includes('unknown') && !(stmt.units.length === 1 && stmt.units[0] === unit)) errors.push(`가정의 단위(${unit})와 재무제표 단위(${stmt.units.join(', ')})가 다릅니다. 금액 단위를 맞추세요.`);
  if (unit && stmt.units.includes('unknown')) warnings.push('재무제표에서 단위 표기를 찾지 못했습니다. 가정의 단위와 같은지 직접 확인하세요.');
  out.unit = unit; out.valuationDate = raw.valuationDate; out.company = raw.company || '';
  if (errors.length) { out.blocked = true; return out; }
  const mid = raw.midYear === true;
  if (mid) warnings.push('기중(mid-year) 할인 방식을 사용했습니다.');
  if (raw.notes) out.notes = raw.notes;

  // 순부채 (수익·시장 접근에서 기업가치→지분가치 변환에 사용)
  const netDebt = A(raw.netDebt, '순부채(차입금−현금성자산)', reg);

  // ── 특허(로열티 면제법) ────────────────────────────────────────────
  const ips = [];
  (raw.ips || []).forEach((p, i) => {
    const nm = p.name || `특허${i + 1}`, e = [];
    const ip = { name: nm, id: p.id || '', status: p.status, expiry: p.expiry, taxRate: undefined };
    if (!['등록', '출원'].includes(p.status)) e.push(`${nm}: status는 "등록" 또는 "출원"이어야 합니다.`);
    if (!Number.isFinite(Date.parse(p.expiry))) e.push(`${nm}: expiry(만료일, YYYY-MM-DD)가 필요합니다.`);
    ip.economicLifeYears = A(p.economicLifeYears, `${nm} 경제적 수명(년)`, reg);
    ip.revenue = A(p.revenue, `${nm} 귀속 매출(연도별)`, reg);
    ip.royaltyRate = triple(A(p.royaltyRate, `${nm} 로열티율`, reg), `${nm} 로열티율`, e);
    ip.discountRate = triple(A(p.discountRate, `${nm} 할인율`, reg), `${nm} 할인율`, e);
    ip.taxRate = A(p.taxRate, `${nm} 세율`, reg);
    if (!Number.isFinite(ip.taxRate)) e.push(`${nm}: taxRate(세율)가 필요합니다.`);
    if (!ip.revenue || !SC.every((k) => Array.isArray(ip.revenue[k]) && ip.revenue[k].length && ip.revenue[k].every(Number.isFinite))) e.push(`${nm}: revenue에 비관/기준/낙관별 연도별 귀속 매출 배열이 필요합니다.`);
    if (p.status === '출원') {
      ip.probabilityOfGrant = A(p.probabilityOfGrant, `${nm} 등록 확률`, reg);
      if (!(ip.probabilityOfGrant >= 0 && ip.probabilityOfGrant <= 1)) e.push(`${nm}: 출원 중 특허는 probabilityOfGrant(0~1)가 필요합니다.`);
    }
    ip.bookValue = A(p.bookValue ?? 0, `${nm} 장부가`, reg);
    ip.evidenceList = Array.isArray(p.evidence) ? p.evidence : [];
    if (!ip.evidenceList.length) warnings.push(`${nm}: 특허와 매출의 연관을 뒷받침하는 evidence(청구항-제품 대응, 매출 귀속 근거 등)가 없습니다. 귀속 매출은 근거 없는 가정입니다.`);
    if (e.length) { secErr.특허.push(...e); return; }
    ips.push(ip);
  });
  const ipRes = {};
  for (const ip of ips) {
    const r = {};
    let bad = false;
    for (const s of SC) {
      const v = ipValue(ip, s, vd, { mid });
      if (v.error) { secErr.특허.push(v.error); bad = true; break; }
      r[s] = v;
    }
    if (bad) continue;
    if (r.기준.expired) warnings.push(`${ip.name}: 이미 만료되어 가치가 0입니다.`);
    else if (r.기준.life < 3) warnings.push(`${ip.name}: 남은 수명이 ${r.기준.life.toFixed(1)}년이라 가치가 짧은 기간에 한정됩니다.`);
    ipRes[ip.name] = r;
    out.ips.push({ name: ip.name, id: ip.id, status: ip.status, expiry: ip.expiry, life: r.기준.life, bookValue: ip.bookValue, evidence: ip.evidenceList, value: Object.fromEntries(SC.map((s) => [s, r[s].value])), probabilityOfGrant: ip.probabilityOfGrant });
  }
  const ipTotal = (s) => out.ips.reduce((a, x) => a + x.value[s], 0);
  const ipBookTotal = out.ips.reduce((a, x) => a + (x.bookValue || 0), 0);
  if (val('무형자산') !== undefined && ipBookTotal > val('무형자산')) warnings.push(`특허 장부가 합계(${ipBookTotal})가 재무제표 무형자산(${val('무형자산')})보다 큽니다. 입력을 확인하세요.`);

  // ── 수익접근(DCF) ───────────────────────────────────────────────
  let inc = null;
  if (raw.income) {
    const e = [];
    const fcf = A(raw.income.fcf, '추정 잉여현금흐름(연도별)', reg);
    const dr = triple(A(raw.income.discountRate, '기업 할인율(WACC)', reg), '기업 할인율', e);
    const g = triple(A(raw.income.terminalGrowth, '영구성장률', reg), '영구성장률', e);
    if (!fcf || !SC.every((k) => Array.isArray(fcf[k]) && fcf[k].length >= 3 && fcf[k].every(Number.isFinite))) e.push('income.fcf: 비관/기준/낙관별로 최소 3년 이상의 연도별 잉여현금흐름 배열이 필요합니다.');
    if (e.length) secErr.수익.push(...e);
    else {
      const res = {};
      for (const s of SC) {
        const d = dcf(fcf[s], dr[s], g[s], mid);
        if (!d) { secErr.수익.push(`${s}: 할인율(${dr[s]})이 영구성장률(${g[s]})보다 커야 합니다.`); break; }
        res[s] = { ...d, equity: netDebt !== undefined ? d.ev - netDebt : null };
      }
      if (!secErr.수익.length) {
        inc = { fcf, dr, g, res };
        out.approaches.수익 = { 설명: 'DCF(잉여현금흐름 할인 + 영구성장). 특허 가치 포함', scenarios: res, 순부채반영: netDebt !== undefined };
        if (netDebt === undefined) warnings.push('순부채(netDebt)가 없어 수익접근은 기업가치(EV)까지만 계산하고 지분가치는 계산하지 않았습니다.');
        for (const s of SC) if (res[s].tvShare > 0.75) { warnings.push(`수익접근(${s}): 가치의 ${(res[s].tvShare * 100).toFixed(0)}%가 영구성장(잔존가치)에서 나옵니다. 영구성장률·할인율 가정에 크게 의존합니다.`); break; }
        // 민감도 격자(기준)
        const rd = [-0.02, -0.01, 0, 0.01, 0.02], gd = [-0.01, -0.005, 0, 0.005, 0.01];
        out.sensitivity.dcf = { base: { r: dr.기준, g: g.기준 }, rows: rd.map((a) => ({ dr: dr.기준 + a, cells: gd.map((b) => { const x = dcf(fcf.기준, dr.기준 + a, g.기준 + b, mid); return x ? x.ev : null; }) })), gCols: gd.map((b) => g.기준 + b) };
        const baseEv = res.기준.ev, pct = (x) => (x === null ? null : ((x - baseEv) / baseEv) * 100);
        const up = dcf(fcf.기준, dr.기준 + 0.01, g.기준, mid), dn = dcf(fcf.기준, dr.기준 - 0.01, g.기준, mid);
        const gu = dcf(fcf.기준, dr.기준, g.기준 + 0.005, mid), gd2 = dcf(fcf.기준, dr.기준, g.기준 - 0.005, mid);
        const f10 = dcf(fcf.기준.map((x) => x * 1.1), dr.기준, g.기준, mid), f90 = dcf(fcf.기준.map((x) => x * 0.9), dr.기준, g.기준, mid);
        out.sensitivity.drivers = [
          { name: '할인율 ±1%p', low: pct(up?.ev ?? null), high: pct(dn?.ev ?? null) },
          { name: '영구성장률 ±0.5%p', low: pct(gd2?.ev ?? null), high: pct(gu?.ev ?? null) },
          { name: '추정 현금흐름 ±10%', low: pct(f90.ev), high: pct(f10.ev) },
        ].sort((a, b) => Math.abs(b.high - b.low) - Math.abs(a.high - a.low));
      }
    }
  }

  // ── 시장접근(멀티플) ────────────────────────────────────────────
  if (raw.market?.multiples?.length) {
    const items = [];
    raw.market.multiples.forEach((m, i) => {
      const nm = m.name || `멀티플${i + 1}`, e = [];
      const mult = triple(A(m.multiple, `${nm} 배수`, reg), `${nm} 배수`, e);
      if (!['EV', 'Equity'].includes(m.kind)) e.push(`${nm}: kind는 "EV" 또는 "Equity"여야 합니다.`);
      let mv = A(m.metricValue, `${nm} 적용 지표값`, reg);
      if (mv === undefined && stmt.values[m.metric]) mv = stmt.values[m.metric].cur;
      if (!Number.isFinite(mv)) e.push(`${nm}: 적용 지표(${m.metric || '없음'})의 값이 없습니다. metricValue를 입력하거나 재무제표에 있는 지표(매출액/영업이익/당기순이익)를 쓰세요.`);
      if (!m.source) warnings.push(`${nm}: 비교 기업 배수의 출처(source)가 없습니다. 근거 없는 가정입니다.`);
      if (e.length) { secErr.시장.push(...e); return; }
      const res = {};
      for (const s of SC) { const v = mv * mult[s]; res[s] = { value: v, equity: m.kind === 'Equity' ? v : netDebt !== undefined ? v - netDebt : null }; }
      items.push({ name: nm, kind: m.kind, metric: m.metric, metricValue: mv, source: m.source || '', res });
    });
    if (items.length) { out.approaches.시장 = { 설명: '비교 기업 배수. 특허 가치 포함', items }; }
  }

  // ── 자산접근(조정 순자산) ──────────────────────────────────────
  let book = A(raw.bookEquity, '장부 순자산(자본총계)', reg);
  if (book === undefined && val('자본총계') !== undefined) book = val('자본총계');
  if (book !== undefined || raw.netAssetAdjustments?.length || out.ips.length) {
    if (book === undefined) secErr.자산.push('장부 순자산(재무제표의 자본총계 또는 bookEquity)이 필요합니다.');
    else {
      const adj = [];
      (raw.netAssetAdjustments || []).forEach((a, i) => {
        const nm = a.name || `조정${i + 1}`, e = [];
        const t = triple(A(a.amount, `순자산 조정: ${nm}`, reg), `조정 ${nm}`, e);
        if (!a.source && !a.amount?.source) warnings.push(`순자산 조정 "${nm}": 근거(감정평가서 등)가 없습니다.`);
        if (e.length) secErr.자산.push(...e); else adj.push({ name: nm, amount: t });
      });
      const res = {};
      for (const s of SC) {
        const items = [{ name: '장부 순자산', amount: book }, ...adj.map((a) => ({ name: a.name, amount: a.amount[s] })),
          ...out.ips.map((x) => ({ name: `특허 재평가: ${x.name} (공정가치 − 장부가)`, amount: x.value[s] - (x.bookValue || 0) }))];
        res[s] = { equity: items.reduce((a, x) => a + x.amount, 0), items };
      }
      out.approaches.자산 = { 설명: '장부 순자산 + 공정가치 조정 + 특허 재평가', scenarios: res };
      if (book <= 0) warnings.push('장부 순자산이 0 이하(자본잠식 가능)입니다.');
    }
  }
  for (const [k, v] of Object.entries(secErr)) if (v.length) errors.push(...v.map((x) => `[${k}] ${x}`));

  if (!Object.keys(out.approaches).length) { out.blocked = true; errors.push('계산 가능한 접근법이 없습니다. 위 오류를 해결하거나 최소 한 섹션(income / market / netAssetAdjustments·ips)을 입력하세요.'); return out; }

  // 특허 민감도
  out.sensitivity.ip = out.ips.length ? ips.filter((ip) => ipRes[ip.name]).map((ip) => ({
    name: ip.name, royaltyMult: [0.5, 0.75, 1, 1.25, 1.5], discountShift: [-0.02, 0, 0.02],
    cells: [-0.02, 0, 0.02].map((d) => [0.5, 0.75, 1, 1.25, 1.5].map((m) => ipValue(ip, '기준', vd, { royaltyMult: m, discountShift: d, mid }).value)),
  })) : [];

  // ── 정합성 점검 ───────────────────────────────────────────────
  const equities = (s) => {
    const x = [];
    if (out.approaches.자산) x.push(['자산접근', out.approaches.자산.scenarios[s].equity]);
    if (out.approaches.수익 && out.approaches.수익.scenarios[s].equity !== null) x.push(['수익접근(DCF)', out.approaches.수익.scenarios[s].equity]);
    (out.approaches.시장?.items || []).forEach((it) => { if (it.res[s].equity !== null) x.push([`시장접근: ${it.name}`, it.res[s].equity]); });
    return x;
  };
  for (const s of SC) {
    const eq = equities(s);
    out.reconciliation.push({ scenario: s, values: eq, min: eq.length ? Math.min(...eq.map((x) => x[1])) : null, max: eq.length ? Math.max(...eq.map((x) => x[1])) : null });
  }
  const rb = out.reconciliation.find((x) => x.scenario === '기준');
  if (rb.values.length >= 2 && rb.min > 0 && rb.max / rb.min > 2) out.hypotheses.push({ id: 'V-GAP', hypothesis: `접근법 간 지분가치가 ${(rb.max / rb.min).toFixed(1)}배 벌어져 있어, 일부 가정이 현실과 동떨어져 있을 가능성`, evidence: rb.values.map((x) => `${x[0]} ${r0(x[1])}`).join(' / '), verify: '가장 높은/낮은 접근법의 핵심 가정(할인율, 귀속 매출, 배수의 비교 기업 선정)을 근거 자료와 대조하고, 괴리가 큰 가정부터 재검토' });
  if (out.approaches.수익 && out.ips.length) {
    for (const s of SC) {
      const ev = out.approaches.수익.scenarios[s].ev, share = ipTotal(s) / ev;
      if (share > 1) out.hypotheses.push({ id: `V-DC-${s}`, severity: '오류급', hypothesis: `특허 가치 합계가 기업가치(DCF)보다 큼(${(share * 100).toFixed(0)}%) — 귀속 매출이 기업 전체 현금흐름과 모순되거나 이중 계상일 가능성`, evidence: `${s}: 특허 합계 ${r0(ipTotal(s))} vs DCF 기업가치 ${r0(ev)}`, verify: '특허별 귀속 매출의 합이 기업 추정 매출을 넘지 않는지, 같은 매출을 여러 특허에 중복 귀속하지 않았는지 확인' });
      else if (share > 0.5) out.hypotheses.push({ id: `V-DC-${s}`, hypothesis: `특허 가치 합계가 기업가치의 ${(share * 100).toFixed(0)}%로 비중이 매우 큼 — 귀속 매출 또는 로열티율이 과대일 가능성`, evidence: `${s}: 특허 합계 ${r0(ipTotal(s))} vs DCF 기업가치 ${r0(ev)}`, verify: '로열티율을 업종 실제 라이선스 계약 사례와 비교하고, 제품 매출 중 해당 특허 기여분(기술 기여도) 근거 확인' });
    }
  }
  if (out.approaches.수익 && out.sensitivity.drivers) {
    const d = out.sensitivity.drivers[0];
    out.hypotheses.push({ id: 'V-DRV', hypothesis: `기업가치(기준)를 가장 크게 좌우하는 가정은 "${d.name}" (${d.low.toFixed(1)}% ~ +${d.high.toFixed(1)}%) — 이 가정의 근거를 강화하는 것이 결과의 신뢰도를 높이는 가장 효과적인 방법일 가능성`, evidence: out.sensitivity.drivers.map((x) => `${x.name}: ${x.low.toFixed(1)}% ~ ${x.high.toFixed(1)}%`).join(' / '), verify: '해당 가정에 대해 외부 근거(동종 업종 자료, 계약 사례, 실적 추이)를 확보하고 출처를 가정 등록부에 기록' });
  }
  for (const x of out.ips) {
    if (x.value.기준 > (x.bookValue || 0) * 1.5 && x.value.기준 > 0) out.hypotheses.push({ id: `V-IP-${x.name}`, hypothesis: `특허 "${x.name}"의 공정가치(기준 ${r0(x.value.기준)})가 장부가(${x.bookValue || 0})를 크게 웃돌아 장부 순자산이 경제적 가치를 과소 반영하고 있을 가능성${x.evidence.length ? '' : ' (단, 근거 자료가 없어 신뢰도 낮음)'}`, evidence: `비관 ${r0(x.value.비관)} / 기준 ${r0(x.value.기준)} / 낙관 ${r0(x.value.낙관)}`, verify: '① 청구항이 실제 제품·공정을 덮는지 변리사 검토 ② 회피 설계 가능성 ③ 귀속 매출 근거 ④ 동종 라이선스 로열티율 사례' });
    if (x.life < 3 && x.life > 0) out.hypotheses.push({ id: `V-EXP-${x.name}`, hypothesis: `특허 "${x.name}"의 남은 수명이 ${x.life.toFixed(1)}년이라 만료 이후 가치 공백이 생길 가능성`, evidence: `만료일 ${x.expiry}`, verify: '개량 특허·후속 출원·영업비밀 등 만료 이후 경쟁우위 유지 수단이 있는지 확인' });
  }
  const noSrc = reg.filter((x) => !x.source).length;
  if (noSrc) out.hypotheses.push({ id: 'V-SRC', hypothesis: `출처가 없는 가정 ${noSrc}개/${reg.length}개 — 외부 제출 시 결과를 방어하기 어려울 가능성`, evidence: reg.filter((x) => !x.source).map((x) => x.label).slice(0, 8).join(', ') + (noSrc > 8 ? ' …' : ''), verify: '각 가정에 {"value":…, "source":"…", "evidence":"…"} 형식으로 출처와 근거 자료를 기록' });
  out.noSourceCount = noSrc;
  if (raw.example || reg.some((x) => /예시/.test(x.source))) warnings.unshift('⚠ 가정의 출처가 "예시 가정(실제 아님)"입니다. 이 결과를 실제 판단이나 제출에 쓰지 마세요.');
  out.blocked = false;
  return out;
}

function template() {
  const trip = { value: { 비관: null, 기준: null, 낙관: null }, source: '', evidence: '' };
  const arr = { value: { 비관: [], 기준: [], 낙관: [] }, source: '', evidence: '' };
  return {
    _설명: '모든 값은 사용자가 근거와 함께 채웁니다. 이 프로그램은 어떤 기본값도 제공하지 않습니다. 사용하지 않는 섹션은 지우세요.',
    company: '', unit: '천원', valuationDate: 'YYYY-MM-DD', midYear: false,
    netDebt: { value: null, source: '', evidence: '' },
    income: { fcf: arr, discountRate: trip, terminalGrowth: trip },
    market: { multiples: [{ name: '비교기업 EV/영업이익', kind: 'EV', metric: '영업이익', multiple: trip, source: '' }] },
    netAssetAdjustments: [{ name: '', amount: { value: { 비관: null, 기준: null, 낙관: null }, source: '', evidence: '' } }],
    ips: [{ id: '', name: '', status: '등록', expiry: 'YYYY-MM-DD', economicLifeYears: null, probabilityOfGrant: null, taxRate: { value: null, source: '' }, bookValue: 0,
      revenue: arr, royaltyRate: trip, discountRate: trip, evidence: ['청구항-제품 대응 검토서', '귀속 매출 산정 근거'] }],
  };
}

const fmt = (x, d = 0) => (x === null || x === undefined ? '-' : Math.round(x * 10 ** d) / 10 ** d).toLocaleString('ko-KR');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function toMarkdown(r) {
  const L = ['# 기업가치 재평가 (범위 추정)', '', `> ${r.notice}`, `> ${r.doubleCountRule}`];
  r.warnings.forEach((w) => L.push(`> ${w}`));
  if (r.errors.length) { L.push('', '## 입력 오류'); r.errors.forEach((e) => L.push(`- ${e}`)); }
  if (r.blocked) return L.join('\n') + '\n';
  L.push('', `- 평가 기준일 ${r.valuationDate} · 금액 단위 ${r.unit} · 출처 없는 가정 ${r.noSourceCount}/${r.register.length}개`, '', '## 접근법별 범위 (지분가치 기준, 비관 / 기준 / 낙관)');
  for (const rec of r.reconciliation) L.push(`- ${rec.scenario}: ` + (rec.values.length ? rec.values.map((x) => `${x[0]} ${fmt(x[1])}`).join(' · ') : '비교 가능한 지분가치 없음'));
  if (r.approaches.수익) L.push('', '### 수익접근(DCF) 기업가치', ...SC.map((s) => `- ${s}: EV ${fmt(r.approaches.수익.scenarios[s].ev)} (잔존가치 비중 ${(r.approaches.수익.scenarios[s].tvShare * 100).toFixed(0)}%)`));
  if (r.approaches.자산) L.push('', '### 자산접근 구성 (기준)', ...r.approaches.자산.scenarios.기준.items.map((i) => `- ${i.name}: ${fmt(i.amount)}`));
  if (r.ips.length) { L.push('', '## 특허별 가치 (로열티 면제법)'); r.ips.forEach((x) => L.push(`- ${x.name} [${x.status}, 만료 ${x.expiry}, 잔여 ${x.life.toFixed(1)}년]: ${fmt(x.value.비관)} / ${fmt(x.value.기준)} / ${fmt(x.value.낙관)} (장부가 ${fmt(x.bookValue)}, 근거 자료 ${x.evidence.length}건)`)); }
  if (r.sensitivity.drivers) L.push('', '## 민감도 (기준 시나리오 기업가치 변화율)', ...r.sensitivity.drivers.map((d) => `- ${d.name}: ${d.low.toFixed(1)}% ~ +${d.high.toFixed(1)}%`));
  L.push('', '## 검증할 가설');
  if (!r.hypotheses.length) L.push('- 없음');
  r.hypotheses.forEach((h) => L.push(`- ${h.severity ? `[${h.severity}] ` : ''}${h.hypothesis}\n  - 근거: ${h.evidence}\n  - 검증: ${h.verify}`));
  L.push('', '## 가정 등록부 (출처·근거)');
  r.register.forEach((a) => L.push(`- ${a.label}: ${JSON.stringify(a.value)} — 출처: ${a.source || '**없음**'}${a.evidence ? `, 근거: ${a.evidence}` : ''}`));
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const notes = [r.notice, r.doubleCountRule, ...r.warnings, ...r.errors.map((e) => '[오류] ' + e)];
  const head = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>기업가치 재평가</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff;margin-bottom:12px}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:right;vertical-align:top}th:first-child,td:first-child{text-align:left}th{background:#eef0f4;font-size:12px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.err{background:#fdecea;border-color:#b3261e}.l{text-align:left}small{color:#5a6475}
</style></head><body><main><h1>기업가치 재평가 (범위 추정)</h1><small>${esc(r.company)} · 기준일 ${esc(r.valuationDate || '')} · 단위 ${esc(r.unit || '')}</small>
${notes.map((n) => `<div class="note${/오류|예시 가정/.test(n) ? ' err' : ''}">${esc(n)}</div>`).join('')}`;
  if (r.blocked) return head + '</main></body></html>';
  const rec = `<table><tr><th>접근법 (지분가치)</th>${SC.map((s) => `<th>${s}</th>`).join('')}</tr>${[...new Set(r.reconciliation.flatMap((x) => x.values.map((v) => v[0])))].map((name) => `<tr><td>${esc(name)}</td>${r.reconciliation.map((x) => `<td>${fmt(x.values.find((v) => v[0] === name)?.[1])}</td>`).join('')}</tr>`).join('')}</table>`;
  const ip = r.ips.length ? `<h2>특허별 가치</h2><table><tr><th>특허</th><th>잔여(년)</th><th>장부가</th>${SC.map((s) => `<th>${s}</th>`).join('')}<th>근거 자료</th></tr>${r.ips.map((x) => `<tr><td>${esc(x.name)}<br><small>${esc(x.status)} · 만료 ${esc(x.expiry)}</small></td><td>${x.life.toFixed(1)}</td><td>${fmt(x.bookValue)}</td>${SC.map((s) => `<td>${fmt(x.value[s])}</td>`).join('')}<td>${x.evidence.length}건</td></tr>`).join('')}</table>` : '';
  const sd = r.sensitivity.dcf ? `<h2>민감도: 기업가치(DCF, 기준) — 할인율 × 영구성장률</h2><table><tr><th>할인율＼성장률</th>${r.sensitivity.dcf.gCols.map((g) => `<th>${(g * 100).toFixed(1)}%</th>`).join('')}</tr>${r.sensitivity.dcf.rows.map((row) => `<tr><td>${(row.dr * 100).toFixed(1)}%</td>${row.cells.map((c) => `<td>${fmt(c)}</td>`).join('')}</tr>`).join('')}</table>` : '';
  const hyp = r.hypotheses.map((h) => `<tr><td class="l">${h.severity ? `<b>[${esc(h.severity)}]</b> ` : ''}${esc(h.hypothesis)}<br><small>${esc(h.evidence)}</small></td><td class="l">${esc(h.verify)}</td></tr>`).join('');
  const reg = r.register.map((a) => `<tr><td>${esc(a.label)}</td><td class="l"><small>${esc(JSON.stringify(a.value))}</small></td><td class="l">${a.source ? esc(a.source) : '<b style="color:#b3261e">없음</b>'}</td><td class="l">${esc(a.evidence)}</td></tr>`).join('');
  return head + `<h2>접근법별 범위</h2>${rec}${ip}${sd}<h2>검증할 가설 (${r.hypotheses.length}건)</h2><table><tr><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table><h2>가정 등록부 (출처 없음 ${r.noSourceCount}/${r.register.length})</h2><table><tr><th>가정</th><th>값</th><th>출처</th><th>근거</th></tr>${reg}</table></main></body></html>`;
}

module.exports = { run, template, toMarkdown, toHtml };
