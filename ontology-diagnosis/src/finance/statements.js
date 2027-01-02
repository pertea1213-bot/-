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
  비유동자산: { names: ['비유동자산'] },
  비유동부채: { names: ['비유동부채', '고정부채'] },
  현금및현금성자산: { names: ['현금및현금성자산'] },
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
  normKey(String(s).replace(/^\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[(（]\s*\d+\s*[)）]|\d+(?=[.)]))\s*[.)]?\s*/u, '').replace(/[(（](?:손실|이익|손익)[)）]/g, ''));

const DEBT_RE = /차입금|사채/;
const RELATED_RE = /주임종|주주|임원|종업원|대표이사|특수관계|대주주|관계회사|관계사/;
const UNIT_RE = /단위\s*[:：]?\s*(백만원|천원|만원|억원|원)/;

/** docs: readCorpus 결과. 표 형식(csv/xlsx)만 재무제표로 읽는다. */
function readStatements(docs) {
  const values = {};
  const unmapped = [], ambiguous = [], warnings = [], approx = [];
  const units = new Set();
  const lines = []; // 모든 행(당기·전기 금액이 있는 것) — 증감 분해용
  const debt = []; // 재무상태표의 차입금·사채 행(회사별 계정 이름이 달라 표준 계정으로 묶지 않고 사실 확인용으로만 모은다)
  let tables = 0;
  for (const d of docs) {
    for (const t of d.tables) {
      // 합계잔액시산표는 차변·대변 누계 표라 당기·전기 재무제표가 아니다. 읽으면 누계 금액이 재무 항목으로 섞여 비율이 전부 틀어진다.
      const head = t.rows.slice(0, 8).map((r) => r.join(' ')).join(' ').replace(/\s+/g, '');
      if (/시산표|합계잔액/.test(head) || (/차변/.test(head) && /대변/.test(head))) { warnings.push(`${t.sheet}: 시산표(차변·대변 누계표)는 재무제표가 아니라 제외했습니다. 재무상태표·손익계산서를 입력하세요.`); continue; }
      let unit = 'unknown';
      for (const r of t.rows.slice(0, 8)) for (const c of r) { const m = UNIT_RE.exec(String(c)); if (m) unit = m[1]; }
      // 당기/전기 머리글 열 찾기. "제 2(당)기 2025년 1월 1일부터…" 같은 제목 줄(연·월이 들어 있는 긴 문장)은 머리글이 아니므로 제외한다.
      // 제목 줄을 머리글로 오인하면 당기 자리에 전기 금액이 들어가 결과가 조용히 틀린다(실제 결산서에서 발생).
      const isHead = (c, re) => { const x = String(c); return re.test(x) && !/\d{4}\s*년|\d+\s*월|부터|까지/.test(x) && x.replace(/\s+/g, '').length <= 14; };
      let ci = -1, pi = -1;
      for (const r of t.rows.slice(0, 10)) {
        let c1 = -1, p1 = -1;
        r.forEach((c, i) => {
          if (c1 < 0 && isHead(c, /(당\s*기|\(\s*당\s*\))/)) c1 = i;
          if (p1 < 0 && isHead(c, /(전\s*기|\(\s*전\s*\))/)) p1 = i;
        });
        if (c1 >= 0 && p1 >= 0 && c1 !== p1) { ci = c1; pi = p1; break; }
      }
      let used = 0;
      const tblDebt = [];
      for (const r of t.rows) {
        const li = r.findIndex((c) => String(c).trim() !== '' && parseNum(c) === null);
        if (li < 0) continue;
        const label = String(r[li]).trim();
        let cur, prior;
        if (ci >= 0 && pi >= 0) {
          // 머리글 셀이 병합되어 있으면 실제 금액은 머리글 열의 바로 오른쪽에 있다. 당기 창 = [ci, pi), 전기 창 = [pi, 끝).
          // 한 창에 숫자가 여러 개면(세부 금액 + 합계) 가장 오른쪽 값이 합계 열이다.
          const lastNum = (from, to) => { const xs = r.slice(from, to).map(parseNum).filter((x) => x !== null); return xs.length ? xs[xs.length - 1] : null; };
          if (pi > ci) { cur = lastNum(ci, pi); prior = lastNum(pi, r.length); }
          else { cur = lastNum(ci, r.length); prior = lastNum(pi, ci); } // 전기가 왼쪽인 표
        }
        else { const nums = r.slice(li + 1).map(parseNum).filter((x) => x !== null); cur = nums[0] ?? null; prior = nums[1] ?? null; }
        if (cur === null) continue;
        used++;
        lines.push({ label: label.replace(/(?<=[가-힣])\s+(?=[가-힣])/g, '').replace(/\s+/g, ' ').trim(), key: normLabel(label), roman: /^\s*[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*[.)]/u.test(label), cur, prior, sheet: t.sheet, order: lines.length });
        if (DEBT_RE.test(label.replace(/\s+/g, '')) && !/총계|합계|이자|충당|비용|수익/.test(label.replace(/\s+/g, ''))) tblDebt.push({ label: label.replace(/\s+/g, ' ').trim(), cur, prior, related: RELATED_RE.test(label.replace(/[\s.·,/]+/g, '')) });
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
      if (tblDebt.length && values.자산총계 && values.자산총계.sheet === t.sheet) debt.push(...tblDebt.map((x) => ({ ...x, sheet: t.sheet })));
    }
  }
  if (!tables) warnings.push('재무제표로 읽을 수 있는 표(csv/xlsx)가 없습니다. PDF는 표 추출 오류 위험이 커서 지원하지 않습니다 — 엑셀로 변환해 입력하세요.');
  return { values, unmapped, ambiguous, approx, units: [...units], warnings, debt, lines };
}

module.exports = { readStatements, parseNum, ACCOUNTS, normLabel };
