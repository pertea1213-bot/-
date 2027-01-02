'use strict';
/* 기존 분석 결과(quality/flow)를 공통 "신호"로 바꾼다. 신호 = 데이터가 확인한 사실. 원인은 여기서 말하지 않는다. */

const uniq = (a) => [...new Map(a.map((x) => [`${x.dim}\u0000${x.value}`, x])).values()];
const SEP = '분리하려면 다른 요인 조합의 생산 기록(예: 같은 작업자가 다른 설비에서 한 작업)이나 교차 투입 시험이 필요함';
const pct = (x) => `${(x * 100).toFixed(2)}%`;
const W = { hot: 1.0, 'hot-overlap': 0.6, 'hot-explained': 0.25, 'period-out': 0.5, persistent: 0.6, diffuse: 0.6, rework: 0.6, 'process-defect': 0.8 };

function fromQuality(q, { target = null } = {}) {
  const out = [];
  if (!q.ok) return out;
  for (const h of q.hypotheses) {
    if (h.kind === '집중') {
      const ex = uniq(h.explainedBy || []), ov = uniq(h.overlaps || []).filter((o) => !ex.some((e) => e.dim === o.dim && e.value === o.value));
      const explained = ex.length > 0, overlap = ov.length > 0;
      out.push({
        type: 'hot', dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: explained ? W['hot-explained'] : overlap ? W['hot-overlap'] : W.hot,
        status: explained ? 'explained' : overlap ? 'overlap' : 'clear',
        fact: `${h.dim} ${h.value}: 불량률 ${pct(h.rate)} vs 나머지 ${pct(h.restRate)} (${h.rr ? h.rr.toFixed(1) + '배, ' : ''}q=${h.q.toFixed(4)}, ${h.units}개)`,
        note: explained ? `${ex.map((x) => `${x.dim} ${x.value}`).join(', ')}에 딸려 높아 보일 수 있음 — 원인은 그쪽일 가능성` : overlap ? `${ov.map((x) => `${x.dim} ${x.value}`).join(', ')}와 생산이 겹쳐 효과를 분리할 수 없음(경쟁 가설). ${SEP}` : '',
        rate: h.rate, restRate: h.restRate,
      });
    } else if (h.kind === '우수') {
      out.push({ type: 'good', dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: 0, status: uniq(h.overlaps || []).length ? 'overlap' : 'clear',
        fact: `${h.dim} ${h.value}: 불량률 ${pct(h.rate)} vs 나머지 ${pct(h.restRate)} (q=${h.q.toFixed(4)})`, note: uniq(h.overlaps || []).length ? `${uniq(h.overlaps).map((x) => `${x.dim} ${x.value}`).join(', ')}와 겹쳐 있어 이 대상의 효과인지 불확실` : '' });
    }
  }
  const per = q.periods || [];
  const outs = per.filter((p) => p.out);
  if (outs.length) {
    out.push({ type: 'period-out', target: null, weight: W['period-out'], status: 'clear', fact: `관리한계(3σ)를 넘은 기간 ${outs.length}개: ${outs.map((p) => `${p.period}(${pct(p.rate)})`).join(', ')}`, note: '' });
    let run = 0, best = 0;
    for (const p of per) { run = p.out ? run + 1 : 0; best = Math.max(best, run); }
    if (best >= 3) out.push({ type: 'persistent', target: null, weight: W.persistent, status: 'clear', fact: `관리한계 이탈이 ${best}개 기간 연속됨(일시적 변동이 아닌 지속 상태)`, note: '' });
  }
  const hotClear = out.filter((s) => s.type === 'hot' && s.status !== 'explained');
  if (target !== null && q.overall.rate > target && !hotClear.length) {
    out.push({ type: 'diffuse', target: null, weight: W.diffuse, status: 'clear', fact: `전체 불량률 ${pct(q.overall.rate)}가 목표 ${pct(target)}보다 높은데 특정 설비·작업자 등에 집중된 곳이 없음(전반적·시스템 수준 문제 가능성)`, note: '' });
  }
  return out;
}

function fromFlow(f) {
  const out = [];
  if (!f || !f.ok) return out;
  for (const h of f.hypotheses) {
    if (h.kind === '불량집중') out.push({ type: 'process-defect', dim: '공정', value: h.process, target: `공정 ${h.process}`, weight: W['process-defect'], status: 'clear', fact: `공정 ${h.process}: ${h.evidence}`, note: '' });
    else if (h.kind === '재작업') out.push({ type: 'rework', target: h.process, weight: W.rework, status: 'clear', fact: `재작업 ${h.process}: ${h.evidence}`, note: '' });
  }
  return out;
}

