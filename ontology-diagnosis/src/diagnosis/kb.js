'use strict';
const fs = require('fs');

const SIGNALS = new Set(['hot', 'period-out', 'persistent', 'diffuse', 'rework', 'process-defect', 'gap', 'defect-type', 'ratio', 'pattern', 'assess']);
const HORIZON = new Set(['즉시', '단기', '중기']);

function validate(kb) {
  const err = [];
  if (!kb || !Array.isArray(kb.causes) || !kb.causes.length) throw new Error('지식베이스에 causes 배열이 없습니다.');
  const ids = new Set();
  for (const c of kb.causes) {
    const at = `원인 ${c.id || '(id 없음)'}`;
    if (!c.id) err.push(`${at}: id가 없습니다.`);
    else if (ids.has(c.id)) err.push(`${at}: id가 중복됩니다.`);
    ids.add(c.id);
    if (!c.name) err.push(`${at}: name이 없습니다.`);
    if (!Array.isArray(c.triggers) || !c.triggers.length) err.push(`${at}: triggers가 없습니다.`);
    for (const t of c.triggers || []) {
      if (!SIGNALS.has(t.signal)) err.push(`${at}: 알 수 없는 신호 "${t.signal}" (허용: ${[...SIGNALS].join(', ')})`);
      if (t.signal === 'defect-type' && (!Array.isArray(t.match) || !t.match.length)) err.push(`${at}: defect-type 신호에는 유형 키워드 목록(match)이 필요합니다.`);
      if (t.signal === 'ratio' && !t.metric) err.push(`${at}: ratio 신호에는 지표명(metric)이 필요합니다.`);
      if (t.signal === 'pattern' && !t.name) err.push(`${at}: pattern 신호에는 패턴 이름(name)이 필요합니다.`);
      if (t.signal === 'assess' && !t.item) err.push(`${at}: assess 신호에는 문항ID(item)가 필요합니다.`);
      if (t.signal === 'gap' && !t.requirement) err.push(`${at}: gap 신호에는 요건ID(requirement)가 필요합니다.`);
    }
    if (!Array.isArray(c.directions) || !c.directions.length) err.push(`${at}: directions(개선 방향)가 없습니다.`);
    for (const d of c.directions || []) if (!HORIZON.has(d.horizon)) err.push(`${at}: horizon은 즉시/단기/중기 중 하나여야 합니다 ("${d.horizon}").`);
    const q = new Set();
    for (const f of c.confirm || []) {
      if (!f.id || q.has(f.id)) err.push(`${at}: 확인 질문 id가 없거나 중복됩니다.`);
      q.add(f.id);
      if (!['yes', 'no'].includes(f.supports)) err.push(`${at}: 질문 ${f.id}의 supports는 yes/no 여야 합니다.`);
    }
    if (c.problemTypes !== undefined && (!Array.isArray(c.problemTypes) || c.problemTypes.some((t) => !['불량', '제도', '재무', '품질체계', '생산체계', '재무체계', '인사체계', '마케팅체계'].includes(t)))) err.push(`${at}: problemTypes는 불량/제도 배열이어야 합니다.`);
    if (!c.source) err.push(`${at}: source(출처·근거)가 비어 있습니다. 근거 없는 규칙은 허용하지 않습니다.`);
  }
  if (err.length) throw new Error('지식베이스 검증 실패:\n - ' + err.join('\n - '));
  return kb;
}

function loadKb(file) {
  return validate(JSON.parse(fs.readFileSync(file, 'utf8')));
}

/** .json 또는 .xlsx */
async function loadKbFile(file) {
  if (/\.xlsx$/i.test(file)) return require('./kbxlsx').importKb(file);
  return loadKb(file);
}

module.exports = { loadKb, loadKbFile, validate };
