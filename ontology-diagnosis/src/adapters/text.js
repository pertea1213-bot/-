'use strict';
const { cleanLabel, truncate } = require('../util');

/*
 * 자연어 → 사실 추출기 (규칙 기반, 결정론적).
 * LLM을 쓰지 않으므로 같은 입력은 항상 같은 결과를 낸다. 대신 재현율(recall)은 낮다:
 * 패턴에 맞는 문장만 추출하고, 못 읽은 문장 수는 보고서에 그대로 노출한다.
 * 추출된 모든 사실은 신뢰도(conf)와 원문 증거를 갖고, 진단 결과에서 "NL 추정"으로 구분된다.
 */
const NP = String.raw`([^,，;:()\[\]"“”‘’]{1,40}?)`;
const LIST = String.raw`([^;:()"“”]{1,80}?)`;
const SUBJ = String.raw`(?:은|는|이|가)(?=\s)`;
const END = String.raw`(?:(?:이다|입니다|임|이며|이고|이라)(?![가-힣])|\s*$)`;
const P = (src, flags = 'u') =>
  new RegExp(src.replace(/NP/g, NP).replace(/LIST/g, LIST).replace(/SUBJ/g, SUBJ).replace(/END/g, END), flags);

const splitKo = (s) =>
  s.split(/\s*(?:,|，|、|·)\s*|\s+(?:및|그리고)\s+|(?<=[가-힣a-zA-Z0-9])(?:와|과)\s+/u).map(cleanLabel).filter(Boolean);
const splitEn = (s) => s.split(/\s*(?:,|;|&|\band\b|\bor\b)\s*/i).map(cleanLabel).filter(Boolean);

/** [정규식, 변환(m) → [{type, ...}], 신뢰도, 패턴명] */
const KO = [
  [P(String.raw`^NPSUBJ\s*NP\s*의\s*(?:일종|한\s*종류|종류|하위\s*(?:개념|유형|분류|범주|어)|세부\s*(?:유형|개념|분류)|한\s*(?:유형|형태))\s*END`),
    (m) => [{ t: 'subClassOf', a: m[1], b: m[2] }], 0.9, 'KO 일종/하위개념'],
  [P(String.raw`^NPSUBJ\s*NP\s*에\s*속(?:한다|함|하는|합니다)`),
    (m) => [{ t: 'subClassOf', a: m[1], b: m[2] }], 0.8, 'KO ~에 속한다'],
  [P(String.raw`^NPSUBJ\s*LIST(?:으로|로)\s*(?:나뉜다|나뉘며|분류된다|분류되며|구분된다|구분되며|세분된다|나누어진다)`),
    (m) => splitKo(m[2]).map((c) => ({ t: 'subClassOf', a: c, b: m[1] })), 0.8, 'KO ~로 분류된다'],
  [P(String.raw`^NPSUBJ\s*NP(?:을|를)?\s*하위\s*(?:개념|유형|분류)로\s*(?:가진다|포함한다|둔다|가지며|갖는다)`),
    (m) => [{ t: 'subClassOf', a: m[2], b: m[1] }], 0.85, 'KO 하위개념으로 가진다'],
  [P(String.raw`^NPSUBJ\s*NP\s*의\s*(?:일부분|일부|부분|구성\s*요소|구성요소|하위\s*요소|세부\s*요소)\s*END`),
    (m) => [{ t: 'partOf', a: m[1], b: m[2] }], 0.85, 'KO 일부/구성요소'],
  [P(String.raw`^NPSUBJ\s*LIST(?:으로|로)\s*(?:구성(?:된다|되며|되어\s*있다|됨|되고)|이루어(?:진다|지며)|이뤄(?:진다|지며))`),
    (m) => splitKo(m[2]).map((c) => ({ t: 'partOf', a: c, b: m[1] })), 0.75, 'KO ~로 구성된다'],
  [P(String.raw`^NPSUBJ\s*LIST(?:을|를)\s*(?:포함(?:한다|하며|함|하고)|구성\s*요소로\s*(?:가진다|한다|갖는다))`),
    (m) => splitKo(m[2]).map((c) => ({ t: 'partOf', a: c, b: m[1] })), 0.65, 'KO ~를 포함한다'],
  [P(String.raw`^NP(?:와|과)\s+NP(?:은|는)\s+(?:서로\s*)?(?:동의어|유의어|같은\s*(?:말|의미|뜻|개념)|동일(?:한\s*(?:개념|의미|용어))?)`),
    (m) => [{ t: 'equivalent', a: m[1], b: m[2] }], 0.8, 'KO 동의어(대칭)'],
  [P(String.raw`^NP(?:은|는)\s+NP(?:의\s*)?(?:동의어|유의어|다른\s*이름|별칭)`),
    (m) => [{ t: 'equivalent', a: m[1], b: m[2] }], 0.8, 'KO 동의어(X는 Y의)'],
  [P(String.raw`^NP(?:와|과)\s+NP(?:은|는)\s+(?:서로\s*)?(?:상호\s*배타|배타적|양립\s*불가|겹치지\s*않)`),
    (m) => [{ t: 'disjoint', a: m[1], b: m[2] }], 0.8, 'KO 상호배타'],
  [P(String.raw`^NPSUBJ\s*NP(?:와|과)\s*(?:관련(?:이\s*있다|된다|되어\s*있다|있다|성이\s*있다)|연관(?:된다|되어\s*있다|이\s*있다))`),
    (m) => [{ t: 'related', a: m[1], b: m[2] }], 0.5, 'KO 관련된다'],
  [P(String.raw`^NP\s*(?:이란|란)\s+(.{6,}?)\s*(?:을|를)?\s*(?:말한다|뜻한다|의미한다|가리킨다|일컫는다|이다|입니다)\s*$`),
    (m) => [{ t: 'definition', a: m[1], text: m[2] }], 0.8, 'KO ~란 …이다(정의)'],
  [P(String.raw`^NP(?:은|는)\s+(.{8,}?)(?:을|를)\s*(?:말한다|뜻한다|의미한다)\s*$`),
    (m) => [{ t: 'definition', a: m[1], text: m[2] }], 0.7, 'KO ~는 …를 말한다(정의)'],
];

