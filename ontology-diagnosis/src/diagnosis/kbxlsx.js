'use strict';
/* 지식베이스 ↔ 엑셀. 4개 시트(원인/신호조건/확인질문/개선방향)를 원인ID로 잇는다. 컨설턴트가 엑셀에서 편집하는 것을 전제로 한다. */
const ExcelJS = require('exceljs');
const { validate } = require('./kb');

const SHEETS = {
  원인: ['원인ID', '구분', '원인명', '설명', '출처·근거', '상태', '연계 요건ID(쉼표 구분)', '경영 영역 연계(줄바꿈 구분)', '종합 대상(예/아니오)', '적용 문제 유형(불량/제도/재무, 쉼표 구분, 비우면 전체)'],
  신호조건: ['원인ID', '신호', '차원 / 요건ID / 유형 키워드(쉼표)', '상태(쉼표 구분, 요건 신호만)'],
  확인질문: ['원인ID', '질문ID', '질문 ({target}=대상)', '지지하는 답(yes/no)'],
  개선방향: ['원인ID', '시기(즉시/단기/중기)', '조치', '검증 지표'],
};
const HELP = [
  ['이 파일은 원인·개선 지식베이스입니다. 4개 시트는 "원인ID"로 연결됩니다.'],
  ['신호: hot(특정 차원에 불량 집중, 차원=설비/작업자/공정 등 또는 *), period-out, persistent, diffuse, rework, process-defect, gap(제도 요건 미비, 차원란에 요건ID), defect-type(불량 유형명에 포함된 키워드, 차원란에 쉼표로 나열), ratio(재무비율 판정: 차원란에 지표명, 상태란에 미흡/주의), pattern(복합 재무 패턴명), assess(자체·공동 진단 문항ID가 낮음: 차원란에 문항ID).'],
  ['확인 질문은 "yes/no"로 답할 수 있게 쓰고, 어느 답이 이 원인을 지지하는지 적습니다.'],
  ['출처·근거가 비어 있으면 불러올 때 거부됩니다. 상태가 "초안"이면 보고서에 초안 경고가 표시됩니다.'],
];

const cell = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') return v.richText ? v.richText.map((r) => r.text).join('') : v.text ?? v.result ?? '';
  return String(v).trim();
};
const list = (s) => cell(s).split(/[,\n;、]/).map((x) => x.trim()).filter(Boolean);

async function exportKb(kb, file) {
  const wb = new ExcelJS.Workbook();
  const add = (name, rows, widths) => {
    const ws = wb.addWorksheet(name);
    ws.addRow(SHEETS[name]).font = { bold: true };
    ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF0F4' } };
    rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c, i) => { c.width = widths[i] || 20; c.alignment = { wrapText: true, vertical: 'top' }; });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  };
  add('원인', kb.causes.map((c) => [c.id, c.category, c.name, c.description, c.source, c.status, (c.requirements || []).join(', '), (c.cross || []).join('\n'), c.aggregate ? '예' : '아니오', (c.problemTypes || []).join(', ')]), [10, 8, 34, 50, 44, 8, 16, 40, 12, 22]);
  add('신호조건', kb.causes.flatMap((c) => c.triggers.map((t) => [c.id, t.signal, t.dim || t.requirement || (t.match || []).join(', ') || t.metric || t.name || t.item || '', (t.status || []).join(', ')])), [10, 16, 18, 22]);
  add('확인질문', kb.causes.flatMap((c) => (c.confirm || []).map((q) => [c.id, q.id, q.q, q.supports])), [10, 10, 70, 14]);
  add('개선방향', kb.causes.flatMap((c) => c.directions.map((d) => [c.id, d.horizon, d.action, d.metric])), [10, 10, 60, 40]);
  const h = wb.addWorksheet('사용법');
  HELP.forEach((r) => h.addRow(r));
  h.getColumn(1).width = 120;
  await wb.xlsx.writeFile(file);
}

function rowsOf(ws, cols) {
  const out = [];
  if (!ws) return out;
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const r = cols.map((_, i) => cell(row.getCell(i + 1).value));
    if (r.some(Boolean)) out.push({ n, r });
  });
  return out;
}

async function importKb(file, meta = {}) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  const need = Object.keys(SHEETS).filter((n) => !wb.getWorksheet(n));
  if (need.length) throw new Error(`필수 시트가 없습니다: ${need.join(', ')} (exportKb로 만든 형식을 사용하세요)`);
  const byId = new Map(), order = [];
  const errs = [];
  for (const { n, r } of rowsOf(wb.getWorksheet('원인'), SHEETS.원인)) {
    const [id, category, name, description, source, status, reqs, cross, agg, ptypes] = r;
    if (!id) { errs.push(`원인 시트 ${n}행: 원인ID가 없습니다.`); continue; }
    if (byId.has(id)) { errs.push(`원인 시트 ${n}행: 원인ID "${id}"가 중복됩니다.`); continue; }
    const c = { id, category, name, description, source, status: status || '초안', requirements: list(reqs), cross: cell(cross).split('\n').map((x) => x.trim()).filter(Boolean), aggregate: agg === '예', ...(list(ptypes).length ? { problemTypes: list(ptypes) } : {}), triggers: [], confirm: [], directions: [] };
    byId.set(id, c); order.push(c);
  }
  const owner = (id, sheet, n) => { const c = byId.get(id); if (!c) errs.push(`${sheet} 시트 ${n}행: 원인 시트에 없는 원인ID "${id}"`); return c; };
  for (const { n, r } of rowsOf(wb.getWorksheet('신호조건'), SHEETS.신호조건)) {
    const c = owner(r[0], '신호조건', n); if (!c) continue;
    const t = { signal: r[1] };
    if (r[1] === 'hot') t.dim = r[2] || '*';
    if (r[1] === 'defect-type') t.match = list(r[2]);
    if (r[1] === 'ratio') { t.metric = r[2]; const st = list(r[3]); if (st.length) t.status = st; }
    if (r[1] === 'pattern') t.name = r[2];
    if (r[1] === 'assess') t.item = r[2];
    if (r[1] === 'gap') { t.requirement = r[2]; const st = list(r[3]); if (st.length) t.status = st; }
    c.triggers.push(t);
  }
  for (const { n, r } of rowsOf(wb.getWorksheet('확인질문'), SHEETS.확인질문)) { const c = owner(r[0], '확인질문', n); if (c) c.confirm.push({ id: r[1], q: r[2], supports: r[3].toLowerCase() }); }
  for (const { n, r } of rowsOf(wb.getWorksheet('개선방향'), SHEETS.개선방향)) { const c = owner(r[0], '개선방향', n); if (c) c.directions.push({ horizon: r[1], action: r[2], metric: r[3] }); }
  if (errs.length) throw new Error('엑셀 지식베이스 오류:\n - ' + errs.join('\n - '));
  return validate({ name: meta.name || '지식베이스(엑셀)', version: meta.version || `xlsx-${new Date().toISOString().slice(0, 10)}`, problem: meta.problem || '', note: meta.note || '엑셀에서 불러온 지식베이스', causes: order });
}

module.exports = { exportKb, importKb };