/** 불량 유형 신호: 특정 요인에 치우친 유형(대상 연결) + 전체에서 우세한 유형(전체) */
function fromTypes(q) {
  const t = q && q.types;
  if (!t) return [];
  const out = [];
  for (const h of t.hypotheses) {
    if (h.kind === '유형집중') out.push({ type: 'defect-type', typeName: h.type, dim: h.dim, value: h.value, target: `${h.dim} ${h.value}`, weight: 0.7, status: 'clear', fact: `${h.dim} ${h.value}: 불량 중 "${h.type}" ${(h.share * 100).toFixed(0)}% vs 나머지 ${(h.restShare * 100).toFixed(0)}% (q=${h.q.toFixed(4)})`, note: '' });
    else if (h.kind === '유형우세') out.push({ type: 'defect-type', typeName: h.type, target: null, weight: 0.5, status: 'clear', fact: `전체 불량의 ${(h.share * 100).toFixed(0)}%가 "${h.type}" 유형`, note: '' });
  }
  return out;
}

/** 재무 비율 판정 → 신호. 유리·유사는 신호를 만들지 않는다. 미흡 > 주의. 복합 패턴도 신호로 낸다. */
// 비율 하나가 기준에 못 미친다는 사실만으로는 원인을 단정할 수 없으므로, 확인 질문 답변 없이는 '강'이 나오지 않게 0.8 미만으로 둔다.
const RW = { 미흡: 0.7, 주의: 0.5 };
function fromFinance(fin) {
  if (!fin || fin.blocked) return [];
  const out = [];
  const by = new Map(fin.ratios.map((r) => [r.name, r]));
  for (const r of fin.ratios) {
    if (!r.benchmark || !['미흡', '주의'].includes(r.status)) continue;
    out.push({ type: 'ratio', metric: r.name, label: r.name, target: r.name, status: r.status, weight: RW[r.status],
      fact: `${r.name}: ${r.value}${r.unit} vs 기준 ${r.benchmark.value}${r.unit} → ${r.status} (유리한 방향 기준 ${r.rel}%)`, note: '' });
  }
  const v = (n) => (by.get(n) && by.get(n).value !== null ? by.get(n).value : null);
  const op = v('매출액영업이익률'), net = v('매출액순이익률'), g = v('매출액증가율');
  if (op !== null && net !== null && op > 0 && net < 0) out.push({ type: 'pattern', name: 'profit-gap', label: '영업이익 흑자·순이익 적자', target: null, weight: 0.7, status: 'clear', fact: `영업이익률 ${op}%인데 순이익률 ${net}% — 영업이익은 흑자이나 순이익은 적자`, note: '' });
  const weakProfit = ['매출액영업이익률', '매출액순이익률'].some((n) => ['미흡', '주의'].includes(by.get(n)?.status) || (v(n) !== null && v(n) <= 0 && n === '매출액순이익률'));
  if (g !== null && g > 0 && weakProfit && by.get('매출액증가율')?.status !== '미흡') out.push({ type: 'pattern', name: 'growth-without-profit', label: '성장 대비 이익 부진', target: null, weight: 0.6, status: 'clear', fact: `매출액증가율 ${g}%이나 이익률은 기준에 못 미치거나 적자 — 성장이 이익으로 이어지지 않음`, note: '' });
  const eq = by.get('자기자본비율');
  if (eq && eq.value !== null && eq.value <= 0) out.push({ type: 'pattern', name: 'capital-erosion', label: '자본잠식', target: null, weight: 0.9, status: 'clear', fact: `자기자본비율 ${eq.value}% — 자본잠식 상태`, note: '자본잠식은 외부 거래·공시에 영향을 줄 수 있어 전문가 확인이 필요합니다' });
  // ROA = 이익률 × 회전율. ROA가 낮은데 회전율이 양호하면 원인은 자산 활용이 아니라 이익률(원가·가격) 쪽이다.
  const roa = by.get('총자산순이익률'), turn = by.get('총자산회전율');
  if (roa && ['미흡', '주의'].includes(roa.status) && turn && turn.benchmark && ['유리', '유사'].includes(turn.status)) out.push({ type: 'pattern', name: 'roa-margin-driven', label: '총자산순이익률 부진(회전율은 양호)', target: null, weight: 0.65, status: 'clear', fact: `총자산순이익률 ${roa.value}%는 기준 ${roa.benchmark.value}%에 못 미치지만 총자산회전율은 ${turn.value}회로 기준 ${turn.benchmark.value}회 대비 ${turn.status} — 자산 활용보다 이익률이 원인일 가능성`, note: '' });
  const d = fin.debt;
  if (d && d.relatedShareOfBorrowings >= 30 && fin.ratios.find((r) => r.name === '부채비율' && ['미흡', '주의'].includes(r.status))) out.push({ type: 'pattern', name: 'related-party-debt', label: '주주·임원 등 표기 차입 비중 큼', target: null, weight: 0.7, status: 'clear', fact: `차입금 ${Math.round(d.borrowings)}이 부채의 ${d.shareOfLiabilities}%이고 그중 주주·임원 등으로 표기된 차입이 ${d.relatedShareOfBorrowings}%${d.impliedRatePct !== null ? `, 이자비용/평균 차입금 ≈ ${d.impliedRatePct}%` : ''}`, note: '계정 이름으로 찾은 값입니다. 실제 계약·이자 조건은 확인이 필요합니다' });
  // 증감 분해에서 나온 패턴(전기 대비 "어디서 변했는가"). 분해 합계가 보고값과 맞지 않으면(경고) 쓰지 않는다.
  const dc = fin.decomposition;
  if (dc && dc.available && !dc.warnings.some((w) => /다릅니다/.test(w))) {
    const op = dc.operating, sgaB = op.bridge.find((b) => /판관비/.test(b.name)), mgB = op.bridge.find((b) => /마진/.test(b.name));
    if (op.delta < 0 && sgaB && sgaB.shareOfChangePct >= 50) {
      const top = (dc.sgaItems || [])[0];
      out.push({ type: 'pattern', name: 'sga-driven-decline', label: '영업이익 감소의 절반 이상이 판관비 증가', target: null, weight: 0.7, status: 'clear',
        fact: `영업이익 ${op.delta} 감소 중 판관비 증가가 ${sgaB.shareOfChangePct}%${top ? `, 판관비 항목 중 ${top.label} ${top.delta >= 0 ? '+' : ''}${top.delta}(판관비 증가의 ${top.shareOfSgaChangePct}%)` : ''}`, note: '계정 이름으로 찾은 값입니다. 항목 내용은 확인이 필요합니다' });
    }
    if (op.delta < 0 && mgB && mgB.shareOfChangePct >= 30) out.push({ type: 'pattern', name: 'gross-margin-decline', label: '매출총이익률 하락이 영업이익 감소의 큰 부분', target: null, weight: 0.6, status: 'clear', fact: `영업이익 감소의 ${mgB.shareOfChangePct}%가 매출총이익률 하락(마진 효과)`, note: '' });
    const b = dc.balance;
    if (b && b.cash && ((b.cash.changePct !== null && b.cash.changePct <= -50) || (b.cash.ofCurrentLiabilitiesPct !== null && b.cash.ofCurrentLiabilitiesPct < 20)))
      out.push({ type: 'pattern', name: 'cash-squeeze', label: '현금성 자산 급감 또는 유동부채 대비 과소', target: null, weight: 0.65, status: 'clear', fact: `현금성 자산 ${b.cash.prior} → ${b.cash.cur}(${b.cash.changePct}%)${b.cash.ofCurrentLiabilitiesPct !== null ? `, 유동부채 대비 ${b.cash.ofCurrentLiabilitiesPct}%` : ''}`, note: '유동비율이 높아도 현금이 얇으면 지급 여력이 제한됩니다' });
  }
  return out;
}

