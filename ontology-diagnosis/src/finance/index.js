'use strict';
const { readStatements } = require('./statements');
const { compute, integrity } = require('./ratios');
const { select, compare, byStat } = require('./benchmark');
const D = require('./decompose');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NOTICE = '이 결과는 제공된 재무제표와 기준표만으로 계산한 참고 자료이며 공식 평가·감정·회계감사가 아닙니다. 외부에 제출할 때는 입력 자료, 기준표 출처·기준연도, 산식과 계산 기준(기말/평균)을 함께 밝히고, 제출처의 요건에 맞는 자격 있는 기관의 확인이 필요한지 먼저 확인하세요. "가설"로 표시된 항목은 원인이 확정된 것이 아니라 검증 대상입니다.';

/** 부채 구성 사실: 차입금 합계·특수관계자 차입 비중·암묵 이자율. 계정 이름으로 찾은 값이라 사람이 확인해야 한다. */
function debtFacts(st, ratios) {
  if (!st.debt.length || !st.values.부채총계) return null;
  const sum = (k, f = () => true) => st.debt.filter(f).reduce((a, x) => a + (x[k] || 0), 0);
  const cur = sum('cur'), prior = sum('prior'), rel = sum('cur', (x) => x.related);
  const liab = st.values.부채총계.cur;
  if (!(cur > 0) || !(liab > 0)) return null;
  const avg = st.debt.some((x) => x.prior !== null) && prior > 0 ? (cur + prior) / 2 : cur;
  const int = st.values.이자비용 ? st.values.이자비용.cur : null;
  return { borrowings: cur, shareOfLiabilities: Math.round((cur / liab) * 1000) / 10, related: rel, relatedShareOfBorrowings: Math.round((rel / cur) * 1000) / 10,
    impliedRatePct: int !== null ? Math.round((int / avg) * 1000) / 10 : null, rows: st.debt.map((x) => `${x.label}: ${x.cur}${x.related ? ' (주주·임원 등 표기)' : ''}`) };
}

function run(docs, bench, { industry, size, method = 'avg', stat = 'mean' } = {}) {
  const st = readStatements(docs);
  const checks = integrity(st.values, st.units);
  const blocked = checks.some((c) => c.severity === 'error') || !Object.keys(st.values).length;
  const sel = select(byStat(bench, stat), industry, size);
  const warnings = [...st.warnings];
  if (stat === 'median') { const only = [...new Set(bench.filter((d) => !Number.isFinite(d.median)).map((d) => d.metric))]; if (only.length) warnings.push(`중앙값이 없는 지표는 비교에서 제외했습니다(평균만 있음): ${only.join(', ')}. 평균 비교는 --stat mean.`); }
  if (sel.some((b) => /예시/.test(b.source))) warnings.push('⚠ 기준표 값이 "예시값(실제 통계 아님)"입니다. 이 결과를 실제 판단이나 제출에 쓰지 마세요.');
  const ratios = compute(st.values, method);
  const cmp = blocked ? { rows: ratios.map((r) => ({ ...r, benchmark: null, status: '검증필요' })), hypotheses: [], unusedMetrics: [] } : compare(ratios, sel);
  const years = [...new Set(sel.map((b) => b.year).filter(Boolean))];
  return {
    generatedAt: new Date().toISOString(), notice: NOTICE, blocked, warnings, integrity: checks,
    benchmark: { stat, industry: sel[0].industry, size: sel[0].size, years, sources: [...new Set(sel.map((b) => b.source).filter(Boolean))] },
    method, units: st.units,
    mapping: Object.values(st.values).map((v) => ({ std: v.std, label: v.label, cur: v.cur, prior: v.prior, sheet: v.sheet, approx: v.approx })),
    approx: st.approx.map((a) => `"${a.label}"을(를) ${a.std}로 간주했습니다 (기타채권 포함 가능 — 기준 산식과 다를 수 있음)`),
    ambiguous: st.ambiguous.map((a) => `${a.std}: "${a.kept.label}"(${a.kept.cur})을 사용했고 "${a.other.label}"(${a.other.cur})은 무시했습니다`),
    unmapped: st.unmapped.map((u) => `${u.sheet}: ${u.label} (${u.cur})`),
    ratios: cmp.rows.map((r) => ({ name: r.name, formula: r.formula, basis: r.basis, unit: r.unit, value: r.value, skipped: r.skipped, status: r.status, rel: r.rel, unstable: r.unstable, benchmark: r.benchmark && { value: r.benchmark.value, year: r.benchmark.year, source: r.benchmark.source, formula: r.benchmark.formula } })),
    debt: debtFacts(st, ratios),
    decomposition: blocked ? null : D.decompose(st.lines, st.values),
    hypotheses: cmp.hypotheses, unusedBenchmarkMetrics: cmp.unusedMetrics,
  };
}

