'use strict';

const toArr = (v) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : [v]);

/** 비교용 정규화 키: NFKC, 소문자, 글자/숫자 외 제거 */
function normKey(s) {
  return String(s).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

function bigrams(s) {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const g = s.slice(i, i + 2);
    out.set(g, (out.get(g) || 0) + 1);
  }
  return out;
}

/** Sørensen–Dice 유사도 (bigram) */
function dice(a, b) {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a), B = bigrams(b);
  let inter = 0;
  for (const [g, c] of A) if (B.has(g)) inter += Math.min(c, B.get(g));
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

function localName(iri) {
  const m = String(iri).match(/[^#/:]+(?=[#/:]*$)/);
  return m ? decodeURIComponent(m[0]) : String(iri);
}

/** 자연어/셀에서 뽑은 라벨의 장식 제거 */
function cleanLabel(s) {
  return String(s)
    .replace(/\*\*|__|`/g, '')
    .replace(/^[\s"'“”‘’「」『』<>\[\]]+|[\s"'“”‘’「」『』<>\[\]]+$/g, '')
    .replace(/^(?:the|a|an)\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncate(s, n) {
  s = String(s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

module.exports = { toArr, normKey, dice, localName, cleanLabel, truncate };
