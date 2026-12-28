'use strict';
const { XMLParser } = require('fast-xml-parser');
const { interpretTriples, I } = require('./rdf-common');
const { toArr } = require('../util');

function load(g, text, src) {
  const parser = new XMLParser({
    ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text',
    parseTagValue: false, parseAttributeValue: false, trimValues: true,
  });
  const doc = parser.parse(text);
  const rootKey = Object.keys(doc).find((k) => /(^|:)RDF$/.test(k));
  if (!rootKey) throw new Error('RDF/XML: rdf:RDF 루트를 찾지 못했습니다.');
  const root = doc[rootKey];
  const ns = {};
  for (const [k, v] of Object.entries(root)) if (k.startsWith('@_xmlns:')) ns[k.slice(8)] = v;
  const base = root['@_xml:base'] || root['@_xmlns'] || '';
  const expandName = (qn) => {
    const i = qn.indexOf(':');
    if (i < 0) return base + qn;
    const p = qn.slice(0, i);
    return (ns[p] || p + ':') + qn.slice(i + 1);
  };
  const resolve = (v) => (v.startsWith('#') ? base.replace(/#$/, '') + v : v);
  const idOf = (el) => {
    if (el && el['@_rdf:about'] !== undefined) return resolve(el['@_rdf:about']);
    if (el && el['@_rdf:ID'] !== undefined) return base.replace(/#$/, '') + '#' + el['@_rdf:ID'];
    return null;
  };
  const isMeta = (k) => k.startsWith('@_') || k === '#text';

  const triples = [];
  let bn = 0;
  const visit = (typeName, el) => {
    if (typeof el !== 'object' || el === null) return;
    const s = idOf(el) || `_:x${bn++}`;
    if (typeName !== 'rdf:Description') triples.push({ s, p: I('rdf', 'type'), o: expandName(typeName), lit: false });
    for (const [k, raw] of Object.entries(el)) {
      if (isMeta(k)) continue;
      const p = expandName(k);
      for (const v of toArr(raw)) {
        if (typeof v === 'string') triples.push({ s, p, o: v, lit: true });
        else if (v && typeof v === 'object') {
          if (v['@_rdf:resource'] !== undefined) {
            triples.push({ s, p, o: resolve(v['@_rdf:resource']), lit: false });
          } else if (v['#text'] !== undefined && Object.keys(v).every(isMeta)) {
            triples.push({ s, p, o: v['#text'], lit: true, lang: v['@_xml:lang'] });
          } else {
            const id = idOf(v);
            triples.push({ s, p, o: id || `_:x${bn++}`, lit: false });
            for (const [kk, vv] of Object.entries(v)) {
              if (isMeta(kk)) continue;
              toArr(vv).forEach((one) => { if (idOf(one)) visit(kk, one); });
            }
          }
        }
      }
    }
  };
  for (const [k, raw] of Object.entries(root)) {
    if (isMeta(k)) continue;
    for (const el of toArr(raw)) visit(k, el);
  }
  interpretTriples(g, triples, src);
}

module.exports = { load };