function toMarkdown(r) {
  const L = ['# 재무제표 비율 진단 (기준표 비교)', '', `> ${r.notice}`, ''];
  r.warnings.forEach((w) => L.push(`> ${w}`));
  r.integrity.forEach((c) => L.push(`> [${c.severity === 'error' ? '오류' : '경고'}] ${c.message}`));
  if (r.blocked) L.push('', '**입력 검증 오류가 있어 비율 비교와 가설을 생성하지 않았습니다.** 아래 계정 매핑을 확인하고 입력을 고쳐 다시 실행하세요.');
  L.push('', `- 비교 기준: ${r.benchmark.industry} / ${r.benchmark.size}${r.benchmark.stat === 'median' ? ' / 중앙값 기준' : ' / 평균 기준'}${r.benchmark.years.length ? ` / ${r.benchmark.years.join(',')}년` : ''}${r.benchmark.sources.length ? ` / 출처: ${r.benchmark.sources.join(', ')}` : ''}`, `- 계산 기준: ${r.method === 'avg' ? '기초·기말 평균(전기 값이 있을 때), 없으면 기말' : '기말'}`, '', '## 비율');
  for (const x of r.ratios) L.push(`- ${x.name}: ${x.value === null ? `계산 안 함 (${x.skipped || '검증 필요'})` : `${x.value}${x.unit} [${x.basis}]`}${x.benchmark ? ` vs 기준 ${x.benchmark.value}${x.unit} → **${x.status}** (유리한 방향 기준 ${x.rel}%${x.unstable ? ', 기준이 0에 가까워 상대 차이는 참고용' : ''})` : ''}  _산식: ${x.formula}_`);
  if (r.debt) L.push('', '## 부채 구성 (계정 이름으로 찾은 값 — 사람이 확인하세요)', `- 차입금·사채 합계 ${r.debt.borrowings} (부채총계의 ${r.debt.shareOfLiabilities}%)${r.debt.related ? `, 그중 주주·임원 등으로 표기된 항목 ${r.debt.related} (${r.debt.relatedShareOfBorrowings}%)` : ''}${r.debt.impliedRatePct !== null ? `, 이자비용 ÷ 평균 차입금 ≈ ${r.debt.impliedRatePct}%` : ''}`, ...r.debt.rows.map((x) => `  - ${x}`));
  if (r.decomposition) L.push('', D.toMarkdown(r.decomposition));
  L.push('', '## 검증할 가설');
  if (!r.hypotheses.length) L.push('- 없음');
  for (const h of r.hypotheses) L.push(`- [${h.status}] ${h.metric}: ${h.hypothesis}\n  - 근거: ${h.evidence}\n  - 검증: ${h.verify}`);
  if (r.diagnosis) {
    L.push('', '## 원인 가설과 개선 방향 (요약)', `> 기준표 대비 "주의·미흡" 비율에서 끌어낸 후보이며 확정이 아닙니다. 확인 질문·개선 방향 전체는 ${r.diagnosis.file}에 있습니다. ${r.diagnosis.kbNote}`);
    if (!r.diagnosis.top.length) L.push('- 기준 대비 주의·미흡 비율이 없어 원인 후보를 만들지 않았습니다.');
    r.diagnosis.top.forEach((h, i) => L.push(`${i + 1}. [${h.category}] ${h.name} (증거 강도: ${h.strength}) — 근거: ${h.signals.map((s) => s.label || s.metric || s.name).join(', ')}\n   - 먼저 할 일: ${h.directions[0] ? h.directions[0].action : ''}`));
  }
  L.push('', '## 계정 매핑 (사람이 확인하세요)');
  r.mapping.forEach((m) => L.push(`- ${m.label} → ${m.std}: 당기 ${m.cur}${m.prior !== null ? `, 전기 ${m.prior}` : ''}${m.approx ? ' (근사)' : ''}`));
  r.approx.concat(r.ambiguous.map((a) => '중복 후보: ' + a)).forEach((a) => L.push(`- ⚠ ${a}`));
  if (r.unmapped.length) L.push('', `매핑되지 않은 행 ${r.unmapped.length}개 (비율 계산에 쓰이지 않음): ${r.unmapped.slice(0, 15).join('; ')}${r.unmapped.length > 15 ? ' …' : ''}`);
  if (r.unusedBenchmarkMetrics.length) L.push('', `기준표에는 있으나 계산하지 않은 지표: ${r.unusedBenchmarkMetrics.join(', ')}`);
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const SC = { 유리: '#1b7f3b', 유사: '#475569', 주의: '#9a6700', 미흡: '#b3261e', 검증필요: '#b3261e' };
  const rows = r.ratios.map((x) => `<tr><td>${esc(x.name)}<br><small>${esc(x.formula)}</small></td><td>${x.value === null ? `<small>${esc(x.skipped || '검증 필요')}</small>` : `${x.value}${esc(x.unit)}<br><small>${esc(x.basis)}</small>`}</td><td>${x.benchmark ? `${x.benchmark.value}${esc(x.unit)}<br><small>${esc([x.benchmark.year, x.benchmark.source].filter(Boolean).join(' · '))}</small>` : '-'}</td><td>${x.benchmark ? `<b style="color:${SC[x.status]}">${esc(x.status)}</b><br><small>${x.rel}%${x.unstable ? '<br>기준이 0에 가까워 상대 차이는 참고용' : ''}</small>` : `<small>${esc(x.status)}</small>`}</td></tr>`).join('');
  const hyp = r.hypotheses.map((h) => `<tr><td><b style="color:${SC[h.status]}">${esc(h.status)}</b></td><td>${esc(h.metric)}</td><td>${esc(h.hypothesis)}<div class="ev">${esc(h.evidence)}</div></td><td>${esc(h.verify)}</td></tr>`).join('');
  const map = r.mapping.map((m) => `<tr><td>${esc(m.label)}</td><td>${esc(m.std)}${m.approx ? ' <small>(근사)</small>' : ''}</td><td>${m.cur}</td><td>${m.prior ?? ''}</td><td><small>${esc(m.sheet)}</small></td></tr>`).join('');
  const dg = r.diagnosis ? `<h2>원인 가설과 개선 방향 (요약)</h2><div class="note">기준표 대비 "주의·미흡" 비율에서 끌어낸 후보이며 확정이 아닙니다. ${esc(r.diagnosis.kbNote)} 확인 질문·개선 방향 전체: <a href="${esc(r.diagnosis.htmlFile)}">${esc(r.diagnosis.file)}</a></div>${r.diagnosis.top.length ? `<table><tr><th>강도</th><th>원인 후보</th><th>근거 비율</th><th>먼저 할 일</th></tr>${r.diagnosis.top.map((h) => `<tr><td>${esc(h.strength)}</td><td><b>[${esc(h.category)}] ${esc(h.name)}</b><div class="ev">${esc(h.description)}</div></td><td>${esc(h.signals.map((s) => s.label || s.metric || s.name).join(', '))}</td><td>${esc(h.directions[0] ? h.directions[0].action : '')}</td></tr>`).join('')}</table>` : '<p>기준 대비 주의·미흡 비율이 없어 원인 후보를 만들지 않았습니다.</p>'}` : '';
  const notes = [...r.warnings, ...r.integrity.map((c) => `[${c.severity === 'error' ? '오류' : '경고'}] ${c.message}`), ...r.approx, ...r.ambiguous.map((a) => '중복 후보: ' + a)];
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>재무비율 진단</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff;margin-bottom:12px}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.err{background:#fdecea;border-color:#b3261e}.ev{color:#5a6475;font-size:12px;margin-top:4px}small{color:#5a6475}
</style></head><body><main><h1>재무제표 비율 진단 (기준표 비교)</h1><small>${esc(r.generatedAt)} · 기준 ${esc(r.benchmark.industry)} / ${esc(r.benchmark.size)}</small>
<div class="note">${esc(r.notice)}</div>${notes.map((n) => `<div class="note${/오류|예시값/.test(n) ? ' err' : ''}">${esc(n)}</div>`).join('')}
${r.blocked ? '<div class="note err"><b>입력 검증 오류로 비율 비교와 가설을 생성하지 않았습니다.</b></div>' : ''}
<h2>비율</h2><table><tr><th>지표</th><th>회사</th><th>기준</th><th>판정</th></tr>${rows}</table>
${r.debt ? `<h2>부채 구성 <small>(계정 이름으로 찾은 값 — 사람이 확인하세요)</small></h2><p>차입금·사채 합계 <b>${r.debt.borrowings}</b> (부채총계의 ${r.debt.shareOfLiabilities}%)${r.debt.related ? `, 그중 주주·임원 등으로 표기된 항목 ${r.debt.related} (${r.debt.relatedShareOfBorrowings}%)` : ''}${r.debt.impliedRatePct !== null ? `, 이자비용 ÷ 평균 차입금 ≈ ${r.debt.impliedRatePct}%` : ''}<br><small>${r.debt.rows.map(esc).join(' · ')}</small></p>` : ''}
${r.decomposition ? `<pre style="white-space:pre-wrap;background:#fff;padding:10px">${esc(D.toMarkdown(r.decomposition))}</pre>` : ''}
<h2>검증할 가설 (${r.hypotheses.length}건)</h2>${r.hypotheses.length ? `<table><tr><th>상태</th><th>지표</th><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table>` : '<p>없음</p>'}
${dg}
<h2>계정 매핑 — 사람이 확인하세요</h2><table><tr><th>원본 계정</th><th>표준 계정</th><th>당기</th><th>전기</th><th>위치</th></tr>${map}</table>
${r.unmapped.length ? `<p><small>매핑되지 않은 행 ${r.unmapped.length}개: ${esc(r.unmapped.slice(0, 20).join('; '))}</small></p>` : ''}</main></body></html>`;
}

module.exports = { run, toMarkdown, toHtml };
