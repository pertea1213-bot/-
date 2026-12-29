'use strict';
const { normKey, truncate } = require('../util');

const num = (s) => {
  const m = String(s).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};
const TOTAL_ROW = /(합계|총점|총계|소계|total)/i;

function snippets(docs, aliases, max = 2) {
  const keys = aliases.map(normKey).filter(Boolean);
  const out = [];
  for (const d of docs) {
    for (const line of d.text.split('\n')) {
      const k = normKey(line);
      if (keys.some((a) => k.includes(a))) { out.push(`${d.name}: "${truncate(line.trim(), 100)}"`); if (out.length >= max) return out; }
    }
  }
  return out;
}

function findColumns(tables, aliases) {
  const keys = aliases.map(normKey);
  const hits = [];
  for (const t of tables) {
    // 머리글 행: 앞쪽 5행 중 별칭이 가장 많이 걸리는 행
    for (let h = 0; h < Math.min(5, t.rows.length); h++) {
      const idx = t.rows[h].findIndex((c) => keys.some((a) => a && normKey(c).includes(a)));
      if (idx >= 0) { hits.push({ sheet: t.sheet, header: t.rows[h][idx], idx, dataRows: t.rows.slice(h + 1) }); break; }
    }
  }
  return hits;
}

/** status: 충족(문서에서 확인됨) | 부분 | 불일치 | 미확인(문서에서 못 찾음 — 없다는 뜻이 아님) */
function evaluate(req, docs) {
  const c = req.check;
  const tables = docs.flatMap((d) => d.tables);
  if (c.type === 'keyword') {
    const ev = snippets(docs, c.any);
    return ev.length ? { status: '충족', evidence: ev, confidence: 'medium' } : { status: '미확인', evidence: [`탐지어 ${c.any.length}개(${c.any.slice(0, 4).join(', ')}…) 미검출`], confidence: 'low' };
  }
  const cols = findColumns(tables, c.any);
  if (c.type === 'column') {
    if (!cols.length) return { status: '미확인', evidence: [`머리글에 ${c.any.slice(0, 4).join('/')} 중 어느 것도 없는 표만 있음`], confidence: tables.length ? 'medium' : 'low' };
    const min = c.minFill ?? 0.8;
    const worst = cols.map((x) => {
      const vals = x.dataRows.filter((r) => r.some((v) => String(v).trim() !== ''));
      const filled = vals.filter((r) => String(r[x.idx] ?? '').trim() !== '').length;
      return { ...x, n: vals.length, filled, fill: vals.length ? filled / vals.length : 1 };
    }).sort((a, b) => a.fill - b.fill)[0];
    const msg = `${worst.sheet} "${worst.header}" 열: ${worst.filled}/${worst.n}행 작성 (${(worst.fill * 100).toFixed(0)}%)`;
    return worst.fill >= min ? { status: '충족', evidence: [msg], confidence: 'high' } : { status: '부분', evidence: [msg, `충족 기준 ${(min * 100).toFixed(0)}% 미만`], confidence: 'high' };
  }
  // sumEquals
  if (!cols.length) return { status: '미확인', evidence: [`${c.any.slice(0, 4).join('/')} 열을 가진 표를 찾지 못함`], confidence: tables.length ? 'medium' : 'low' };
  const tol = c.tolerance ?? 0.01;
  const results = cols.map((x) => {
    const body = x.dataRows.filter((r) => !r.some((v) => TOTAL_ROW.test(String(v))));
    const vals = body.map((r) => num(r[x.idx])).filter((v) => v !== null);
    return { sheet: x.sheet, header: x.header, n: vals.length, sum: Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100 };
  }).filter((r) => r.n > 0);
  if (!results.length) return { status: '미확인', evidence: ['해당 열에 숫자 값이 없음'], confidence: 'medium' };
  const bad = results.filter((r) => Math.abs(r.sum - c.target) > tol);
  const ev = results.map((r) => `${r.sheet} "${r.header}" 합계 ${r.sum} (${r.n}개 항목, 기준 ${c.target})`);
  return bad.length ? { status: '불일치', evidence: ev, confidence: 'high' } : { status: '충족', evidence: ev, confidence: 'high' };
}

const HYP = {
  미확인: (r) => r.ifMissing || `"${r.title}"이(가) 제도에 없거나, 있더라도 제공된 문서에 명시되어 있지 않을 가능성`,
  부분: (r) => `"${r.title}"은(는) 형식만 있고 실제 작성이 부실할 가능성`,
  불일치: (r) => `"${r.title}"이(가) 수치상 맞지 않아 평가 결과의 신뢰성이 훼손될 가능성`,
};
const WEIGHT = { 필수: 3, 권장: 1 };

function analyze(ref, docs) {
  const results = ref.requirements.map((req) => ({ req, ...evaluate(req, docs) }));
  const hypotheses = results.filter((r) => r.status !== '충족').map((r) => ({
    id: `H-${r.req.id}`, requirement: r.req.id, domain: r.req.domain, priority: r.req.priority, status: r.status,
    hypothesis: HYP[r.status](r.req), evidence: r.evidence, confidence: r.confidence,
    // 가설이 틀렸는지 가릴 방법. 기준 모델이 제공한 것을 우선, 없으면 일반 지침.
    verify: r.req.verify || (r.status === '미확인' ? '담당 부서/규정집에서 해당 내용이 있는지 확인하고, 있다면 표현을 탐지어에 추가해 재실행' : '해당 표/문서를 직접 열어 원인(누락·오입력·기준 불일치)을 확인'),
  })).sort((a, b) => (WEIGHT[b.priority] - WEIGHT[a.priority]) || (a.status === '불일치' ? -1 : 1) - (b.status === '불일치' ? -1 : 1));

  const score = (rs) => {
    const w = rs.reduce((x, r) => x + WEIGHT[r.req.priority], 0);
    const got = rs.reduce((x, r) => x + WEIGHT[r.req.priority] * (r.status === '충족' ? 1 : r.status === '부분' ? 0.5 : 0), 0);
    return { total: rs.length, met: rs.filter((r) => r.status === '충족').length, coverage: w ? Math.round((100 * got) / w) : null };
  };
  const categories = ref.categories.map((c) => {
    const domains = c.domains.map((d) => ({ id: d.id, name: d.name, ...score(results.filter((r) => r.req.domain === d.id)) }));
    const inCat = new Set(c.domains.map((d) => d.id));
    return { id: c.id, name: c.name, ...score(results.filter((r) => inCat.has(r.req.domain))), domains };
  });
  return { results, hypotheses, categories, coverage: score(results).coverage };
}

module.exports = { analyze, evaluate };