const EN_NP = String.raw`((?:the\s+|an?\s+)?[\p{L}\p{N}][\p{L}\p{N}\- ]{0,38}?)`;
const E = (s) => new RegExp(s.replace(/NP/g, EN_NP), 'iu');
const EN = [
  [E(String.raw`^NP\s+(?:is|are)\s+(?:an?\s+|the\s+)?(?:kind|type|sort|form|subtype|subclass|category)\s+of\s+NP\s*$`),
    (m) => [{ t: 'subClassOf', a: m[1], b: m[2] }], 0.9, 'EN kind of'],
  [E(String.raw`^NP\s+(?:is|are)\s+(?:a\s+)?(?:part|component|member|element)\s+of\s+NP\s*$`),
    (m) => [{ t: 'partOf', a: m[1], b: m[2] }], 0.85, 'EN part of'],
  [/^(.{1,40}?)\s+(?:consists\s+of|is\s+composed\s+of|is\s+made\s+up\s+of|comprises|contains|includes)\s+(.{1,100})$/iu,
    (m) => splitEn(m[2]).map((c) => ({ t: 'partOf', a: c, b: m[1] })), 0.7, 'EN consists of'],
  [/^(.{1,40}?)\s+(?:is|are)\s+divided\s+into\s+(.{1,100})$/iu,
    (m) => splitEn(m[2]).map((c) => ({ t: 'subClassOf', a: c, b: m[1] })), 0.75, 'EN divided into'],
  [E(String.raw`^NP\s+(?:is|are)\s+(?:a\s+)?(?:synonym|alias|alternative\s+name)s?\s+(?:of|for)\s+NP\s*$`),
    (m) => [{ t: 'equivalent', a: m[1], b: m[2] }], 0.8, 'EN synonym of'],
  [E(String.raw`^NP\s+and\s+NP\s+are\s+(?:synonyms|the\s+same(?:\s+thing)?)\s*$`),
    (m) => [{ t: 'equivalent', a: m[1], b: m[2] }], 0.8, 'EN synonyms'],
  [E(String.raw`^NP\s+and\s+NP\s+are\s+(?:mutually\s+exclusive|disjoint)\s*$`),
    (m) => [{ t: 'disjoint', a: m[1], b: m[2] }], 0.8, 'EN disjoint'],
  [E(String.raw`^NP\s+(?:is|are)\s+(?:closely\s+)?(?:related|linked)\s+to\s+NP\s*$`),
    (m) => [{ t: 'related', a: m[1], b: m[2] }], 0.5, 'EN related to'],
  [E(String.raw`^NP\s+(?:is\s+defined\s+as|means|refers\s+to)\s+(.{6,})$`),
    (m) => [{ t: 'definition', a: m[1], text: m[2] }], 0.75, 'EN defined as'],
  [E(String.raw`^NP\s+(?:is|are)\s+an?\s+NP\s*$`),
    (m) => [{ t: 'subClassOf', a: m[1], b: m[2] }], 0.6, 'EN is a'],
];

