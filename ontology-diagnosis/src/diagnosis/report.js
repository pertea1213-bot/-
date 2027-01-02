'use strict';
const esc = (x) => String(x ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const pct = (x) => `${(x * 100).toFixed(2)}%`;
const ST = { supports: '✔ 가설을 지지', contradicts: '✘ 가설에 불리', open: '□ 미확인' };

/** 확인된 사실은 개별로, '문서에서 확인하지 못함'(미확인) 요건은 한 줄로 묶는다 */
function splitFacts(facts) {
  const unk = facts.filter((s) => s.type === 'gap' && s.status === '미확인');
  return { shown: facts.filter((s) => !unk.includes(s)), unknown: unk, unknownLine: unk.length ? `문서에서 확인하지 못한 요건 ${unk.length}건: ${unk.map((s) => s.requirement).join(', ')} — 문서에 없다는 뜻이 아니라 제공된 문서에서 근거를 찾지 못했다는 뜻이며, 담당자 확인이 필요합니다.` : '' };
}

const NOTICE = [
  '이 결과는 **원인이 확정된 것이 아니라 확인할 가설**입니다. 데이터가 확인한 사실(신호)과, 지식베이스에서 끌어온 원인 후보를 구분해서 표시합니다.',
  '원인 후보와 개선 방향은 일반 분류(4M·ISO 9001 조항 등)에 기반한 **초안 지식베이스**에서 나온 것입니다. 귀사·업종의 방법론으로 교체하기 전에는 일반론일 수 있습니다.',
  '"증거 강도"는 신호의 통계적 확실성과 확인 질문 답변을 종합한 상대적 표시이며 확률이 아닙니다.',
];

function build({ problem, target, q, flow, signals, ranked, kb, gapUsed, warnings: warn, notice, noGapWarn }) {
  const warnings = [...warn, ...(gapUsed || noGapWarn ? [] : ['규정·절차 문서(--docs)를 주지 않아 경영 영역(표준 모델) 연계 점검은 하지 않았습니다.'])];
  return { problem, target, overall: q && q.ok ? q.overall : null, facts: signals.filter((s) => s.type !== 'good' && s.type !== 'assess'), survey: signals.filter((s) => s.type === 'assess'), good: signals.filter((s) => s.type === 'good'), ranked, kbName: kb.name, kbVersion: kb.version, kbNote: kb.note, gapUsed, warnings, notice: notice || NOTICE, flowUsed: !!(flow && flow.ok) };
}

// 경고가 5개씩 쌓이면 본문이 밀린다. 결과 해석을 바꾸는 경고만 위에 두고 나머지는 접는다.
const CRITICAL = /초안입니다|예시값|이내입니다|분석하지 못|잘못|오류|자본잠식/;
function partition(r) {
  const head = [r.notice[0], ...r.warnings.filter((w) => CRITICAL.test(w))];
  const more = [...r.notice.slice(1), ...r.warnings.filter((w) => !CRITICAL.test(w))];
  return { head, more };
}

function toMarkdown(r) {
  const L = ['# 문제 진단: 원인 가설과 개선 방향', ''];
  const P = partition(r);
  P.head.forEach((n) => L.push(`> ${n.replace(/\*\*/g, '')}`));
  L.push('', '## 1. 문제 정의', `- ${r.problem || '문제'}`);
  if (r.overall) L.push(`- 전체 불량률 ${pct(r.overall.rate)} (${r.overall.units}개 중 ${r.overall.defects}개)${r.target !== null ? `, 목표 ${pct(r.target)}` : ''}`);
  const survey = r.survey || [];
  L.push('', '## 2. ' + (survey.length && !r.facts.length ? '자체·공동 진단 응답에서 나온 신호 (판단이며 데이터가 아님)' : '데이터가 확인한 사실'));
  const F = splitFacts(r.facts);
  if (!r.facts.length && !survey.length) L.push('- 통계적으로 유의한 집중·이탈 신호가 없습니다 (표본 부족 가능성 포함).');
  F.shown.forEach((s) => L.push(`- ${s.fact}${s.note ? ` — ⚠ ${s.note}` : ''}`));
  if (F.unknownLine) L.push(`- ${F.unknownLine}`);
  if (survey.length && r.facts.length) L.push('', '### 자체·공동 진단 응답에서 나온 신호 (판단이며 데이터가 아님)');
  survey.forEach((s) => L.push(`- ${s.fact}${s.note ? ` — ⚠ ${s.note}` : ''}`));
  L.push('', `## 3. 원인 가설 상위 ${r.ranked.top.length}건`);
  if (!r.ranked.top.length) L.push('- 신호에 대응하는 원인 후보가 지식베이스에 없습니다.');
  r.ranked.top.forEach((h, i) => {
    L.push('', `### ${i + 1}. [${h.category}] ${h.target ? h.target + ' — ' : ''}${h.name}  (증거 강도: ${h.strength})`, h.description);
    h.signals.forEach((s) => L.push(`- 근거 신호: ${s.fact}${s.note ? ` — ⚠ ${s.note}` : ''}`));
    if (h.weakEvidence) L.push('- ⚠ 근거 신호가 모두 다른 요인에 딸린 것으로 분석되어 우선순위를 낮게 봐야 합니다.');
    L.push('- 확인 질문 (답을 주면 순위가 조정됩니다):');
    h.questions.forEach((x) => L.push(`  - ${ST[x.state]} ${x.q}`));
    L.push('- 개선 방향:');
    h.directions.forEach((d) => L.push(`  - [${d.horizon}] ${d.action} → 검증: ${d.metric}`));
    h.cross.forEach((c) => L.push(`- 경영 연계: ${c}`));
    (r.gapUsed ? h.requirements : []).forEach((q) => L.push(`- 문서 점검(${q.id}${q.title ? ' ' + q.title : ''}): ${q.status}`));
    L.push(`- 출처/상태: ${h.source} (${h.status})`);
  });
  if (r.ranked.rest.length) { L.push('', `## 4. 그 밖의 후보 ${r.ranked.rest.length}건 (증거가 약하거나 배제 후보)`); r.ranked.rest.forEach((h) => L.push(`- [${h.category}] ${h.target ? h.target + ' — ' : ''}${h.name} (${h.strength})`)); }
  if (r.good.length) { L.push('', '## 5. 내부 우수 사례 (이식 후보)'); r.good.forEach((s) => L.push(`- ${s.fact}${s.note ? ` — ⚠ ${s.note}` : ''} → 작업표준·점검 방식·자재 조건을 불량이 높은 곳과 비교`)); }
  L.push('', '## 참고 사항', ...P.more.map((n) => `- ${n.replace(/\*\*/g, '')}`));
  L.push('', `지식베이스: ${r.kbName} v${r.kbVersion}`);
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const gapUsed = r.gapUsed;
  const P = partition(r);
  const card = (h, i) => `<details class="card" ${i < 3 ? 'open' : ''}><summary><span class="badge b-${esc(h.strength)}">${esc(h.strength)}</span> <b>[${esc(h.category)}] ${h.target ? esc(h.target) + ' — ' : ''}${esc(h.name)}</b></summary>
<p>${esc(h.description)}</p>
<h4>근거 신호</h4><ul>${h.signals.map((s) => `<li>${esc(s.fact)}${s.note ? `<div class="warn">⚠ ${esc(s.note)}</div>` : ''}</li>`).join('')}</ul>${h.weakEvidence ? '<div class="warn">⚠ 근거 신호가 모두 다른 요인에 딸린 것으로 분석되어 우선순위를 낮게 봐야 합니다.</div>' : ''}
<h4>확인 질문 <small>(답을 주면 순위가 조정됩니다)</small></h4><ul class="q">${h.questions.map((x) => `<li class="${x.state}">${ST[x.state]} — ${esc(x.q)}</li>`).join('')}</ul>
<h4>개선 방향</h4><table><tr><th>시기</th><th>조치</th><th>검증 지표</th></tr>${h.directions.map((d) => `<tr><td>${esc(d.horizon)}</td><td>${esc(d.action)}</td><td>${esc(d.metric)}</td></tr>`).join('')}</table>
${h.cross.length || (gapUsed && h.requirements.length) ? `<h4>경영 영역 연계</h4><ul>${h.cross.map((c) => `<li>${esc(c)}</li>`).join('')}${(gapUsed ? h.requirements : []).map((q) => `<li>문서 점검 ${esc(q.id)} ${esc(q.title || '')}: <b>${esc(q.status)}</b></li>`).join('')}</ul>` : ''}
<div class="src">출처/상태: ${esc(h.source)} (${esc(h.status)})</div></details>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>문제 진단</title><style>
body{font:14px/1.6 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1000px;margin:0 auto;padding:24px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.warn{color:#9a4b00;font-size:12.5px}
.more{margin:8px 0;font-size:13px}.more summary{cursor:pointer;color:#5a6475}.card{background:#fff;border:1px solid #e3e6eb;border-radius:8px;padding:10px 16px;margin:10px 0}summary{cursor:pointer;font-size:15px}
.badge{display:inline-block;padding:1px 9px;border-radius:10px;color:#fff;font-size:12px}.b-강{background:#c0392b}.b-중{background:#e08a00}.b-약{background:#7b8699}.b-배제\\ 후보{background:#aab}
table{width:100%;border-collapse:collapse}th,td{padding:5px 8px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
h4{margin:12px 0 4px}.q{list-style:none;padding-left:4px}.q .supports{color:#1b7f3b}.q .contradicts{color:#b3261e}.src{color:#5a6475;font-size:12px;margin-top:8px}</style></head><body><main>
<h1>문제 진단: 원인 가설과 개선 방향</h1>${P.head.map((n) => `<div class="note">${esc(n).replace(/\*\*(.+?)\*\*/g, '$1')}</div>`).join('')}<details class="more"><summary>읽기 전 참고 사항 ${P.more.length}건 (지식베이스 초안 여부, 분모 집계 방식 등)</summary>${P.more.map((n) => `<div class="note">${esc(n).replace(/\*\*(.+?)\*\*/g, '$1')}</div>`).join('')}</details>
<h2>1. 문제 정의</h2><p>${esc(r.problem || '문제')}${r.overall ? `<br>전체 불량률 <b>${pct(r.overall.rate)}</b> (${r.overall.units}개 중 ${r.overall.defects}개)${r.target !== null ? `, 목표 ${pct(r.target)}` : ''}` : ''}</p>
<h2>2. ${(r.survey || []).length && !r.facts.length ? '자체·공동 진단 응답에서 나온 신호 <small>(판단이며 데이터가 아님)</small>' : '데이터가 확인한 사실'}</h2>${(r.survey || []).length && !r.facts.length ? '' : ''}${r.facts.length ? `<ul>${splitFacts(r.facts).shown.map((s) => `<li>${esc(s.fact)}${s.note ? `<div class="warn">⚠ ${esc(s.note)}</div>` : ''}</li>`).join('')}${splitFacts(r.facts).unknownLine ? `<li class="warn">${esc(splitFacts(r.facts).unknownLine)}</li>` : ''}</ul>` : (r.survey || []).length ? '' : '<p>통계적으로 유의한 집중·이탈 신호가 없습니다 (표본 부족 가능성 포함).</p>'}${(r.survey || []).length ? `${r.facts.length ? '<h3>자체·공동 진단 응답에서 나온 신호 <small>(판단이며 데이터가 아님)</small></h3>' : ''}<ul>${r.survey.map((s) => `<li>${esc(s.fact)}${s.note ? `<div class="warn">⚠ ${esc(s.note)}</div>` : ''}</li>`).join('')}</ul>` : ''}
<h2>3. 원인 가설 상위 ${r.ranked.top.length}건</h2>${r.ranked.top.map(card).join('') || '<p>신호에 대응하는 원인 후보가 지식베이스에 없습니다.</p>'}
${r.ranked.rest.length ? `<h2>4. 그 밖의 후보 ${r.ranked.rest.length}건</h2><details><summary>펼치기</summary><ul>${r.ranked.rest.map((h) => `<li>[${esc(h.category)}] ${h.target ? esc(h.target) + ' — ' : ''}${esc(h.name)} (${esc(h.strength)})</li>`).join('')}</ul></details>` : ''}
${r.good.length ? `<h2>5. 내부 우수 사례 (이식 후보)</h2><ul>${r.good.map((s) => `<li>${esc(s.fact)}${s.note ? `<div class="warn">⚠ ${esc(s.note)}</div>` : ''}</li>`).join('')}</ul>` : ''}
<p class="src">지식베이스: ${esc(r.kbName)} v${esc(r.kbVersion)}</p></main></body></html>`;
}

/** 확인 질문 답변 템플릿: 상위 가설의 질문을 모두 나열 */
function answersTemplate(ranked) {
  const t = {};
  for (const h of ranked.top) t[`${h.causeId}${h.target ? '@' + h.target : ''}`] = Object.fromEntries(h.questions.map((q) => [q.id, q.answer ?? null]));
  return { _설명: '각 질문에 "yes" 또는 "no"를 넣고 다시 실행하면 순위가 조정됩니다. 모르면 null로 두세요. 키는 "원인ID@대상"이며 "원인ID"만 쓰면 모든 대상에 적용됩니다.', ...t };
}

module.exports = { splitFacts, build, toMarkdown, toHtml, answersTemplate, NOTICE };
