'use strict';
const { normKey } = require('../util');

/** 표/JSON의 관계명 문자열 → 표준 관계. inv=true면 (주어,목적어)를 뒤집는다. */
const TABLE = [
  ['subClassOf', false, ['subclassof', 'isa', 'is-a', 'a', 'kindof', 'typeof', '일종', '종류', '하위개념', '하위', '하위분류', '세부유형', 'narrowerthan', 'rdfssubclassof', 'skosbroader', 'broader', 'parent', '상위']],
  ['subClassOf', true, ['superclassof', 'hassubclass', 'narrower', 'skosnarrower', 'child', 'children', '상위개념', '포함분류']],
  ['partOf', false, ['partof', 'part-of', 'componentof', 'memberof', 'ispartof', '일부', '구성요소', '부분', '구성원']],
  ['partOf', true, ['haspart', 'has-part', 'consistsof', 'composedof', 'contains', 'includes', '구성', '포함', '구성됨', '포함함']],
  ['instanceOf', false, ['instanceof', 'type', 'rdftype', '인스턴스', '개체', '사례']],
  ['equivalent', false, ['equivalent', 'equivalentclass', 'sameas', 'synonym', 'synonymof', 'exactmatch', '동의어', '유의어', '동일', '같음']],
  ['disjoint', false, ['disjoint', 'disjointwith', '배타', '상호배타', '배타적', '양립불가']],
];

const MAP = new Map();
for (const [rel, inv, names] of TABLE) for (const n of names) MAP.set(normKey(n), { rel, inv });

function mapRelation(text) {
  const k = normKey(text);
  const hit = MAP.get(k);
  if (hit) return { ...hit };
  return { rel: 'related', inv: false, name: String(text).trim() || 'related' };
}

module.exports = { mapRelation };
