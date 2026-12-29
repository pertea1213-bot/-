'use strict';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SEV = { error: ['오류', '#b3261e'], warn: ['경고', '#9a6700'], info: ['참고', '#475569'] };
const DIM_NAMES = { structure: '구조 건전성', definition: '정의 충실도', relations: '관계 풍부도', connectivity: '연결성', naming: '명명 일관성', provenance: '출처 추적성' };

function summarize(g, diag, ready, inputs) {
  const c = { error: 0, warn: 0, info: 0 };
  diag.issues.forEach((i) => c[i.severity]++);
  return {
    generatedAt: new Date().toISOString(),
    inputs: g.sources, warnings: g.warnings, counts: c, metrics: diag.metrics, readiness: ready,
    issues: diag.issues,
    facts: g.facts,
  };
}

function bar(v) {
  const color = v >= 70 ? '#1b7f3b' : v >= 50 ? '#9a6700' : '#b3261e';
  return `<div class="bar"><span style="width:${v}%;background:${color}"></span></div>`;
}

function toHtml(r, graphHtml = '') {
  const R = r.readiness;
  const issueRows = r.issues.map((i) => {
    const [name, color] = SEV[i.severity];
    const nodes = i.nodes.map((n) => esc(n.label)).join(', ') + (i.truncated ? ` 외 ${i.truncated}개` : '');
    return `<tr><td><span class="sev" style="background:${color}">${name}</span></td><td>${i.rule}<br><small>${esc(i.title)}</small></td>
      <td>${esc(i.message)}${i.basis === 'nl' ? ' <span class="tag">NL 추정</span>' : ''}<div class="nodes">${nodes}</div></td><td>${esc(i.suggestion)}</td></tr>`;
  }).join('');
  const factRows = r.facts.map((f) => `<tr><td>${esc(f.type)}</td><td>${esc(f.a)}${f.b ? ` → ${esc(f.b)}` : f.text ? `: ${esc(f.text)}` : ''}</td><td>${f.conf.toFixed(2)}</td><td>${esc(f.pattern)}</td><td><small>${esc(f.evidence)}</small></td></tr>`).join('');
  const dims = Object.entries(R.dims).map(([k, v]) => `<tr><td>${DIM_NAMES[k]}</td><td>${v}</td><td>${bar(v)}</td></tr>`).join('');
  const sdims = R.survey ? Object.entries(R.survey.dimScores).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v}</td><td>${bar(v)}</td></tr>`).join('') : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>온톨로지 진단 보고서</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}
main{max-width:1100px;margin:0 auto;padding:24px}h1{margin:0 0 4px}h2{margin:32px 0 10px;border-bottom:2px solid #1d2330;padding-bottom:4px}
.cards{display:flex;gap:12px;flex-wrap:wrap}.card{background:#fff;border-radius:8px;padding:14px 18px;min-width:130px;box-shadow:0 1px 2px #0002}
.card b{display:block;font-size:26px}table{width:100%;border-collapse:collapse;background:#fff}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}
th{background:#eef0f4;font-size:12px}.sev{color:#fff;border-radius:4px;padding:1px 7px;font-size:12px;white-space:nowrap}.tag{background:#e7eefc;color:#1a4fb4;border-radius:4px;padding:0 5px;font-size:11px}
.nodes{color:#5a6475;font-size:12px;margin-top:3px}.bar{background:#e3e6eb;border-radius:4px;height:10px;width:100%;min-width:160px}.bar span{display:block;height:10px;border-radius:4px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}small{color:#5a6475}
${require('./viz/svg').CSS}
</style></head><body><main>
<h1>온톨로지 진단 보고서</h1><small>${esc(r.generatedAt)} · 입력 ${r.inputs.map((s) => esc(s.name)).join(', ') || '없음'}</small>
<h2>요약</h2><div class="cards">
<div class="card"><small>준비도 수준</small><b>${esc(R.levelName)}</b>${R.overall}/100</div>
<div class="card"><small>오류</small><b style="color:#b3261e">${r.counts.error}</b></div>
<div class="card"><small>경고</small><b style="color:#9a6700">${r.counts.warn}</b></div>
<div class="card"><small>참고</small><b>${r.counts.info}</b></div>
<div class="card"><small>노드 / 관계</small><b>${r.metrics.nodes} / ${r.metrics.edges}</b></div></div>
${R.limits.map((l) => `<div class="note">${esc(l)}</div>`).join('')}${r.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join('')}
<h2>준비도 (데이터 기반 ${R.dataScore}점${R.survey ? ` · 설문 ${R.survey.overall}점 (${R.survey.answered}/${R.survey.total}문항)` : ''})</h2>
<table><tr><th>차원</th><th>점수</th><th></th></tr>${dims}${sdims ? `<tr><th colspan="3">조직 설문</th></tr>${sdims}` : ''}</table>
${graphHtml ? `<h2>관계도</h2>${graphHtml}` : ''}
<h2>진단 항목 (${r.issues.length}건)</h2>
${r.issues.length ? `<table><tr><th>등급</th><th>규칙</th><th>내용</th><th>조치</th></tr>${issueRows}</table>` : '<p>발견된 항목이 없습니다.</p>'}
<h2>자연어 추출 사실 (${r.facts.length}건) — 사람이 검증하세요</h2>
${r.facts.length ? `<table><tr><th>관계</th><th>내용</th><th>신뢰도</th><th>패턴</th><th>증거</th></tr>${factRows}</table>` : '<p>자연어 입력이 없거나 추출된 사실이 없습니다.</p>'}
</main></body></html>`;
}

function toMarkdown(r) {
  const R = r.readiness;
  const L = [`# 온톨로지 진단 요약`, ``, `- 준비도: **${R.levelName} (${R.overall}/100)** — 데이터 ${R.dataScore}${R.survey ? `, 설문 ${R.survey.overall}` : ''}`,
    `- 노드 ${r.metrics.nodes} / 관계 ${r.metrics.edges} · 오류 ${r.counts.error} · 경고 ${r.counts.warn} · 참고 ${r.counts.info}`, ``];
  R.limits.forEach((l) => L.push(`> ${l}`));
  r.warnings.forEach((w) => L.push(`> ${w}`));
  L.push('', '## 진단 항목');
  for (const i of r.issues) L.push(`- [${SEV[i.severity][0]}] ${i.rule} ${i.title}${i.basis === 'nl' ? ' (NL 추정)' : ''}: ${i.message} → ${i.suggestion}`);
  return L.join('\n') + '\n';
}

module.exports = { summarize, toHtml, toMarkdown };
