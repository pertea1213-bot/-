'use strict';
const ExcelJS = require('exceljs');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (x) => (x === null || x === undefined ? '-' : x);
const NOTICE = [
  '점수는 평가자의 판단(0~3)이며 통계 측정값이 아닙니다. 이 보고서는 판단 자체의 옳고 그름이 아니라 판단 사이의 차이, 근거의 유무, 문서·재무 데이터와의 어긋남을 점검합니다.',
  '문항과 개선 방향은 일반 기준에 근거한 초안입니다. 귀사 방법론으로 교체하기 전에는 참고용이며, 외부 제출용 인증·심사 결과가 아닙니다.',
];

async function writeTemplate(bank, file, { withConsultant = true } = {}) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('진단문항');
  const head = ['항목ID', '영역', '점검 항목', '필수/권장', '자체 점수(0-3)', ...(withConsultant ? ['컨설턴트 점수(0-3)'] : []), '근거(문서·기록명)', '메모'];
  ws.addRow(head).font = { bold: true };
  ws.columns = [{ width: 9 }, { width: 8 }, { width: 70 }, { width: 10 }, { width: 14 }, ...(withConsultant ? [{ width: 18 }] : []), { width: 34 }, { width: 30 }];
  const first = 2, last = first + bank.items.length - 1;
  for (const it of bank.items) ws.addRow([it.id, it.area, it.question, it.priority, null, ...(withConsultant ? [null] : []), '', '']);
  const scoreCols = withConsultant ? ['E', 'F'] : ['E'];
  for (const c of scoreCols) for (let r = first; r <= last; r++) ws.getCell(`${c}${r}`).dataValidation = { type: 'list', allowBlank: true, formulae: ['"0,1,2,3"'], showErrorMessage: true, errorTitle: '0~3', error: '0, 1, 2, 3 중에서 고르세요' };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const g = wb.addWorksheet('작성법');
  g.getColumn(1).width = 110;
  [
    '점수 기준(운영 수준): 0 = 없음(해당 절차·기준이 없다) / 1 = 관행(있긴 하나 사람마다 다르거나 구두로만 한다, 문서 없음) / 2 = 문서화(문서·양식이 있고 실제로 쓴다) / 3 = 점검·개선(문서화되어 있고 정기 점검·개선 기록까지 있다).',
    '모르겠거나 해당 없으면 비워 두세요. 0점과 다릅니다: 비운 항목은 "미응답"으로 따로 집계하고 점수에 넣지 않습니다.',
    '2점 이상을 주려면 근거 열에 문서·양식·기록의 이름을 적으세요. 근거가 없으면 보고서가 "근거 없음"으로 표시합니다.',
    '자체 점수는 기업 담당자가, 컨설턴트 점수는 컨설턴트가 서로 보지 않고 각자 채운 뒤 비교하는 것을 권합니다(서로 보면 점수가 한쪽으로 쏠립니다).',
    '개인 이름 등 식별 정보는 메모에 적지 마세요.',
  ].forEach((t) => g.addRow([t]));
  await wb.xlsx.writeFile(file);
}