const OUTLINE_RE = /^(\s*)(?:(#{1,6})\s+|([-*+•·▪●○■□▶▷◆◇]|\d+(?:\.\d+)*[.)]?|[가-힣][.)]|[ⅰ-ⅹⅠ-Ⅹ]+[.)])\s+)(.+)$/u;
const PATH_RE = /^[^>›》]{1,40}(?:\s*[>›》]\s*[^>›》]{1,40}){1,8}$/u;

function sentencesOf(line) {
  return line.split(/(?<=[.!?。])\s+|(?<=다)\.\s*/u).map((s) => s.trim().replace(/[.。]+$/u, '')).filter(Boolean);
}

function matchSentence(sentence) {
  const s = sentence.replace(/\*\*|__/g, '').trim();
  const rules = /[가-힣]/.test(s) ? KO : EN;
  for (const [re, build, conf, name] of rules) {
    const m = re.exec(s);
    if (m) return { facts: build(m).filter((f) => f.a && (f.b || f.text)), conf, name };
  }
  return null;
}

function isLabelLike(s) {
  return s.length <= 40 && !/[.!?。]$/.test(s) && !/(다|요|음|함)$/.test(s) && !/\s(is|are|was|were|has|have)\s/i.test(s);
}

function load(g, text, src) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const stack = []; // [{depth,id}]
  let headingDepth = 0;
  let inFence = false;
  // H1이 문서에 딱 하나이고 첫 줄이면 개념이 아니라 문서 제목으로 본다
  const h1Count = lines.filter((l) => /^#\s+\S/.test(l)).length;
  const firstIdx = lines.findIndex((l) => l.trim());
  const titleIdx = h1Count === 1 && firstIdx >= 0 && /^#\s+\S/.test(lines[firstIdx]) ? firstIdx : -1;
  const record = (f, conf, name, evidence) => {
    const a = cleanLabel(f.a);
    const ev = `${src}: "${truncate(evidence, 120)}"`;
    if (!a) return;
    if (f.t === 'definition') {
      g.addNode(a, { label: a, src, origin: 'nl', definition: cleanLabel(f.text) });
      g.facts.push({ type: 'definition', a, text: truncate(f.text, 80), conf, pattern: name, evidence: ev });
      return;
    }
    const b = cleanLabel(f.b);
    if (!b || a === b) return;
    g.addNode(a, { label: a, src, origin: 'nl', declared: true });
    g.addNode(b, { label: b, src, origin: 'nl', declared: true });
    g.addEdge(a, b, f.t, { src, origin: 'nl', conf, evidence: ev, name: f.t === 'related' ? 'related' : undefined });
    g.facts.push({ type: f.t, a, b, conf, pattern: name, evidence: ev });
  };

  for (const [li, raw] of lines.entries()) {
    if (li === titleIdx) { headingDepth = 0; continue; }
    if (/^\s*```/.test(raw)) { inFence = !inFence; continue; }
    if (inFence || !raw.trim()) continue;

    const o = OUTLINE_RE.exec(raw);
    let content = raw.trim();
    let depth = null;
    if (o) {
      content = o[4].trim();
      if (o[2]) { headingDepth = o[2].length; depth = headingDepth; stack.length = 0; }
      else {
        const num = /^(\d+(?:\.\d+)+)/.exec(o[3]);
        const indent = o[1].replace(/\t/g, '    ').length;
        depth = num ? num[1].split('.').length : headingDepth + 1 + Math.floor(indent / 2);
      }
    }

    // 경로 표기 "A > B > C"
    if (PATH_RE.test(content) && !/[.다]$/.test(content)) {
      const parts = content.split(/\s*[>›》]\s*/u).map(cleanLabel);
      for (let i = 0; i < parts.length; i++) {
        g.addNode(parts[i], { label: parts[i], src, origin: 'nl', declared: true });
        if (i) record({ t: 'subClassOf', a: parts[i], b: parts[i - 1] }, 0.75, '경로 표기(A > B)', content);
      }
      continue;
    }

    // 문장 패턴
    let matched = false;
    for (const sent of sentencesOf(content)) {
      const r = matchSentence(sent);
      if (r) { matched = true; for (const f of r.facts) record(f, r.conf, r.name, sent); }
    }
    if (matched) continue;

    // 개요(outline)형 항목: "용어: 정의"
    if (o) {
      const kv = /^([^:：]{1,30})[:：]\s*(.{6,})$/u.exec(content);
      const label = cleanLabel(kv ? kv[1] : content);
      if (kv || isLabelLike(label)) {
        g.addNode(label, { label, src, origin: 'nl', declared: true, definition: kv ? cleanLabel(kv[2]) : '' });
        if (kv) g.facts.push({ type: 'definition', a: label, text: truncate(kv[2], 80), conf: 0.5, pattern: '개요 "용어: 정의"', evidence: `${src}: "${truncate(content, 120)}"` });
        while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
        if (stack.length) {
          const parent = stack[stack.length - 1].id;
          g.addEdge(label, parent, 'subClassOf', { src, origin: 'nl', conf: 0.6, evidence: `${src}: 개요 들여쓰기 "${truncate(content, 80)}"` });
          g.facts.push({ type: 'subClassOf', a: label, b: parent, conf: 0.6, pattern: '개요 들여쓰기/제목 계층', evidence: `${src}: "${truncate(content, 120)}"` });
        }
        stack.push({ depth, id: label });
        continue;
      }
    }
    if (content.length > 12) g.stats.unmatchedSentences++;
  }
}

module.exports = { load, matchSentence, sentencesOf };
