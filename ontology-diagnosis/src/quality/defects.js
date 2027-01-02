'use strict';
const { normKey } = require('../util');
const { parseNum } = require('../finance/statements');
const { findHeader, isSummaryRow, isGuideSheet } = require('../tableutil');

const COLS = {
  total: ['생산수량', '생산량', '검사수량', '검사수', '검사량', '투입수량', '투입량', '작업수량', '처리량', '총수량', '수량', 'total', 'produced', 'inspected', 'qty'],
  good: ['양품수량', '양품수', '양품', '합격수량', '합격수', '합격', 'good', 'ok'],
  defects: ['불량수량', '불량수', '불량량', '불량건수', '불량개수', '불량품', '불량', '부적합수량', '부적합수', '부적합', 'defects', 'defect', 'ng', 'ng수량'],
  date: ['일자', '날짜', '생산일', '생산일자', '검사일', 'date'],
};
const DIMS = {
  공정: ['공정', '공정명', 'process', 'step'], 설비: ['설비', '설비명', '기계', '호기', 'machine', 'equipment'],
  작업자: ['작업자', '담당자', '작업자명', 'operator', 'worker'], 협력사: ['협력사', '공급사', '공급업체', '자재업체', 'vendor', 'supplier'],
  라인: ['라인', 'line'], 교대조: ['교대', '교대조', '근무조', 'shift'], 제품: ['제품', '품목', '모델', '제품명', 'product'],
};
const CFG = { minUnits: 100, minPooledDefects: 5, alpha: 0.05, maxCardinality: 50, confoundShare: 0.8, sigma: 3 };

const erf = (x) => {
  const s = Math.sign(x); x = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * x);
  return s * (1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x));
};
const pTwoSided = (z) => 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2)));
function wilson(k, n, z = 1.96) {
  const p = k / n, d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d, h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
/** Benjamini–Hochberg 보정 q값 */
function bh(ps) {
  const idx = ps.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]);
  const q = new Array(ps.length);
  let prev = 1;
  for (let r = idx.length - 1; r >= 0; r--) { prev = Math.min(prev, (idx[r][0] * idx.length) / (r + 1)); q[idx[r][1]] = prev; }
  return q;
}
const pct = (x) => `${(x * 100).toFixed(2)}%`;

const { findCol } = require('../tableutil');

function parseTable(rows) {
  const h = findHeader(rows, [COLS.defects]);
  if (!h) return null;
  const { head, body } = h;
  const ti = findCol(head, COLS.total), gi = findCol(head, COLS.good), di = findCol(head, COLS.defects);
  const dates = findCol(head, COLS.date);
  const tyi = findCol(head, require('./types').TYPE_COLS);
  const dims = Object.entries(DIMS).map(([name, al]) => ({ name, idx: findCol(head, al) })).filter((d) => d.idx >= 0 && d.idx !== tyi);
  const data = [];
  let summaries = 0;
  for (const r of body) {
    if (isSummaryRow(r)) { summaries++; continue; }
    const def = parseNum(r[di]);
    // 생산수량 열이 없고 양품수량이 있으면 분모 = 양품 + 불량
    const tot = ti >= 0 ? parseNum(r[ti]) : gi >= 0 && parseNum(r[gi]) !== null && def !== null ? parseNum(r[gi]) + def : null;
    if (def === null) continue;
    const dv = {};
    dims.forEach((d) => { const v = String(r[d.idx] ?? '').trim(); if (v) dv[d.name] = v; });
    data.push({ def, tot, dims: dv, type: tyi >= 0 ? String(r[tyi] ?? '').trim() : '', date: dates >= 0 ? String(r[dates] ?? '').trim().replace(/[./]/g, '-') : '' });
  }
  // 불량유형별로 나뉜 행: 같은 날짜·구분 안에서 "서로 다른 유형이 한 번씩" 나오고 생산수량이 같을 때만
  // 한 기록을 유형별로 쪼갠 것으로 보아 생산수량을 한 번만 센다. 같은 유형이 반복되면(같은 날 같은 설비의 여러 로트 등) 별개 기록이므로 그대로 더한다.
  let collapsed = 0;
  if (tyi >= 0 && ti >= 0) {
    const m = new Map();
    for (const r of data) {
      const k = `${r.date}\u0000${Object.entries(r.dims).map(([a, b]) => `${a}=${b}`).join('|')}`;
      (m.get(k) || m.set(k, []).get(k)).push(r);
    }
    const out = [];
    for (const g of m.values()) {
      const types = g.map((r) => r.type);
      const split = g.length > 1 && new Set(types).size === g.length && types.every(Boolean) && g.every((r) => r.tot === g[0].tot);
      if (split) { out.push({ def: g.reduce((a, r) => a + r.def, 0), tot: g[0].tot, dims: g[0].dims, type: '', date: g[0].date }); collapsed += g.length - 1; }
      else out.push(...g);
    }
    data.length = 0;
    data.push(...out);
  }
  return { hasTotal: ti >= 0 || gi >= 0, dims: dims.map((d) => d.name), data, summaries, goodBasis: ti < 0 && gi >= 0, collapsed };
}

