'use strict';

/**
 * 내부 그래프 모델. 모든 입력 어댑터는 이 구조로 정규화한다.
 *  node: { id, label, type: class|instance|property, definition, srcs:Set, origins:Set, declared }
 *  edge: { from, to, rel, name?, conf, origin: structured|nl, srcs:Set, evidence? }
 *  rel : subClassOf(자식→부모) | partOf(부분→전체) | instanceOf(개체→클래스)
 *        | equivalent | disjoint | related(name에 원래 관계명)
 */
const HIER_RELS = new Set(['subClassOf', 'partOf', 'instanceOf']);
const SYMMETRIC = new Set(['equivalent', 'disjoint', 'related']);

class Graph {
  constructor() {
    this.nodes = new Map();
    this.edges = [];
    this._edgeIdx = new Map();
    this.warnings = [];
    this.facts = []; // 자연어에서 추출한 사실(검증용 증거 포함)
    this.dupIds = []; // {id, src}
    this.sources = [];
    this.stats = { unmatchedSentences: 0 };
  }

  warn(msg) {
    this.warnings.push(msg);
  }

  addNode(id, props = {}) {
    id = String(id);
    let n = this.nodes.get(id);
    if (!n) {
      n = {
        id,
        label: props.label || id,
        type: props.type || 'class',
        definition: '',
        aliases: [],
        srcs: new Set(),
        origins: new Set(),
        declared: false,
        declaredIn: new Set(),
      };
      this.nodes.set(id, n);
    }
    if (props.label && (n.label === n.id || !n.declared)) n.label = props.label;
    if (props.type && (props.type !== 'class' || !n.declared)) n.type = props.type;
    if (props.definition && !n.definition) n.definition = props.definition;
    if (props.alias && !n.aliases.includes(props.alias)) n.aliases.push(props.alias);
    if (props.src) n.srcs.add(props.src);
    n.origins.add(props.origin || 'structured');
    if (props.declared) {
      if (props.unique && props.src && n.declaredIn.has(props.src)) this.dupIds.push({ id, src: props.src });
      if (props.src) n.declaredIn.add(props.src);
      n.declared = true;
    }
    return n;
  }

  addEdge(from, to, rel, opts = {}) {
    from = String(from);
    to = String(to);
    const origin = opts.origin || 'structured';
    for (const id of [from, to]) {
      if (!this.nodes.has(id)) this.addNode(id, { src: opts.src, origin, declared: false });
    }
    const name = rel === 'related' ? opts.name || 'related' : undefined;
    let a = from, b = to;
    if (SYMMETRIC.has(rel) && a > b) [a, b] = [b, a];
    const key = `${a}\u0000${b}\u0000${rel}\u0000${name || ''}`;
    let e = this._edgeIdx.get(key);
    if (!e) {
      e = { from: a, to: b, rel, name, conf: opts.conf ?? 1, origins: new Set(), srcs: new Set(), evidence: [] };
      this._edgeIdx.set(key, e);
      this.edges.push(e);
    }
    e.conf = Math.max(e.conf, opts.conf ?? 1);
    e.origins.add(origin);
    e.origin = e.origins.has('structured') ? 'structured' : 'nl';
    if (opts.src) e.srcs.add(opts.src);
    if (opts.evidence) e.evidence.push(opts.evidence);
    return e;
  }

  relKey(e) {
    return e.rel === 'related' ? `related:${e.name}` : e.rel;
  }
}

module.exports = { Graph, HIER_RELS, SYMMETRIC };
