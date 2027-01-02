'use strict';
/* 불량 유형 분석: 파레토 + "어느 요인에서 어느 유형이 두드러지는가". 분모(생산수량) 없이 불량 구성비만으로 검정한다. */
const { findHeader, findCol, isSummaryRow, isGuideSheet } = require('../tableutil');
const { parseNum } = require('../finance/statements');

const TYPE_COLS = ['불량유형', '불량 유형', '불량명', '불량종류', '불량내용', '불량항목', '불량코드', '불량사유', '결함유형', '결함종류', '결함', 'defecttype', 'defectcode', 'defectname', 'ngtype', 'ngcode'];
const DEF_COLS = ['불량수량', '불량수', '불량량', '불량건수', '불량개수', '불량품', '불량', '부적합수량', '부적합수', 'defects', 'defect', 'ng', 'ng수량', '수량'];
const CFG = { alpha: 0.05, minDefectsPerValue: 30, minTypeCount: 10, minRatio: 1.5, vitalShare: 0.8, topShare: 0.3 };

function parseRows(tables, DIMS) {
  const out = [];
  for (const t of tables) {
    if (isGuideSheet(t.sheet)) continue;
    const h = findHeader(t.rows, [TYPE_COLS, DEF_COLS]);
    if (!h) continue;
    const ti = findCol(h.head, TYPE_COLS), di = findCol(h.head, DEF_COLS);
    const dims = Object.entries(DIMS).map(([name, al]) => ({ name, idx: findCol(h.head, al) })).filter((d) => d.idx >= 0 && d.idx !== ti);
    for (const r of h.body) {
      if (isSummaryRow(r)) continue;
      const def = parseNum(r[di]), type = String(r[ti] ?? '').trim();
      if (def === null || def <= 0 || !type) continue;
      const dv = {};
      dims.forEach((d) => { const v = String(r[d.idx] ?? '').trim(); if (v) dv[d.name] = v; });
      out.push({ type, def, dims: dv });
    }
  }
  return out;
}

/**
 * only: 유형 집중을 검정할 대상 집합(Set<`${dim}\u0000${value}`>) — 불량률이 유의하게 높은 요인만.
 * 구성비는 상대 비교라서 불량이 한 곳에 몰리면 나머지 곳은 다른 유형 비중이 커 보이는 착시가 생긴다.
 */
function analyzeTypes(tables, { DIMS, bh, pTwoSided, only = null }, cfg = {}) {
  const C = { ...CFG, ...cfg };
  const rows = parseRows(tables, DIMS);
  if (!rows.length) return { ok: false, warnings: ['불량 유형 열이 있는 표를 찾지 못했습니다(열 이름 예: 불량유형, 불량명, 불량코드).'], types: [], hypotheses: [] };
  const warnings = [];
  const by = new Map();
  rows.forEach((r) => by.set(r.type, (by.get(r.type) || 0) + r.def));
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  let cum = 0;
  const types = [...by].sort((a, b) => b[1] - a[1]).map(([name, count]) => { cum += count; return { name, count, share: count / total, cum: cum / total }; });
  if (types.length > 40) warnings.push(`불량 유형이 ${types.length}종이라 코드 체계가 세분화되어 있습니다. 유형을 대분류(치수·외관·기능 등)로 묶으면 비교가 쉬워집니다.`);
  const vital = types.filter((t, i) => i === 0 || types[i - 1].cum < C.vitalShare);
  const hypotheses = [];

  // 유형 × 요인: 해당 요인 값의 불량 중 그 유형 비중이 나머지보다 높은가
  const tests = [];
  const dimNames = only ? [...new Set(rows.flatMap((r) => Object.keys(r.dims)))] : [];
  for (const dim of dimNames) {
    const vals = new Map();
    rows.forEach((r) => { const v = r.dims[dim]; if (v) { const g = vals.get(v) || { d: 0, t: new Map() }; g.d += r.def; g.t.set(r.type, (g.t.get(r.type) || 0) + r.def); vals.set(v, g); } });
    if (vals.size < 2 || vals.size > 50) continue;
    const D = [...vals.values()].reduce((a, g) => a + g.d, 0);
    for (const [v, g] of vals) {
      if (only && !only.has(`${dim}\u0000${v}`)) continue;
      const dr = D - g.d;
      if (g.d < C.minDefectsPerValue || dr < C.minDefectsPerValue) continue;
      for (const ty of types) {
        const k1 = g.t.get(ty.name) || 0, kr = ty.count - k1;
        if (k1 + kr < C.minTypeCount) continue;
        const p1 = k1 / g.d, p2 = kr / dr, p = (k1 + kr) / (g.d + dr);
        if (!(p > 0 && p < 1)) continue;
        const z = (p1 - p2) / Math.sqrt(p * (1 - p) * (1 / g.d + 1 / dr));
        tests.push({ dim, value: v, type: ty.name, k: k1, d: g.d, share: p1, restShare: p2, ratio: p2 > 0 ? p1 / p2 : Infinity, p: pTwoSided(z) });
      }
    }
  }
  bh(tests.map((t) => t.p)).forEach((q, i) => { tests[i].q = q; });
  const conc = tests.filter((t) => t.q < C.alpha && t.share > t.restShare && t.ratio >= C.minRatio).sort((a, b) => a.q - b.q);
  for (const t of conc) {
    hypotheses.push({ kind: '유형집중', dim: t.dim, value: t.value, type: t.type, share: t.share, restShare: t.restShare, q: t.q, defects: t.d,
      hypothesis: `${t.dim} "${t.value}"의 불량은 "${t.type}" 유형에 치우쳐 있어, 이 요인에 고유한 원인(해당 유형을 만드는 조건·동작)이 있을 가능성`,
      evidence: `${t.dim} ${t.value} 불량 ${t.d}건 중 "${t.type}" ${(t.share * 100).toFixed(0)}% vs 나머지 ${(t.restShare * 100).toFixed(0)}% (${Number.isFinite(t.ratio) ? t.ratio.toFixed(1) + '배, ' : ''}q=${t.q.toFixed(4)})`,
      verify: `${t.dim} "${t.value}"에서 나온 "${t.type}" 불량 실물을 확인해 발생 위치·형태의 공통점을 찾고, 그 유형을 만드는 공정 조건과 대조`,
      caveats: ['구성비 비교라서 이 요인의 불량 "건수"가 많다는 뜻이 아님(불량률 분석과 함께 볼 것)', '상관이며 인과가 아님'] });
  }
  const top = types[0];
  if (top && top.share >= C.topShare && types.length > 1) {
    hypotheses.push({ kind: '유형우세', type: top.name, share: top.share,
      hypothesis: `전체 불량의 ${(top.share * 100).toFixed(0)}%가 "${top.name}" 유형이므로, 이 유형을 줄이는 것이 불량률 개선의 가장 큰 지렛대일 가능성`,
      evidence: `"${top.name}" ${top.count}건 / 전체 ${total}건 (상위 ${vital.length}개 유형이 누적 ${(vital[vital.length - 1].cum * 100).toFixed(0)}%)`,
      verify: '해당 유형의 실물·발생 공정을 확인하고, 이 유형만 집중 분석해 개선 효과를 확인', caveats: ['건수 기준이며 유형별 비용·중요도(안전·고객 영향)는 다를 수 있음'] });
  }
  if (!only) warnings.push('불량률이 높은 요인 정보가 없어 유형 집중 검정은 생략했습니다(구성비만으로는 착시가 생김).');
  return { ok: true, total, types, vital: vital.map((t) => t.name), hypotheses, warnings, tests: tests.length };
}

module.exports = { analyzeTypes, TYPE_COLS };