function analyze(tables, cfg = {}) {
  const C = { ...CFG, ...cfg };
  const warnings = [];
  const parsed = tables.filter((t) => !isGuideSheet(t.sheet)).map((t) => parseTable(t.rows)).filter(Boolean);
  if (!parsed.length) return { ok: false, warnings: ['불량수량 열이 있는 표를 찾지 못했습니다. 필요한 열: 불량수량, 생산수량(또는 검사수량), 그리고 공정/설비/작업자/협력사 등 구분 열.'], hypotheses: [] };
  const col = parsed.reduce((a, p) => a + p.collapsed, 0);
  if (col) warnings.push(`불량유형별로 나뉜 행 ${col}개의 생산수량은 같은 날짜·구분에서 한 번만 집계했습니다(분모 중복 방지). 같은 날짜·구분에 같은 유형 행이 반복되는 경우는 별개 기록으로 보고 그대로 더했습니다.`);
  const sm = parsed.reduce((a, p) => a + p.summaries, 0);
  if (sm) warnings.push(`합계·소계 행 ${sm}개를 제외했습니다(이중 집계 방지).`);
  if (parsed.some((p) => p.goodBasis)) warnings.push('생산수량 열이 없어 분모를 양품수량 + 불량수량으로 계산했습니다.');
  const withTotal = parsed.filter((p) => p.hasTotal);
  if (!withTotal.length) return { ok: false, warnings: ['생산수량(분모) 열이 없어 불량 "가능성"(불량률)을 계산할 수 없습니다. 불량 건수만으로는 어디에 몰렸는지 알 수 없습니다(많이 만든 곳이 불량도 많은 것이 당연하므로).'], hypotheses: [] };
  const rows = withTotal.flatMap((p) => p.data).filter((r) => r.tot !== null && r.tot > 0 && r.def >= 0 && r.def <= r.tot);
  const dropped = withTotal.flatMap((p) => p.data).length - rows.length;
  if (dropped) warnings.push(`생산수량이 없거나 불량수량이 생산수량을 넘는 행 ${dropped}개를 제외했습니다.`);
  const N = rows.reduce((a, r) => a + r.tot, 0), K = rows.reduce((a, r) => a + r.def, 0);
  if (!rows.length) return { ok: false, warnings: [...warnings, '데이터 행이 없습니다(머리글만 있는 빈 양식인지 확인하세요).'], hypotheses: [] };
  if (!N || K === 0) return { ok: true, overall: { units: N, defects: K, rate: 0 }, warnings: [...warnings, '불량이 0건이라 비교할 대상이 없습니다.'], hypotheses: [], groups: [], periods: [] };

  const dimNames = [...new Set(withTotal.flatMap((p) => p.dims))];
  const tests = [], skipped = [];
  for (const dim of dimNames) {
    const by = new Map();
    for (const r of rows) { const v = r.dims[dim]; if (!v) continue; const g = by.get(v) || { n: 0, k: 0 }; g.n += r.tot; g.k += r.def; by.set(v, g); }
    if (by.size > C.maxCardinality) { skipped.push(`${dim}(값 ${by.size}종 — 로트번호 같은 식별자로 보여 제외)`); continue; }
    if (by.size < 2) continue;
    const dn = [...by.values()].reduce((a, g) => a + g.n, 0), dk = [...by.values()].reduce((a, g) => a + g.k, 0);
    for (const [v, g] of by) {
      const n2 = dn - g.n, k2 = dk - g.k;
      const p = (g.k + k2) / (g.n + n2);
      const ok = g.n >= C.minUnits && n2 >= C.minUnits && g.k + k2 >= C.minPooledDefects && p > 0 && p < 1;
      if (!ok) { tests.push({ dim, value: v, n: g.n, k: g.k, rate: g.k / g.n, insufficient: true }); continue; }
      const se = Math.sqrt(p * (1 - p) * (1 / g.n + 1 / n2));
      const z = (g.k / g.n - k2 / n2) / se;
      tests.push({ dim, value: v, n: g.n, k: g.k, rate: g.k / g.n, ci: wilson(g.k, g.n), restRate: k2 / n2, rr: k2 ? g.k / g.n / (k2 / n2) : null, p: pTwoSided(z), z });
    }
  }
  const valid = tests.filter((t) => !t.insufficient);
  bh(valid.map((t) => t.p)).forEach((q, i) => { valid[i].q = q; });
  const insufficient = tests.filter((t) => t.insufficient).length;

  const confoundRefs = (t) => {
    const sub = rows.filter((r) => r.dims[t.dim] === t.value);
    const refs = [];
    for (const e of dimNames.filter((x) => x !== t.dim)) {
      const m = new Map();
      sub.forEach((r) => { if (r.dims[e]) m.set(r.dims[e], (m.get(r.dims[e]) || 0) + r.tot); });
      const tot = [...m.values()].reduce((a, b) => a + b, 0);
      if (!tot) continue;
      const [top, share] = [...m].sort((a, b) => b[1] - a[1])[0].map((x, i) => (i ? x / tot : x));
      const overallVals = new Set(rows.map((r) => r.dims[e]).filter(Boolean));
      if (share >= C.confoundShare && overallVals.size >= 2) refs.push({ dim: e, value: top, share, text: `${t.dim}=${t.value} 생산량의 ${(share * 100).toFixed(0)}%가 ${e}=${top}에 몰려 있어 두 요인의 효과를 이 데이터만으로는 구분할 수 없음` });
    }
    return refs;
  };
  const confound = (t) => confoundRefs(t).map((x) => x.text);

  // 다른 '집중' 요인의 데이터를 빼고 다시 검정: 차이가 사라지면 그 요인에 딸려 높아 보였을 가능성
  const stat = (subset, dim, value) => {
    let n = 0, k = 0, n2 = 0, k2 = 0;
    for (const r of subset) { const v = r.dims[dim]; if (!v) continue; if (v === value) { n += r.tot; k += r.def; } else { n2 += r.tot; k2 += r.def; } }
    if (n < C.minUnits || n2 < C.minUnits) return null;
    const p = (k + k2) / (n + n2);
    if (!(p > 0 && p < 1)) return null;
    return { rate: k / n, rest: k2 / n2, p: pTwoSided((k / n - k2 / n2) / Math.sqrt(p * (1 - p) * (1 / n + 1 / n2))) };
  };
  const hot = valid.filter((x) => x.q < C.alpha && x.rate > x.restRate);
  const explainRefs = (t) => hot.filter((u) => u.dim !== t.dim).flatMap((u) => {
    const st = stat(rows.filter((r) => r.dims[u.dim] !== u.value), t.dim, t.value);
    if (st === null) return [{ dim: u.dim, value: u.value, explained: false, text: `${u.dim} "${u.value}"를 제외하면 비교할 표본이 남지 않아 두 요인을 구분할 수 없음` }];
    if (st.p >= C.alpha || st.rate <= st.rest) return [{ dim: u.dim, value: u.value, explained: true, text: `${u.dim} "${u.value}"의 데이터를 제외하면 이 차이가 유의하지 않음 → 실제 원인은 ${u.dim} "${u.value}" 쪽이고 이 항목은 딸려 높아 보이는 것일 수 있음` }];
    return [];
  });
  const explainedBy = (t) => explainRefs(t).map((x) => x.text);

  const hypotheses = [];
  for (const t of valid.filter((x) => x.q < C.alpha).sort((a, b) => a.q - b.q)) {
    if (t.rate > t.restRate) {
      hypotheses.push({
        kind: '집중', dim: t.dim, value: t.value, rate: t.rate, ci: t.ci, restRate: t.restRate, rr: t.rr, q: t.q, units: t.n, defects: t.k,
        hypothesis: `${t.dim} "${t.value}"에서 불량이 다른 ${t.dim}보다 집중적으로 발생하는 구조적 원인이 있을 가능성`,
        evidence: `불량률 ${pct(t.rate)} (95% 신뢰구간 ${pct(t.ci[0])}~${pct(t.ci[1])}, ${t.n}개 중 ${t.k}개) vs 나머지 ${pct(t.restRate)}${t.rr ? `, ${t.rr.toFixed(1)}배` : ''}, 다중비교 보정 q=${t.q.toFixed(4)}`,
        verify: `${t.dim} "${t.value}"의 최근 변경 이력(조건·치구·작업표준·자재 로트) 대조 → 동일 조건 시료 재측정 → 5Why/특성요인도로 원인 후보 좁히기. 원인을 제거한 뒤 불량률이 나머지 수준으로 내려가는지 확인`,
        caveats: ['상관이며 인과가 아님', ...confound(t), ...explainedBy(t)],
        explainedBy: explainRefs(t).filter((x) => x.explained).map(({ dim, value }) => ({ dim, value })),
        overlaps: [...confoundRefs(t), ...explainRefs(t).filter((x) => !x.explained)].map(({ dim, value }) => ({ dim, value })),
      });
    } else {
      hypotheses.push({ kind: '우수', dim: t.dim, value: t.value, rate: t.rate, ci: t.ci, restRate: t.restRate, q: t.q, units: t.n, defects: t.k,
        hypothesis: `${t.dim} "${t.value}"은(는) 불량이 유의하게 낮음 — 다른 곳에 이식할 수 있는 운영 방식이 있을 가능성`,
        evidence: `불량률 ${pct(t.rate)} (${pct(t.ci[0])}~${pct(t.ci[1])}) vs 나머지 ${pct(t.restRate)}, q=${t.q.toFixed(4)}`,
        verify: '해당 대상의 작업표준·점검 방식·자재 조건을 불량이 높은 곳과 비교', caveats: confound(t), overlaps: confoundRefs(t).map(({ dim, value }) => ({ dim, value })) });
    }
  }

  // 관계도용 데이터: 열(차원)별 값과, 인접 열 값 조합의 불량률
  const order = Object.keys(DIMS).filter((d) => dimNames.includes(d));
  const nodeStatus = (t) => (t.insufficient ? 'insufficient' : t.q < C.alpha ? (t.rate > t.restRate ? 'hot' : 'good') : 'neutral');
  const explained = new Set(hypotheses.filter((h) => h.kind === '집중' && (h.caveats || []).some((c) => c.includes('딸려'))).map((h) => `${h.dim}\u0000${h.value}`));
  const gdims = order.map((name) => ({ name, nodes: tests.filter((t) => t.dim === name).map((t) => ({ value: t.value, units: t.n, defects: t.k, rate: t.rate, status: nodeStatus(t), explained: explained.has(`${name}\u0000${t.value}`) })).sort((a, b) => b.units - a.units) })).filter((d) => d.nodes.length);
  const gpairs = [];
  for (let i = 0; i + 1 < gdims.length; i++) {
    const A = gdims[i].name, B = gdims[i + 1].name, m = new Map();
    for (const r of rows) {
      if (!r.dims[A] || !r.dims[B]) continue;
      const k = `${r.dims[A]}\u0000${r.dims[B]}`, g = m.get(k) || { units: 0, defects: 0 };
      g.units += r.tot; g.defects += r.def; m.set(k, g);
    }
    for (const [k, g] of m) {
      if (g.units < C.minUnits) continue;
      const [va, vb] = k.split('\u0000');
      if (gdims[i].nodes.some((n) => n.value === va) && gdims[i + 1].nodes.some((n) => n.value === vb)) gpairs.push({ a: { dim: A, value: va }, b: { dim: B, value: vb }, units: g.units, defects: g.defects, rate: g.defects / g.units });
    }
  }

  // 기간별 p-관리도 (월)
  const periods = [];
  const pk = (d) => (/^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : null);
  const byP = new Map();
  rows.forEach((r) => { const k = pk(r.date); if (!k) return; const g = byP.get(k) || { n: 0, k: 0 }; g.n += r.tot; g.k += r.def; byP.set(k, g); });
  const pbar = K / N;
  for (const [k, g] of [...byP].sort()) {
    const ucl = pbar + C.sigma * Math.sqrt((pbar * (1 - pbar)) / g.n);
    const out = g.n >= C.minUnits && g.k / g.n > ucl;
    periods.push({ period: k, units: g.n, defects: g.k, rate: g.k / g.n, ucl, out });
    if (out) hypotheses.push({ kind: '기간', dim: '기간', value: k, rate: g.k / g.n, units: g.n, defects: g.k,
      hypothesis: `${k}에 평소와 다른 불량 증가 원인(자재 로트, 설비 상태, 공정 변경 등)이 있었을 가능성`,
      evidence: `불량률 ${pct(g.k / g.n)} > 관리상한 ${pct(ucl)} (평균 ${pct(pbar)}, ${C.sigma}σ)`,
      verify: `${k}의 공정·자재·설비 변경 이력과 불량 발생 일자를 대조`, caveats: ['p-관리도는 변동이 과대하면 오경보가 잦음'] });
  }
  if (byP.size === 0) warnings.push('날짜 열이 없거나 인식되지 않아 기간별 추이는 분석하지 않았습니다.');
  if (skipped.length) warnings.push(`구분 열 제외: ${skipped.join(', ')}`);
  if (insufficient) warnings.push(`표본이 부족해 판단하지 못한 그룹 ${insufficient}개 (생산 ${C.minUnits}개 이상, 합산 불량 ${C.minPooledDefects}건 이상 필요). 결과 없음은 "문제 없음"이 아닙니다.`);
  warnings.push(`동시에 ${valid.length}개 그룹을 비교하므로 Benjamini–Hochberg로 보정했습니다 (기준 q<${C.alpha}). 구분 열끼리 겹치면(예: 특정 작업자가 한 설비만 담당) 요인을 분리할 수 없습니다.`);
  const hotSet = new Set(hypotheses.filter((h) => h.kind === '집중').map((h) => `${h.dim}\u0000${h.value}`));
  const ty = require('./types').analyzeTypes(tables, { DIMS, bh, pTwoSided, only: hotSet });
  return { ok: true, overall: { units: N, defects: K, rate: K / N, ci: wilson(K, N) }, warnings, hypotheses, groups: tests, periods, graph: { dims: gdims, pairs: gpairs, overall: K / N }, types: ty.ok ? ty : null };
}