function toMarkdown(r, meta = {}) {
  const L = ['# 자체·공동 진단 보고서', '', ...NOTICE.map((n) => `> ${n}`), ''];
  (r.warnings || []).forEach((w) => L.push(`> ⚠ ${w}`));
  L.push('', `평가자 응답: 자체 ${r.raters.self}문항, 컨설턴트 ${r.raters.consultant}문항 / 전체 ${r.rows.length}문항${meta.company ? ` / ${meta.company}` : ''}`);
  L.push('', '## 1. 영역별 운영 수준 (0~3)', '', '| 영역 | 종합 | 수준 | 자체 | 컨설턴트 | 자체−컨설턴트 | 응답 |', '|---|---|---|---|---|---|---|');
  r.areas.forEach((a) => L.push(`| ${a.area} | ${fmt(a.score)} | ${a.band} | ${fmt(a.self)} | ${fmt(a.consultant)} | ${fmt(a.selfVsConsultant)} | ${a.answered}/${a.total} |`));
  L.push('', '### 하위 영역', '', '| 영역 | 하위 영역 | 점수 | 응답 |', '|---|---|---|---|');
  r.areas.forEach((a) => a.subs.forEach((x) => L.push(`| ${a.area} | ${x.name} | ${x.answered ? x.score : '미진단'} | ${x.answered}/${x.total} |`)));
  const un = r.areas.filter((a) => a.uncovered.length).map((a) => `${a.area}(${a.uncovered.join('·')})`);
  if (un.length) L.push('', `> ⚠ 응답이 없는 하위 영역은 종합에 반영되지 않았습니다. 종합 점수가 실제보다 높게 보일 수 있습니다: ${un.join(', ')}`);
  L.push('', '종합은 두 평가자가 모두 답한 항목은 평균, 한쪽만 답한 항목은 그 값입니다. 응답이 60% 미만인 영역은 종합을 내지 않습니다.');
  if (r.finance) { L.push('', `## 재무 데이터 기반 수준 (설문과 별도, 0~3)`, `- 기준과 비교된 비율 ${r.finance.compared}개의 평균 ${r.finance.score} (유리 3·유사 2·주의 1·미흡 0): ${r.finance.ratios.map((x) => `${x.name} ${x.status}`).join(', ')}`); }
  L.push('', '## 2. 점수를 믿기 전에 확인할 항목');
  if (!r.flagged.length) L.push('- 표시된 항목이 없습니다(응답이 적으면 표시도 적습니다).');
  r.flagged.forEach((f) => { L.push(`- **${f.id}** [${f.area}] ${f.question}`); f.flags.forEach((x) => L.push(`  - ${x.text}`)); });
  L.push('', '## 3. 우선 개선 항목 (종합 1.5점 이하, 필수 우선)');
  if (!r.weak.length) L.push('- 없음');
  r.weak.forEach((w, i) => L.push(`${i + 1}. **${w.id}** [${w.area}·${w.priority}] ${w.question} — ${w.score}점\n   - 개선 방향: ${w.action}`));
  if (r.diagnosis) {
    L.push('', '## 원인 가설 (품질·생산·재무 영역)', `전체 확인 질문·개선 방향: ${r.diagnosis.file}`);
    if (!r.diagnosis.top.length) L.push('- 낮은 점수(1.5점 이하)에서 끌어낸 원인 후보가 없습니다.');
    r.diagnosis.top.forEach((t, i) => L.push(`${i + 1}. [${t.strength}] ${t.name} — 근거 문항: ${t.items.join(', ')}${t.related.length ? ` / 불량 진단 연결: ${t.related.join(', ')}` : ''}`));
  }
  L.push('', `## 4. 미응답 ${r.unanswered.length}문항`, r.unanswered.length ? r.unanswered.join(', ') : '없음');
  return L.join('\n') + '\n';
}

