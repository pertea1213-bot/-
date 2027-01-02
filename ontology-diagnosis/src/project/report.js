'use strict';
const JSZip = require('jszip');
const P = require('./index');

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const NOTICE = [
  '이 문서는 검토용 초안입니다. 과제 초안은 실행 승인이 아니고, 과제 완료는 효과를 뜻하지 않으며, 최종 승인·발행·외부 제출은 사람이 별도로 합니다.',
  '원인 후보는 초안 지식베이스와 설문·데이터 신호에서 나온 가설이며 확정이 아닙니다. 성과 수치는 입력된 실측과 출처에 근거하고, 과제와 수치 변화 사이의 인과는 확인되지 않았습니다.',
];
const n = (x, u = '') => (x === null || x === undefined ? '-' : `${x}${u ? ' ' + u : ''}`);

/** 보고서를 블록 배열로 만든다: {h:1|2, t} / {p} / {li} / {table:{head,rows}} — md·html·docx가 같은 본문을 쓴다. */
function blocks(p) {
  const S = P.summarize(p);
  const B = [{ h: 1, t: `${p.name} — 진단·개선 기록 보고서 (초안)` }];
  NOTICE.forEach((t) => B.push({ note: t }));
  B.push({ p: `${p.company ? p.company + ' / ' : ''}작성 기준일 ${P.today()} / 프로젝트 생성 ${p.created}` });

  B.push({ h: 2, t: '1. 접수 자료' });
  if (!p.intake.length) B.push({ p: '접수 기록이 없습니다.' });
  else B.push({ table: { head: ['접수', '파일', '크기(byte)', '날짜', '보안', '해시(앞 12자)', '비고'], rows: p.intake.map((x) => [x.id, x.file, x.bytes, x.date, x.security, x.sha256.slice(0, 12), x.duplicateOf ? `${x.duplicateOf}과 동일 내용` : x.note]) } }, { p: '접수는 내용 확인이나 승인이 아닙니다. 같은 해시는 같은 내용의 파일입니다.' });

  B.push({ h: 2, t: '2. 진단 요약 (원인 가설)' });
  if (!p.causes.length) B.push({ p: '진단 결과가 연결되지 않았습니다.' });
  else B.push({ table: { head: ['원인', '증거 강도', '가설', '출처'], rows: p.causes.map((c) => [c.causeId + (c.target ? ` (${c.target})` : ''), c.strength, c.name, c.source]) } }, { p: '"증거 강도"는 상대 표시이며 확률이 아닙니다. 원인이 확정된 것이 아닙니다.' });

  B.push({ h: 2, t: '3. 과제' });
  B.push({ p: `전체 ${S.total}건: ${P.TASK_STATUS.map((s) => `${s} ${S.tasks[s]}`).join(' / ')}` });
  if (S.overdue.length) B.push({ warn: `기한이 지난 미완료 과제: ${S.overdue.join(', ')}` });
  if (S.noProgress.length) B.push({ warn: `계획·진행 상태인데 진행 기록이 없는 과제: ${S.noProgress.join(', ')}` });
  if (p.tasks.length) B.push({ table: { head: ['과제', '내용', '원인', '시기', '담당', '기한', '상태', '검증 지표'], rows: p.tasks.map((t) => [t.id, t.title, `${t.causeId}(${t.causeStrength})`, t.horizon, n(t.owner), n(t.due), t.status, t.metric]) } });

  B.push({ h: 2, t: '4. 진행 기록' });
  if (!p.progress.length) B.push({ p: '진행 기록이 없습니다.' });
  else B.push({ table: { head: ['기록', '과제', '날짜', '한 일', '확인한 결과', '근거 자료'], rows: p.progress.map((x) => [x.id, x.task, x.date, x.did, n(x.result), n(x.evidence)]) } });

  B.push({ h: 2, t: '5. 성과' });
  const o = S.outcomes;
  B.push({ p: `결과 지표 ${p.results.filter((r) => r.kind === 'outcome').length}건 중 실측 ${o.measured}건 / 개선 ${o.improved}건 / 목표 달성 ${o.achieved}건 / 악화 ${o.worse}건 / 실측 없음 ${o.unmeasured}건` });
  const out = p.results.filter((r) => r.kind === 'outcome');
  if (out.length) B.push({ table: { head: ['기록', '과제', '지표', '좋은 방향', '기준', '목표', '실측', '판정', '목표 달성도', '실측 출처', '기준·실측 기간'], rows: out.map((r) => { const e = P.evalResult(r); return [r.id, n(r.task), r.metric, r.better === 'lower' ? '낮을수록' : '높을수록', n(r.baseline, r.unit), n(r.target, r.unit), n(r.actual, r.unit), e.verdict, e.attainment !== undefined ? `${e.attainment}%` : '-', n(r.source), `${n(r.periodBase)} → ${n(r.periodActual)}`]; }) } });
  out.forEach((r) => P.warningsOf(r).forEach((w) => B.push({ warn: `${r.id} ${r.metric}: ${w}` })));
  if (S.doneWithoutResult.length) B.push({ warn: `완료 과제 중 실측 결과 지표가 없는 과제: ${S.doneWithoutResult.join(', ')} (완료만으로는 효과를 알 수 없음)` });
  const act = p.results.filter((r) => r.kind === 'activity');
  if (act.length) { B.push({ h: 3, t: '활동 지표 (성과 아님)' }); B.push({ table: { head: ['기록', '과제', '지표', '기준', '목표', '실측', '출처'], rows: act.map((r) => [r.id, n(r.task), r.metric, n(r.baseline, r.unit), n(r.target, r.unit), n(r.actual, r.unit), n(r.source)]) } }, { p: '활동 지표는 한 일의 양을 잰 것으로 개선 건수에 포함하지 않습니다.' }); }

  B.push({ h: 2, t: '6. 한계와 확인할 사항' });
  ['원인 지식베이스와 문항은 초안(일반론)이며 귀사 방법론으로 검증되지 않았습니다.', '성과 수치는 도구가 실측 여부를 검증하지 못합니다. 출처 자료와 대조가 필요합니다.', '결과 지표 1회 측정은 잠정이며, 변동 범위와 다른 요인(계절·수주 변화 등)을 배제하지 못했습니다.', ...(p.notes || [])].forEach((t) => B.push({ li: t }));
  return B;
}

