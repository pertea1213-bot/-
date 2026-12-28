'use strict';
const { NS, I, interpretTriples } = require('./rdf-common');

function tokenize(text) {
  const toks = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '#') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '<') {
      const j = text.indexOf('>', i);
      if (j < 0) throw new Error('Turtle: 닫히지 않은 IRI');
      toks.push({ t: 'iri', v: text.slice(i + 1, j) });
      i = j + 1; continue;
    }
    if (c === '"' || c === "'") {
      const triple = text.startsWith(c.repeat(3), i);
      const q = triple ? c.repeat(3) : c;
      let j = i + q.length, buf = '';
      for (;;) {
        if (j >= n) throw new Error('Turtle: 닫히지 않은 문자열');
        if (text[j] === '\\') { const e = text[j + 1]; buf += e === 'n' ? '\n' : e === 't' ? '\t' : e; j += 2; continue; }
        if (text.startsWith(q, j)) break;
        buf += text[j++];
      }
      j += q.length;
      let lang;
      if (text[j] === '@') {
        const m = /^@([A-Za-z]+(?:-[A-Za-z0-9]+)*)/.exec(text.slice(j));
        if (m) { lang = m[1]; j += m[0].length; }
      } else if (text.startsWith('^^', j)) {
        j += 2;
        if (text[j] === '<') j = text.indexOf('>', j) + 1;
        else while (j < n && !/[\s;,\]\)]/.test(text[j])) j++;
      }
      toks.push({ t: 'lit', v: buf, lang });
      i = j; continue;
    }
    if ('[]()'.includes(c)) { toks.push({ t: c, v: c }); i++; continue; }
    if (c === ';' || c === ',' || c === '.') { toks.push({ t: 'p', v: c }); i++; continue; }
    let j = i;
    while (j < n && !/[\s;,\[\]()<>"']/.test(text[j])) j++;
    let w = text.slice(i, j);
    let trailingDot = false;
    if (w.length > 1 && w.endsWith('.')) { w = w.slice(0, -1); trailingDot = true; }
    toks.push({ t: 'w', v: w });
    if (trailingDot) toks.push({ t: 'p', v: '.' });
    i = j;
  }
  return toks;
}

function parseTurtle(text) {
  const toks = tokenize(text);
  const prefixes = { rdf: NS.rdf, rdfs: NS.rdfs, owl: NS.owl, skos: NS.skos };
  let base = '';
  let pos = 0, bn = 0;
  const triples = [];
  const peek = () => toks[pos];
  const next = () => toks[pos++];
  const isP = (t, v) => t && t.t === 'p' && t.v === v;

  const expand = (tok) => {
    if (tok.t === 'iri') return /^[a-z][a-z0-9+.-]*:/i.test(tok.v) ? tok.v : base + tok.v;
    if (tok.t === 'w') {
      if (tok.v === 'a') return I('rdf', 'type');
      if (tok.v.startsWith('_:')) return tok.v;
      const k = tok.v.indexOf(':');
      if (k >= 0) {
        const p = tok.v.slice(0, k);
        if (!(p in prefixes)) throw new Error(`Turtle: 선언되지 않은 접두사 "${p}:"`);
        return prefixes[p] + tok.v.slice(k + 1);
      }
    }
    return null; // true/false/숫자
  };

  const object = (s, p) => {
    const t = next();
    if (!t) throw new Error('Turtle: 예기치 않은 끝');
    if (t.t === 'lit') { triples.push({ s, p, o: t.v, lit: true, lang: t.lang }); return; }
    if (t.t === '[') { const b = `_:b${bn++}`; triples.push({ s, p, o: b, lit: false }); predList(b, ']'); return; }
    if (t.t === '(') {
      let d = 1;
      while (d && pos < toks.length) { const x = next(); if (x.t === '(') d++; else if (x.t === ')') d--; }
      triples.push({ s, p, o: `_:b${bn++}`, lit: false });
      return;
    }
    const iri = expand(t);
    if (iri === null) triples.push({ s, p, o: t.v, lit: true });
    else triples.push({ s, p, o: iri, lit: false });
  };

  const predList = (s, end) => {
    for (;;) {
      const t = peek();
      if (!t) throw new Error('Turtle: 예기치 않은 끝');
      if (end === ']' && t.t === ']') { next(); return; }
      if (end === '.' && isP(t, '.')) { next(); return; }
      if (isP(t, ';')) { next(); continue; }
      const p = expand(next());
      if (!p) throw new Error('Turtle: 술어 해석 실패');
      for (;;) {
        object(s, p);
        if (isP(peek(), ',')) { next(); continue; }
        break;
      }
    }
  };

  while (pos < toks.length) {
    const t = next();
    if (t.t === 'w' && /^@?prefix$/i.test(t.v)) {
      const name = next().v; const iri = next();
      prefixes[name.replace(/:$/, '')] = iri.v;
      if (isP(peek(), '.')) next();
      continue;
    }
    if (t.t === 'w' && /^@?base$/i.test(t.v)) {
      base = next().v;
      if (isP(peek(), '.')) next();
      continue;
    }
    let s;
    if (t.t === '[') {
      s = `_:b${bn++}`;
      predList(s, ']');
      if (isP(peek(), '.')) { next(); continue; }
    } else s = expand(t);
    if (!s) throw new Error(`Turtle: 주어 해석 실패 (${t.v})`);
    predList(s, '.');
  }
  return triples;
}

function load(g, text, src) {
  interpretTriples(g, parseTurtle(text), src);
}

module.exports = { load, parseTurtle };