function toMarkdown(r) {
  const L = ['# 불량 발생 집중도 분석 (가설)', ''];
  L.push('> 아래 "불량률"은 과거 기록에서 계산한 비율이며 미래 불량 확률의 예측이 아닙니다. 가설은 상관관계에서 나온 것으로, 원인이 확정된 것이 아닙니다.');
  r.warnings.forEach((w) => L.push(`> ${w}`));
  if (!r.ok) return L.join('\n') + '\n';
  L.push('', `- 전체: 생산 ${r.overall.units}개 중 불량 ${r.overall.defects}개 → **${pct(r.overall.rate)}**${r.overall.ci ? ` (95% 신뢰구간 ${pct(r.overall.ci[0])}~${pct(r.overall.ci[1])})` : ''}`, '', '## 검증할 가설');
  if (!r.hypotheses.length) L.push('- 통계적으로 유의하게 집중된 요인이 없습니다 (표본 부족 가능성 포함).');
  for (const h of r.hypotheses) {
    L.push(`- [${h.kind}] ${h.hypothesis}`, `  - 근거: ${h.evidence}`, `  - 검증: ${h.verify}`);
    (h.caveats || []).forEach((c) => L.push(`  - ⚠ ${c}`));
  }
  if (r.types) {
    L.push('', '## 불량 유형 (파레토)', '| 유형 | 건수 | 비중 | 누적 |', '|---|---|---|---|');
    r.types.types.slice(0, 12).forEach((t) => L.push(`| ${t.name} | ${t.count} | ${pct(t.share)} | ${pct(t.cum)} |`));
    if (r.types.types.length > 12) L.push(`| …외 ${r.types.types.length - 12}종 | | | |`);
    L.push('', '### 유형 관련 가설');
    if (!r.types.hypotheses.length) L.push('- 특정 요인에 치우친 불량 유형이 없습니다 (표본 부족 가능성 포함).');
    for (const h of r.types.hypotheses) { L.push(`- [${h.kind}] ${h.hypothesis}`, `  - 근거: ${h.evidence}`, `  - 검증: ${h.verify}`); (h.caveats || []).forEach((c) => L.push(`  - ⚠ ${c}`)); }
  }
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const { qualityGraph } = require('../viz/quality');
  const { CSS } = require('../viz/svg');
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hyp = r.hypotheses.map((h) => `<tr><td>${esc(h.kind)}</td><td>${esc(h.hypothesis)}<div class="ev">${esc(h.evidence)}</div>${(h.caveats || []).map((c) => `<div class="ev">⚠ ${esc(c)}</div>`).join('')}</td><td>${esc(h.verify)}</td></tr>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>불량 관계도</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1200px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.ev{color:#5a6475;font-size:12px;margin-top:4px}${CSS}</style></head><body><main>
<h1>불량 관계도와 가설</h1><div class="note">"불량률"은 과거 기록의 비율이며 미래 확률의 예측이 아닙니다. 가설은 상관관계에서 나온 것으로 원인이 확정된 것이 아닙니다.</div>
${r.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join('')}${r.ok ? qualityGraph(r).html : ''}
${r.ok && r.types ? `<h2>불량 유형 (파레토)</h2><table><tr><th>유형</th><th>건수</th><th>비중</th><th>누적</th></tr>${r.types.types.slice(0, 12).map((t) => `<tr><td>${esc(t.name)}</td><td>${t.count}</td><td>${pct(t.share)}</td><td>${pct(t.cum)}</td></tr>`).join('')}</table>${r.types.hypotheses.length ? `<table><tr><th>구분</th><th>가설과 근거</th><th>검증 방법</th></tr>${r.types.hypotheses.map((h) => `<tr><td>${esc(h.kind)}</td><td>${esc(h.hypothesis)}<div class="ev">${esc(h.evidence)}</div>${(h.caveats || []).map((c) => `<div class="ev">⚠ ${esc(c)}</div>`).join('')}</td><td>${esc(h.verify)}</td></tr>`).join('')}</table>` : ''}` : ''}
${r.ok ? `<h2>검증할 가설 (${r.hypotheses.length}건)</h2>${r.hypotheses.length ? `<table><tr><th>구분</th><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table>` : '<p>통계적으로 유의하게 집중된 요인이 없습니다 (표본 부족 가능성 포함).</p>'}` : ''}</main></body></html>`;
}

module.exports = { analyze, toMarkdown, toHtml, wilson, bh, pTwoSided };