function toMarkdown(p) {
  const L = [];
  for (const b of blocks(p)) {
    if (b.h) L.push('', '#'.repeat(b.h) + ' ' + b.t);
    else if (b.note) L.push(`> ${b.note}`);
    else if (b.warn) L.push(`> ⚠ ${b.warn}`);
    else if (b.p) L.push('', b.p);
    else if (b.li) L.push(`- ${b.li}`);
    else if (b.table) { const c = (x) => String(x ?? '').replace(/\|/g, '/').replace(/\n/g, ' '); L.push('', `| ${b.table.head.join(' | ')} |`, `|${b.table.head.map(() => '---').join('|')}|`, ...b.table.rows.map((r) => `| ${r.map(c).join(' | ')} |`)); }
  }
  return L.join('\n').replace(/^\n/, '') + '\n';
}
function toHtml(p) {
  const H = blocks(p).map((b) => b.h ? `<h${b.h}>${esc(b.t)}</h${b.h}>` : b.note ? `<div class="note">${esc(b.note)}</div>` : b.warn ? `<div class="warn">⚠ ${esc(b.warn)}</div>` : b.p ? `<p>${esc(b.p)}</p>` : b.li ? `<li>${esc(b.li)}</li>` : `<table><tr>${b.table.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${b.table.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`).join('\n');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${esc(p.name)} — 진단·개선 기록</title><style>body{font:14px/1.6 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1100px;margin:0 auto;padding:24px}table{width:100%;border-collapse:collapse;background:#fff;margin:8px 0}th,td{padding:6px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top;font-size:13px}th{background:#eef0f4}.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.warn{color:#9a4b00;margin:4px 0}</style></head><body><main>${H}</main></body></html>`;
}

const run = (t, o = '') => `<w:r><w:rPr>${o}</w:rPr><w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
const para = (t, o = '', ppr = '') => `<w:p><w:pPr>${ppr}</w:pPr>${run(t, o)}</w:p>`;
async function toDocx(p) {
  const body = blocks(p).map((b) => {
    if (b.h) return para(b.t, `<w:b/><w:sz w:val="${b.h === 1 ? 36 : b.h === 2 ? 28 : 24}"/>`, '<w:spacing w:before="240" w:after="80"/>');
    if (b.note) return para(b.note, '<w:i/><w:color w:val="7A5200"/>');
    if (b.warn) return para('⚠ ' + b.warn, '<w:color w:val="9A4B00"/>');
    if (b.p) return para(b.p);
    if (b.li) return para('• ' + b.li);
    const cell = (t, bold) => `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${para(String(t ?? ''), `${bold ? '<w:b/>' : ''}<w:sz w:val="18"/>`)}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tr>${b.table.head.map((h) => cell(h, true)).join('')}</w:tr>${b.table.rows.map((r) => `<w:tr>${r.map((c) => cell(c)).join('')}</w:tr>`).join('')}</w:tbl>${para('')}`;
  }).join('');
  const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  z.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="900" w:right="900" w:bottom="900" w:left="900"/></w:sectPr></w:body></w:document>`);
  return z.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
module.exports = { toMarkdown, toHtml, toDocx, blocks, NOTICE };