const GW = { 불일치: 0.9, 부분: 0.6, 미확인: 0.3 };
/** 표준 모델 점검 결과의 미충족 요건 → 신호. '미확인'은 문서에서 확인하지 못했다는 뜻이라 가중치를 낮게 둔다. */
function fromGap(gap) {
  if (!gap) return [];
  return gap.results.filter((r) => r.status !== '충족').map((r) => ({
    type: 'gap', requirement: r.req.id, dim: r.req.domain, value: r.req.title, target: `${r.req.id} ${r.req.title}`, status: r.status,
    weight: GW[r.status] * (r.req.priority === '필수' ? 1 : 0.8),
    fact: `${r.req.id} ${r.req.title}: ${r.status}${(r.evidence || [])[0] ? ` — ${r.evidence[0]}` : ''}`,
    note: r.status === '미확인' ? '문서에서 확인하지 못했다는 뜻이며 실제로 없다는 뜻은 아닐 수 있음' : '',
  }));
}

/**
 * 자체·공동 진단 결과(assess.analyze 반환값 또는 그 JSON)에서 낮은 문항을 신호로 만든다.
 * 설문은 판단이라 데이터 신호보다 약하게 다룬다: 0.5/0.4/0.25. 한 원인에 여러 문항이 걸려도 단독으로 '강'이 되지 않는다.
 */
function fromAssess(rep) {
  if (!rep || !Array.isArray(rep.rows)) return [];
  const out = [];
  for (const r of rep.rows) {
    if (!r.answered || r.basis === null || r.basis > 1.5) continue;
    const disputed = r.flags.some((f) => f.type === 'gap');
    // 평가자 간 2점 이상 차이가 있으면 점수가 확정적이지 않으므로 20% 낮춘다
    const weight = Math.round((r.basis <= 0.5 ? 0.5 : r.basis <= 1 ? 0.4 : 0.25) * (disputed ? 0.8 : 1) * 1000) / 1000;
    const who = r.self !== null && r.consultant !== null ? ` (자체 ${r.self} / 컨설턴트 ${r.consultant})` : r.self !== null ? ' (자체평가만)' : ' (컨설턴트 평가만)';
    out.push({ type: 'assess', item: r.id, label: `${r.id} ${r.sub || ''}`.trim(), target: null, status: r.basis <= 0.5 ? '없음' : r.basis <= 1 ? '관행' : '미흡', weight,
      fact: `${r.id} ${r.question} — ${r.basis}점${who}`, note: disputed ? '평가자 간 2점 이상 차이가 있어 점수가 확정적이지 않음' : '설문 응답(판단)에서 나온 신호입니다. 문서·현장으로 확인하세요' });
  }
  return out;
}

module.exports = { fromQuality, fromFlow, fromGap, fromTypes, fromFinance, fromAssess, W };
