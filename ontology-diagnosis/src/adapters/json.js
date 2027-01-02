'use strict';
const { toArr, localName, cleanLabel } = require('../util');
const { mapRelation } = require('./relmap');

const pick = (o, keys) => { for (const k of keys) if (o && o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]; return undefined; };
const LABEL_KEYS = ['label', 'name', 'title', 'prefLabel', 'rdfs:label', '명칭', '이름', '개념'];
const ID_KEYS = ['id', '@id', 'iri', 'uri', 'code', '코드'];
const DEF_KEYS = ['definition', 'description', 'comment', 'rdfs:comment', '정의', '설명'];
const textOf = (v) => (v && typeof v === 'object' ? v['@value'] ?? v.value ?? v['#text'] ?? '' : v);

function nodeFrom(g, o, src, declared = true, unique = false) {
  const id = String(pick(o, ID_KEYS) ?? pick(o, LABEL_KEYS));
  const labelRaw = textOf(pick(o, LABEL_KEYS));
  const label = labelRaw ? String(labelRaw) : /^[a-z]+:\/\//i.test(id) ? localName(id) : id;
  const typeRaw = String(textOf(pick(o, ['type', '@type', '유형'])) ?? '');
  const type = /instance|individual|개체|인스턴스/i.test(typeRaw) ? 'instance' : /property|속성/i.test(typeRaw) ? 'property' : 'class';
  g.addNode(id, { label, type, definition: String(textOf(pick(o, DEF_KEYS)) ?? ''), src, declared, unique });
  return id;
}

function walkTree(g, o, parent, src) {
  const id = nodeFrom(g, o, src);
  if (parent !== null) g.addEdge(id, parent, 'subClassOf', { src });
  for (const c of toArr(o.children ?? o.subclasses ?? o['하위'])) walkTree(g, c, id, src);
}

function load(g, text, src) {
  const data = JSON.parse(text);
  const root = Array.isArray(data) ? { nodes: data } : data;

  // 1) 트리 형태 {name, children:[…]}
  if (root.children && !root.nodes && !root['@graph']) return walkTree(g, root, null, src);

  // 2) JSON-LD 단순형 / 노드-간선형 / 클래스 목록형
  const list = root['@graph'] || root.nodes || root.classes || root.concepts || root.terms || [];
  for (const o of toArr(list)) {
    if (o.children) { walkTree(g, o, null, src); continue; }
    const id = nodeFrom(g, o, src, true, true);
    const parent = pick(o, ['parent', 'parentId', 'subClassOf', 'rdfs:subClassOf', 'broader', '상위']);
    for (const p of toArr(parent)) g.addEdge(id, String(textOf(p?.['@id'] ?? p) ), 'subClassOf', { src });
    const partOf = pick(o, ['partOf', 'part_of', '부분']);
    for (const p of toArr(partOf)) g.addEdge(id, String(p?.['@id'] ?? p), 'partOf', { src });
    for (const s of toArr(pick(o, ['synonyms', 'aliases', '동의어']))) g.addEdge(id, String(s), 'equivalent', { src });
    for (const r of toArr(o.relations)) {
      const m = mapRelation(r.type ?? r.rel ?? r.relation ?? 'related');
      const t = String(r.target ?? r.to ?? r.object);
      m.inv ? g.addEdge(t, id, m.rel, { src, name: m.name }) : g.addEdge(id, t, m.rel, { src, name: m.name });
    }
  }
  for (const e of toArr(root.edges || root.links || root.relations)) {
    const from = pick(e, ['from', 'source', 'subject', 'domain']);
    const to = pick(e, ['to', 'target', 'object', 'range']);
    if (from === undefined || to === undefined) { g.warn(`${src}: from/to가 없는 간선 1건을 건너뜀`); continue; }
    const m = mapRelation(pick(e, ['rel', 'relation', 'type', 'predicate', 'label']) ?? 'related');
    m.inv ? g.addEdge(String(to), String(from), m.rel, { src, name: m.name }) : g.addEdge(String(from), String(to), m.rel, { src, name: m.name });
  }
  if (!g.nodes.size) g.warn(`${src}: 인식 가능한 노드가 없습니다 (nodes/classes/@graph/children 키를 기대).`);
}

module.exports = { load };
