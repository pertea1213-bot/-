'use strict';
/* 표준 모델 가져오기: 귀하가 표(엑셀·CSV)로 주는 "요건 목록"을 진단 엔진의 표준(JSON)으로 바꾸고 상위 모델에 비춰 검증한다.
   한 행 = 요건 1개. 열 이름은 한글 고정(아래 COLS). 모르는 열은 무시하지 않고 경고한다. */
const COLS = {
  id: ['요건ID', '요건id', 'ID', 'id'], text: ['요건', '요건내용', '내용'], each: ['대상유형(각각)', '각각', 'each'], exists: ['대상유형(존재)', '존재', 'exists'],
  rel: ['필요관계', '관계', 'rel'], dir: ['방향', 'dir'], whenAttr: ['조건속성', 'when속성'], whenIn: ['조건값', 'when값'],
  cause: ['원인', '원인가설'], counter: ['반례', '반례후보'], confirm: ['확인질문', '확인 질문'], directions: ['개선방향', '개선 방향'], source: ['출처', '근거'],
};
const TEMPLATE_HEAD = ['요건ID', '요건', '대상유형(각각)', '대상유형(존재)', '필요관계', '방향', '조건속성', '조건값', '원인', '반례', '확인질문', '개선방향', '출처'];
const TEMPLATE_ROWS = [
  ['R1', '검사 판정에는 적용한 품질 기준 버전이 있다', 'judgement', '', 'governed_by', 'out', '', '', '판정이 어느 기준으로 내려졌는지 추적할 수 없어 재현이 어렵다', '기준은 있었으나 기록에 연결하지 않았을 수 있다', '이 판정에 적용한 기준 문서·버전은? | 기준 개정 이력은?', '판정 기록에 기준 버전 필수 항목 추가 | 기준 개정 시 재판정 규칙 수립', '(예시) 사내 품질 규정 제3조'],
  ['R2', '수행 중인 조치에는 범위가 한정된 승인이 있다', 'action', '', 'permits_within_scope', 'in', 'state', '진행|완료', '승인 없이 조치가 수행되었을 수 있다', '구두 승인 후 기록을 나중에 남기려 했을 수 있다', '승인한 권한자·범위·일시는?', '승인 전 착수 금지 규칙', '(예시)'],
  ['R3', '검사 판정이 한 건 이상 존재한다', '', 'judgement', '', '', '', '', '검사 판정 기록이 없어 품질 상태를 주장할 근거가 없다', '판정은 했으나 자료로 제출되지 않았을 수 있다', '검사 결과 기록은 어디에 보관되는가?', '검사 결과의 기록·보관 절차 수립', '(예시)'],
];
const pick = (row, head, names) => { for (const n of names) { const i = head.indexOf(n); if (i >= 0) return String(row[i] ?? '').trim(); } return ''; };
const list = (s) => String(s || '').split(/\s*[|\n]\s*/).map((x) => x.trim()).filter(Boolean);

/** rows: 2차원 배열(첫 행 머리글). M: 상위 모델(check 통과본). 반환 {standard, errors, warnings} */
function fromRows(rows, M, { id = 'STD-USER', name = '사용자 표준', status = '초안(가져옴, 미승인)' } = {}) {
  const errors = [], warnings = [];
  const head = (rows[0] || []).map((h) => String(h).trim());
  const known = new Set(Object.values(COLS).flat());
  head.filter((h) => h && !known.has(h)).forEach((h) => warnings.push(`알 수 없는 열 "${h}"은(는) 사용하지 않았습니다`));
  for (const k of ['id', 'text', 'cause', 'counter', 'confirm', 'directions']) if (!COLS[k].some((n) => head.includes(n))) errors.push(`필수 열이 없습니다: ${COLS[k][0]}`);
  if (!COLS.each.some((n) => head.includes(n)) && !COLS.exists.some((n) => head.includes(n))) errors.push('"대상유형(각각)" 또는 "대상유형(존재)" 열이 필요합니다');
  if (errors.length) return { standard: null, errors, warnings };
  const seen = new Set(), requirements = [];
  rows.slice(1).forEach((r, i) => {
    if (!r.some((c) => String(c ?? '').trim())) return;
    const line = i + 2, g = (k) => pick(r, head, COLS[k]);
    const q = { id: g('id'), text: g('text') };
    const bad = (m) => errors.push(`${line}행(${q.id || '?'}): ${m}`);
    if (!q.id) return bad('요건ID가 없습니다');
    if (seen.has(q.id)) return bad('요건ID가 중복됩니다'); seen.add(q.id);
    if (!q.text) bad('요건 내용이 없습니다');
    const each = g('each'), ex = g('exists');
    if (!!each === !!ex) return bad('"대상유형(각각)"과 "대상유형(존재)" 중 하나만 채워야 합니다');
    const type = each || ex;
    if (!M.typeById.has(type)) return bad(`대상유형 "${type}"이(가) 상위 모델에 없습니다(가능: ${[...M.typeById.keys()].join(', ')})`);
    if (each) q.each = each; else q.exists = ex;
    if (each) {
      const rel = g('rel'), dir = g('dir');
      if (!M.relById.has(rel)) return bad(`필요관계 "${rel}"이(가) 상위 모델에 없습니다(가능: ${[...M.relById.keys()].join(', ')})`);
      if (!['out', 'in'].includes(dir)) return bad('방향은 out(이 대상에서 나감) 또는 in(이 대상으로 들어옴)');
      const R = M.relById.get(rel), ends = dir === 'out' ? R.domain : R.range;
      if (!ends.includes(type)) return bad(`"${R.name}" 관계는 ${type}에서 ${dir === 'out' ? '나갈' : '들어올'} 수 없습니다(허용 유형: ${ends.join(', ')})`);
      q.rel = rel; q.dir = dir;
      const wa = g('whenAttr'), wv = list(g('whenIn'));
      if (!!wa !== !!wv.length) return bad('조건속성과 조건값은 함께 채워야 합니다');
      if (wa) q.when = { attr: wa, in: wv };
    } else if (g('rel') || g('dir')) warnings.push(`${line}행(${q.id}): 존재 요건에는 필요관계·방향을 쓰지 않습니다(무시함)`);
    for (const k of ['cause', 'counter']) { q[k] = g(k); if (!q[k]) bad(`${k === 'cause' ? '원인' : '반례'}이(가) 비었습니다(진단 보고서에 필요)`); }
    q.confirm = list(g('confirm')); q.directions = list(g('directions'));
    if (!q.confirm.length) bad('확인질문이 비었습니다'); if (!q.directions.length) bad('개선방향이 비었습니다');
    const src = g('source'); if (src) q.source = src; else warnings.push(`${line}행(${q.id}): 출처가 없습니다. 어디서 온 요건인지 기록해 두세요`);
    q.text = q.text.trim();
    requirements.push(q);
  });
  if (!requirements.length && !errors.length) errors.push('요건 행이 없습니다');
  return { standard: errors.length ? null : { id, name, status, requirements }, errors, warnings };
}
const templateRows = () => [TEMPLATE_HEAD, ...TEMPLATE_ROWS];
const toCsv = (rows) => '\uFEFF' + rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(',')).join('\n') + '\n';
module.exports = { fromRows, templateRows, templateCsv: () => toCsv(templateRows()), COLS, TEMPLATE_HEAD };
