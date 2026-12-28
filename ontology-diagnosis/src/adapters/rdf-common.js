'use strict';
const { localName } = require('../util');

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
  owl: 'http://www.w3.org/2002/07/owl#',
  skos: 'http://www.w3.org/2004/02/skos/core#',
  dcterms: 'http://purl.org/dc/terms/',
};
const I = (ns, n) => NS[ns] + n;

const CLASS_TYPES = new Set([I('owl', 'Class'), I('rdfs', 'Class'), I('skos', 'Concept')]);
const PROP_TYPES = new Set([
  I('owl', 'ObjectProperty'), I('owl', 'DatatypeProperty'), I('owl', 'AnnotationProperty'),
  I('rdf', 'Property'), I('owl', 'TransitiveProperty'), I('owl', 'SymmetricProperty'),
  I('owl', 'FunctionalProperty'),
]);
const SKIP_TYPES = new Set([I('owl', 'Ontology'), I('owl', 'Restriction'), I('owl', 'AllDisjointClasses'), I('skos', 'ConceptScheme'), I('skos', 'Collection')]);
const LABEL_P = new Set([I('rdfs', 'label'), I('skos', 'prefLabel')]);
const ALT_P = new Set([I('skos', 'altLabel')]);
const DEF_P = new Set([I('rdfs', 'comment'), I('skos', 'definition'), I('dcterms', 'description'), I('skos', 'scopeNote')]);
const META = (iri) => Object.values(NS).some((p) => iri.startsWith(p));
const isBnode = (x) => typeof x === 'string' && x.startsWith('_:');

/**
 * triples: [{s, p, o, lit:boolean, lang?}] — 전부 전개된 IRI. 블랭크 노드는 '_:'.
 * OWL 제약(Restriction)은 노드/간선으로 만들지 않는다(진단 범위 밖) — 건수만 경고로 남긴다.
 */
function interpretTriples(g, triples, src) {
  const types = new Map();
  for (const t of triples) {
    if (t.p === I('rdf', 'type') && !t.lit) {
      if (!types.has(t.s)) types.set(t.s, new Set());
      types.get(t.s).add(t.o);
    }
  }
  const kindOf = (s) => {
    const ts = types.get(s);
    if (!ts) return null;
    if ([...ts].some((x) => SKIP_TYPES.has(x))) return 'skip';
    if ([...ts].some((x) => CLASS_TYPES.has(x))) return 'class';
    if ([...ts].some((x) => PROP_TYPES.has(x))) return 'property';
    return 'instance';
  };
  const ensure = (iri, extra = {}) => g.addNode(iri, { label: localName(iri), src, ...extra });

  let restrictions = 0;
  for (const [s] of types) {
    if (isBnode(s)) continue;
    const k = kindOf(s);
    if (k === 'skip') continue;
    ensure(s, { type: k, declared: true });
  }

  for (const t of triples) {
    if (isBnode(t.s)) {
      if (t.p === I('owl', 'onProperty')) restrictions++;
      continue;
    }
    if (kindOf(t.s) === 'skip') continue;
    const P = t.p;
    if (t.lit) {
      if (LABEL_P.has(P)) {
        const n = ensure(t.s);
        const preferred = !t.lang || /^(ko|en)/i.test(t.lang);
        if (n.label === localName(t.s) && preferred) n.label = t.o;
        else if (n.label !== t.o) n.aliases.push(t.o);
      } else if (ALT_P.has(P)) {
        ensure(t.s).aliases.push(t.o);
      } else if (DEF_P.has(P)) {
        const n = ensure(t.s);
        if (!n.definition) n.definition = t.o;
      }
      continue;
    }
    if (isBnode(t.o)) continue;
    if (P === I('rdf', 'type')) {
      if (kindOf(t.s) === 'instance' && !META(t.o)) {
        ensure(t.o);
        g.addEdge(t.s, t.o, 'instanceOf', { src });
      }
      continue;
    }
    if (META(t.o) || t.o === 'http://www.w3.org/2002/07/owl#Thing') continue;
    switch (P) {
      case I('rdfs', 'subClassOf'):
      case I('skos', 'broader'):
      case I('skos', 'broaderTransitive'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'subClassOf', { src });
        break;
      case I('skos', 'narrower'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.o, t.s, 'subClassOf', { src });
        break;
      case I('owl', 'equivalentClass'):
      case I('owl', 'sameAs'):
      case I('skos', 'exactMatch'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'equivalent', { src });
        break;
      case I('owl', 'disjointWith'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'disjoint', { src });
        break;
      case I('rdfs', 'domain'):
      case I('rdfs', 'range'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'related', { src, name: localName(P) });
        break;
      case I('skos', 'related'):
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'related', { src, name: 'related' });
        break;
      default: {
        if (META(P)) break; // owl:imports, rdfs:seeAlso 등 메타 술어
        if (kindOf(t.s) === 'property') break;
        if (!types.has(t.o) || !types.has(t.s)) break; // 양쪽 모두 선언된 개체일 때만 관계로 인정
        ensure(t.s); ensure(t.o);
        g.addEdge(t.s, t.o, 'related', { src, name: localName(P) });
      }
    }
  }
  if (restrictions) g.warn(`${src}: OWL 제약(Restriction) ${restrictions}건은 구조 진단 범위에서 제외했습니다.`);
}

module.exports = { interpretTriples, NS, I };