function toHtml(r, meta = {}) {
  const area = (a) => `<tr><td><b>${esc(a.area)}</b></td><td>${fmt(a.score)}</td><td>${esc(a.band)}</td><td>${fmt(a.self)}</td><td>${fmt(a.consultant)}</td><td>${fmt(a.selfVsConsultant)}</td><td>${a.answered}/${a.total}</td><td><span class="bar"><i style="width:${a.score === null ? 0 : (a.score / 3) * 100}%"></i></span></td></tr>`;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>자체·공동 진단</title><style>
body{font:14px/1.6 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1000px;margin:0 auto;padding:24px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}table{width:100%;border-collapse:collapse;background:#fff;margin:8px 0}th,td{padding:6px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.bar{display:inline-block;width:120px;height:10px;background:#e3e6eb;border-radius:5px;overflow:hidden}.bar i{display:block;height:100%;background:#2b6cb0}.fl{color:#9a4b00;font-size:13px}.card{background:#fff;border:1px solid #e3e6eb;border-radius:8px;padding:8px 14px;margin:8px 0}
</style></head><body><main><h1>자체·공동 진단 보고서</h1>${NOTICE.map((n) => `<div class="note">${esc(n)}</div>`).join('')}${(r.warnings || []).map((w) => `<div class="note">⚠ ${esc(w)}</div>`).join('')}
<p>평가자 응답: 자체 ${r.raters.self}문항, 컨설턴트 ${r.raters.consultant}문항 / 전체 ${r.rows.length}문항${meta.company ? ` / ${esc(meta.company)}` : ''}</p>
<h2>1. 영역별 운영 수준 (0~3)</h2><table><tr><th>영역</th><th>종합</th><th>수준</th><th>자체</th><th>컨설턴트</th><th>자체−컨설턴트</th><th>응답</th><th></th></tr>${r.areas.map(area).join('')}</table>
<h3>하위 영역</h3><table><tr><th>영역</th><th>하위 영역</th><th>점수</th><th>응답</th></tr>${r.areas.map((a) => a.subs.map((x) => `<tr><td>${esc(a.area)}</td><td>${esc(x.name)}</td><td>${x.answered ? x.score : '<b>미진단</b>'}</td><td>${x.answered}/${x.total}</td></tr>`).join('')).join('')}</table>${r.areas.some((a) => a.uncovered.length) ? `<div class="note">⚠ 응답이 없는 하위 영역은 종합에 반영되지 않았습니다. 종합 점수가 실제보다 높게 보일 수 있습니다: ${esc(r.areas.filter((a) => a.uncovered.length).map((a) => `${a.area}(${a.uncovered.join('·')})`).join(', '))}</div>` : ''}
<p class="fl">종합은 두 평가자가 모두 답한 항목은 평균, 한쪽만 답한 항목은 그 값입니다. 응답이 60% 미만인 영역은 종합을 내지 않습니다.</p>
${r.finance ? `<h3>재무 데이터 기반 수준 (설문과 별도)</h3><p>기준과 비교된 비율 ${r.finance.compared}개 평균 <b>${r.finance.score}</b> / 3 (유리 3·유사 2·주의 1·미흡 0)<br><small>${r.finance.ratios.map((x) => `${esc(x.name)} ${esc(x.status)}`).join(' · ')}</small></p>` : ''}
<h2>2. 점수를 믿기 전에 확인할 항목</h2>${r.flagged.length ? r.flagged.map((f) => `<div class="card"><b>${esc(f.id)}</b> [${esc(f.area)}] ${esc(f.question)}${f.flags.map((x) => `<div class="fl">⚠ ${esc(x.text)}</div>`).join('')}</div>`).join('') : '<p>표시된 항목이 없습니다(응답이 적으면 표시도 적습니다).</p>'}
<h2>3. 우선 개선 항목 <small>(종합 1.5점 이하, 필수 우선)</small></h2>${r.weak.length ? `<table><tr><th>항목</th><th>점검 내용</th><th>점수</th><th>개선 방향</th></tr>${r.weak.map((w) => `<tr><td>${esc(w.id)}<br><small>${esc(w.area)}·${esc(w.priority)}</small></td><td>${esc(w.question)}</td><td>${w.score}</td><td>${esc(w.action)}</td></tr>`).join('')}</table>` : '<p>없음</p>'}
${r.diagnosis ? `<h2>원인 가설 (품질·생산·재무 영역)</h2><p><small>전체 확인 질문·개선 방향: <a href="${esc(r.diagnosis.htmlFile)}">${esc(r.diagnosis.htmlFile)}</a></small></p>${r.diagnosis.top.length ? `<ol>${r.diagnosis.top.map((t) => `<li><b>[${esc(t.strength)}]</b> ${esc(t.name)}<br><small>근거 문항: ${esc(t.items.join(', '))}${t.related.length ? ` / 불량 진단 연결: ${esc(t.related.join(', '))}` : ''}</small></li>`).join('')}</ol>` : '<p>낮은 점수(1.5점 이하)에서 끌어낸 원인 후보가 없습니다.</p>'}` : ''}
<h2>4. 미응답 ${r.unanswered.length}문항</h2><p>${esc(r.unanswered.join(', ') || '없음')}</p></main></body></html>`;
}
module.exports = { writeTemplate, toMarkdown, toHtml, NOTICE };
