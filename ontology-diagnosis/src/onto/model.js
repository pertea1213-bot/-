'use strict';
/* 상위 모델 적재와 자체 점검 */
const fs = require('fs');
const path = require('path');
const defaultFile = () => path.join(__dirname, '..', '..', 'knowledge', 'onto', 'upper-model.v0.json');

function load(file = defaultFile()) { return check(JSON.parse(fs.readFileSync(file, 'utf8'))); }

/** 모델 자체가 일관적인지: id 유일, 관계의 domain·range와 제약이 실제 유형을 가리키는가 */
function check(m) {
  const errs = [];
  const types = new Map(), rels = new Map();
  for (const t of m.types || []) { if (types.has(t.id)) errs.push(`유형 id 중복: ${t.id}`); types.set(t.id, t); }
  for (const r of m.relations || []) {
    if (rels.has(r.id)) errs.push(`관계 id 중복: ${r.id}`); rels.set(r.id, r);
    for (const side of ['domain', 'range']) {
      if (!Array.isArray(r[side]) || !r[side].length) errs.push(`관계 ${r.id}: ${side}가 비어 있습니다`);
      for (const t of r[side] || []) if (!types.has(t)) errs.push(`관계 ${r.id}: ${side}의 유형 "${t}"이(가) 정의되지 않았습니다`);
    }
  }
  for (const c of m.constraints || []) {
    if (!types.has(c.type)) errs.push(`제약 ${c.id}: 유형 "${c.type}" 미정의`);
    for (const r of [].concat(c.require?.rel || [])) if (!rels.has(r)) errs.push(`제약 ${c.id}: 관계 "${r}" 미정의`);
    if (!['out', 'in'].includes(c.require?.dir)) errs.push(`제약 ${c.id}: dir은 out 또는 in`);
  }
  if (errs.length) throw new Error('상위 모델 오류:\n- ' + errs.join('\n- '));
  return { ...m, typeById: types, relById: rels };
}
module.exports = { load, check, defaultFile };
