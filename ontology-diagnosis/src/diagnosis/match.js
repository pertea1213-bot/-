'use strict';
/* 신호 × 지식베이스 → 원인 가설 순위. 확률처럼 보이는 숫자는 내지 않고 강/중/약으로만 표시한다. */

const band = (s) => (s >= 0.8 ? '강' : s >= 0.5 ? '중' : '약');
const combine = (ws) => 1 - ws.reduce((a, w) => a * (1 - Math.min(w, 0.95)), 1);
const fill = (t, target) => String(t).replace(/\{target\}/g, target || '해당 대상');

function matches(trig, s) {
  if (trig.signal === 'hot') return s.type === 'hot' && (trig.dim === '*' || trig.dim === s.dim);
  if (trig.signal === 'defect-type') return s.type === 'defect-type' && (trig.match || []).some((k) => String(s.typeName).includes(k));
  if (trig.signal === 'ratio') return s.type === 'ratio' && trig.metric === s.metric && (!trig.status || trig.status.includes(s.status));
  if (trig.signal === 'pattern') return s.type === 'pattern' && trig.name === s.name;
  if (trig.signal === 'assess') return s.type === 'assess' && trig.item === s.item;
  if (trig.signal === 'gap') return s.type === 'gap' && trig.requirement === s.requirement && (!trig.status || trig.status.includes(s.status));
  return trig.signal === s.type;
}

/** answers: { "<causeId>@<target>" | "<causeId>": { q1: "yes"|"no" } } */
function rank(kb, signals, { answers = {}, gap = null, topN = 6, perTarget = 2 } = {}) {
  const usable = signals.filter((s) => s.type !== 'good');
  const inst = [];
  for (const c of kb.causes) {
    const hit = new Map(); // target -> signals
    const global = [];
    const aux = []; // 다른 종류 대상의 유형 신호: 대상 가설이 이미 있을 때만 보조 증거로 붙음
    const hotDims = c.triggers.filter((t) => t.signal === 'hot');
    for (const s of usable) {
      if (!c.triggers.some((t) => matches(t, s))) continue;
      // 유형 신호는 그 원인이 다루는 요인 종류(설비·공정…)의 대상에만 붙는다(설비 원인이 작업자에 붙는 어색함 방지)
      const foreign = s.type === 'defect-type' && s.target !== null && hotDims.length > 0 && !hotDims.some((t) => t.dim === '*' || t.dim === s.dim);
      if (foreign) aux.push(s);
      else if (s.target === null || s.type === 'diffuse') global.push(s);
      else (hit.get(s.target) || hit.set(s.target, []).get(s.target)).push(s);
    }
    if (hit.size) global.push(...aux);
    if (!hit.size && !global.length) continue;
    // aggregate: 여러 대상의 신호를 한 가설로 합친다(예: 제도 요건 여러 개가 한 원인을 가리킴)
    if (c.aggregate && hit.size) { global.push(...[...hit.values()].flat()); hit.clear(); }
    const groups = hit.size ? [...hit].map(([target, ss]) => ({ target, ss: [...ss, ...global] })) : [{ target: null, ss: global }];
    for (const g of groups) {
      const ans = { ...(answers[c.id] || {}), ...(answers[`${c.id}@${g.target}`] || {}) };
      // 종합 가설은 약한 증거를 여러 개 모았다고 강해지지 않도록 가장 강한 신호 + 소폭 가산으로 계산
      // 설문 신호만으로 이뤄진 종합 원인: 문항이 많이 낮을수록(범위), 더 낮을수록(정도) 강하게. 한 문항만 낮으면 약, 전부 0점이어도 설문만으로는 0.7(중)을 넘지 않는다.
      const assessOnly = c.aggregate && c.triggers.every((t) => t.signal === 'assess');
      const hitItems = assessOnly ? [...new Set(g.ss.filter((s) => s.type === 'assess').map((s) => s.item))] : [];
      let score = assessOnly && hitItems.length ? 0.2 + 0.5 * (hitItems.length / c.triggers.length) * (g.ss.filter((s) => s.type === 'assess').reduce((a, s) => a + s.weight, 0) / hitItems.length / 0.5) : c.aggregate ? Math.min(0.95, Math.max(...g.ss.map((s) => s.weight)) + Math.min(0.15, 0.05 * (g.ss.length - 1))) : combine(g.ss.map((s) => s.weight));
      const qs = c.confirm.map((q) => {
        const a = ans[q.id] ?? null;
        const state = a === null ? 'open' : a === q.supports ? 'supports' : 'contradicts';
        return { id: q.id, q: fill(q.q, g.target), answer: a, state };
      });
      const sup = qs.filter((x) => x.state === 'supports').length, con = qs.filter((x) => x.state === 'contradicts').length;
      score = Math.max(0, Math.min(0.99, score + 0.12 * sup - 0.25 * con));
      const excluded = con > 0 && con >= sup + 1 && con >= Math.ceil(qs.length / 2);
      const reqs = (c.requirements || []).map((id) => {
        const r = gap && gap.results.find((x) => x.req.id === id);
        return { id, title: r ? r.req.title : null, status: r ? r.status : '미점검' };
      });
      inst.push({
        causeId: c.id, category: c.category, name: c.name, description: c.description, target: g.target, score, strength: excluded ? '배제 후보' : band(score),
        signals: g.ss.map((s) => ({ type: s.type, label: s.label, fact: s.fact, note: s.note, status: s.status })), questions: qs,
        openQuestions: qs.filter((x) => x.state === 'open').length,
        directions: c.directions.map((d) => ({ horizon: d.horizon, action: fill(d.action, g.target), metric: fill(d.metric, g.target) })),
        cross: [...(c.cross || []), ...((c.related || []).length ? [`불량 데이터 진단의 원인 후보와 연결: ${c.related.join(', ')} (같은 약점이 불량 데이터에서도 보이면 우선순위를 올려 확인)`] : [])], requirements: reqs, related: c.related || [], source: c.source, status: c.status, excluded,
        weakEvidence: g.ss.every((s) => s.status === 'explained'),
      });
    }
  }
  inst.sort((a, b) => (a.excluded - b.excluded) || (b.score - a.score) || a.causeId.localeCompare(b.causeId) || String(a.target).localeCompare(String(b.target)));
  // 같은 대상에 후보가 몰려 경쟁 가설을 밀어내지 않도록 대상당 최대 perTarget개만 상위에 올린다
  const cnt = new Map(), top = [];
  for (const x of inst.filter((y) => !y.excluded)) {
    if (top.length >= topN) break;
    const k = x.target ?? '';
    if (x.target && (cnt.get(k) || 0) >= perTarget) continue;
    cnt.set(k, (cnt.get(k) || 0) + 1);
    top.push(x);
  }
  return { top, rest: inst.filter((x) => !top.includes(x)), all: inst };
}

module.exports = { rank, band };
