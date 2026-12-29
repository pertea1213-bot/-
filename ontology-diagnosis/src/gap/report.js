'use strict';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const ST = { 불일치: '#b3261e', 부분: '#9a6700', 미확인: '#475569' };

function build(ref, res, docs, warnings) {
  return {
    generatedAt: new Date().toISOString(), reference: { name: ref.name, version: ref.version, note: ref.note || '' },
    inputs: docs.map((d) => ({ name: d.name, tables: d.tables.length })), warnings,
    coverage: res.coverage, categories: res.categories, hypotheses: res.hypotheses,
    results: res.results.map((r) => ({ id: r.req.id, domain: r.req.domain, title: r.req.title, priority: r.req.priority, status: r.status, evidence: r.evidence })),
  };
}

const NOTICE = '이 보고서의 항목은 확정된 결함이 아니라 기준 모델 대비 "확인되지 않았거나 어긋난 점"에 대한 검증용 가설입니다. 탐지어가 없으면 "없다"가 아니라 "제공된 문서에서 확인하지 못했다"는 뜻입니다. 기준 모델에 없는 회사 고유의 설계는 불일치로 표시될 수 있습니다.';

function toMarkdown(r) {
  const L = [`# 기준 모델 대비 격차 분석`, ``, `- 기준 모델: ${r.reference.name} (${r.reference.version})`, `- 전체 충족도: **${r.coverage}%** (필수 가중 3 : 권장 1)`, ``, `> ${NOTICE}`];
  if (r.reference.note) L.push(`> ${r.reference.note}`);
  r.warnings.forEach((w) => L.push(`> ${w}`));
  L.push('', '## 카테고리 / 영역별 충족도');
  for (const c of r.categories) {
    L.push(`- **${c.name}** ${c.coverage ?? '-'}%`);
    for (const d of c.domains) L.push(`  - ${d.name}: ${d.coverage ?? '-'}% (${d.met}/${d.total})`);
  }
  L.push('', '## 검증할 가설');
  for (const h of r.hypotheses) L.push(`- [${h.status}/${h.priority}] ${h.id} ${h.hypothesis}\n  - 근거: ${h.evidence.join(' / ')}\n  - 검증: ${h.verify}`);
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const cats = r.categories.map((c) => `<h3>${esc(c.name)} — ${c.coverage ?? '-'}%</h3><table><tr><th>영역</th><th>충족도</th><th>충족/전체</th></tr>${c.domains.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.coverage ?? '-'}%</td><td>${d.met}/${d.total}</td></tr>`).join('')}</table>`).join('');
  const hyp = r.hypotheses.map((h) => `<tr><td><span class="sev" style="background:${ST[h.status]}">${esc(h.status)}</span><br><small>${esc(h.priority)}</small></td><td>${esc(h.id)}<br><small>${esc(h.domain)}</small></td><td>${esc(h.hypothesis)}<div class="ev">${h.evidence.map(esc).join('<br>')}</div></td><td>${esc(h.verify)}</td></tr>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>격차 분석 보고서</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff;margin-bottom:12px}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.sev{color:#fff;border-radius:4px;padding:1px 7px;font-size:12px}.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.ev{color:#5a6475;font-size:12px;margin-top:4px}small{color:#5a6475}
</style></head><body><main><h1>기준 모델 대비 격차 분석</h1><small>${esc(r.generatedAt)} · 기준 모델 ${esc(r.reference.name)} (${esc(r.reference.version)}) · 입력 ${r.inputs.map((i) => esc(i.name)).join(', ')}</small>
<div class="note">${esc(NOTICE)}</div>${r.reference.note ? `<div class="note">${esc(r.reference.note)}</div>` : ''}${r.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join('')}
<h2>전체 충족도 ${r.coverage}%</h2>${cats}<h2>검증할 가설 (${r.hypotheses.length}건)</h2>
<table><tr><th>상태</th><th>요건</th><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table></main></body></html>`;
}

module.exports = { build, toMarkdown, toHtml };
