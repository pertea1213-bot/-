'use strict';
const { normKey } = require('../util');

/** 표준 계정 ← 회사별 표기. approx=true는 기준 산식과 범위가 다를 수 있는 표기. */
const ACCOUNTS = {
  매출액: { names: ['매출액', '매출', '영업수익', '순매출액'] },
  영업이익: { names: ['영업이익', '영업손익', '영업이익손실'] },
  당기순이익: { names: ['당기순이익', '당기순손익', '당기순이익손실'] },
  이자비용: { names: ['이자비용', '금융비용', '금융원가'] },
  자산총계: { names: ['자산총계', '자산총액', '총자산', '자산계'] },
  유동자산: { names: ['유동자산'] },
  재고자산: { names: ['재고자산'] },
  무형자산: { names: ['무형자산'] },
  매출채권: { names: ['매출채권', '외상매출금'], approx: ['매출채권및기타채권', '매출채권및기타유동채권'] },
  부채총계: { names: ['부채총계', '부채총액', '총부채', '부채계'] },
  유동부채: { names: ['유동부채'] },
  자본총계: { names: ['자본총계', '자본총액', '자기자본', '순자산', '자본계'] },
};
const LOOKUP = new Map();
for (const [std, d] of Object.entries(ACCOUNTS)) {
  d.names.forEach((n) => LOOKUP.set(normKey(n), { std, approx: false }));
  (d.approx || []).forEach((n) => LOOKUP.set(normKey(n), { std, approx: true }));
}

function parseNum(v) {
  let s = String(v ?? '').trim();
  if (!s || /^[-—–]$/.test(s)) return null;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (/^[△▲▽-]/.test(s)) { neg = true; s = s.replace(/^[△▲▽-]\s*/, ''); }
  s = s.replace(/[,\s원]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return neg ? -Number(s) : Number(s);
}

const normLabel = (s) =>
  normKey(String(s).replace(/^\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|\d+(?=[.)]))\s*[.)]?\s*/u, '').replace(/[(（](?:손실|이익|손익)[)）]/g, ''));

const UNIT_RE = /단위\s*[:：]?\s*(백만원|천원|만원|억원|원)/;

/** docs: readCorpus 결과. 표 형식(csv/xlsx)만 재무제표로 읽는다. */
function readStatements(docs) {
  const values = {};
  const unmapped = [], ambiguous = [], warnings = [], approx = [];
  const units = new Set();
  let tables = 0;
  for (const d of docs) {
    for (const t of d.tables) {
      let unit = 'unknown';
      for (const r of t.rows.slice(0, 8)) for (const c of r) { const m = UNIT_RE.exec(String(c)); if (m) unit = m[1]; }
      let ci = -1, pi = -1;
      for (const r of t.rows.slice(0, 6)) {
        r.forEach((c, i) => {
          if (ci < 0 && /(당\s*기|\(\s*당\s*\))/.test(c)) ci = i;
          if (pi < 0 && /(전\s*기|\(\s*전\s*\))/.test(c)) pi = i;
        });
        if (ci >= 0 && pi >= 0) break;
      }
      let used = 0;
      for (const r of t.rows) {
        const li = r.findIndex((c) => String(c).trim() !== '' && parseNum(c) === null);
        if (li < 0) continue;
        const label = String(r[li]).trim();
        let cur, prior;
        if (ci >= 0 && pi >= 0) { cur = parseNum(r[ci]); prior = parseNum(r[pi]); }
        else { const nums = r.slice(li + 1).map(parseNum).filter((x) => x !== null); cur = nums[0] ?? null; prior = nums[1] ?? null; }
        if (cur === null) continue;
        used++;
        const hit = LOOKUP.get(normLabel(label));
        if (!hit) { unmapped.push({ label, cur, sheet: t.sheet }); continue; }
        const rec = { std: hit.std, label, cur, prior, unit, sheet: t.sheet, approx: hit.approx };
        if (hit.approx) approx.push(rec);
        if (values[hit.std]) {
          if (values[hit.std].cur !== cur) ambiguous.push({ std: hit.std, kept: values[hit.std], other: rec });
          continue;
        }
        values[hit.std] = rec;
      }
      if (used) { tables++; units.add(unit); }
    }
  }
  if (!tables) warnings.push('재무제표로 읽을 수 있는 표(csv/xlsx)가 없습니다. PDF는 표 추출 오류 위험이 커서 지원하지 않습니다 — 엑셀로 변환해 입력하세요.');
  return { values, unmapped, ambiguous, approx, units: [...units], warnings };
}

module.exports = { readStatements, parseNum, ACCOUNTS };
