'use strict';
/* 실제 엑셀 추출 파일 대응: 제목 행 뒤의 머리글 탐지, 합계 행 제거 */
const { normKey } = require('./util');

const SUMMARY = new Set(['합계', '총계', '소계', '총합', '총합계', '계', '전체', 'total', 'subtotal', 'sum', 'grandtotal', '평균', 'average', 'avg'].map(normKey));

// "생산수량(EA)", "불량 수량", "호기(설비)"처럼 단위·부연 괄호가 붙은 머리글도 인식: 괄호 제거본과 원본 둘 다 비교
const keys = (h) => [normKey(h), normKey(String(h ?? '').replace(/[(\[（【][^)\]）】]*[)\]）】]/g, ''))];
const findCol = (head, aliases) => { const al = new Set(aliases.map(normKey)); return head.findIndex((h) => keys(h).some((k) => k && al.has(k))); };

/**
 * 상위 maxScan행 안에서 머리글 행을 찾는다. required의 모든 열 그룹을 찾을 수 있는 첫 행을 고른다.
 * 반환: { headIdx, head, body } 또는 null
 */
function findHeader(rows, required, maxScan = 25) {
  for (let i = 0; i < Math.min(rows.length, maxScan); i++) {
    const head = rows[i];
    if (!head || head.filter((c) => String(c ?? '').trim()).length < 2) continue;
    if (required.every((al) => findCol(head, al) >= 0)) return { headIdx: i, head, body: rows.slice(i + 1) };
  }
  return null;
}

/** 합계·소계 행인지: 앞쪽 3개 셀 중 하나가 합계 표기 */
function isSummaryRow(r) {
  // 정확히 합계 표기일 때만: '합계산업' 같은 이름은 합계 행이 아니다
  return r.slice(0, 3).some((c) => { const k = normKey(String(c ?? '')); return k && (SUMMARY.has(k) || /^(합계|소계|총계|total|subtotal)\d*$/.test(k)); });
}

/** 설명·메모용 시트(작성법, 사용법, 안내, 설명, README, 메모)는 데이터가 아니다 */
const GUIDE_SHEET = /(작성법|사용법|안내|설명|읽어|guide|readme|instruction|메모|note)/i;
// 엑셀 시트 이름(파일명#시트명)에만 적용한다. CSV 파일명에 'notes'가 들어 있다고 데이터를 버리면 안 된다.
const isGuideSheet = (name) => String(name || '').includes('#') && GUIDE_SHEET.test(String(name).split('#').pop());

module.exports = { findCol, findHeader, isSummaryRow, isGuideSheet };
