'use strict';
/*
 * 재무제표 위험 계정(Risk Factor) 선별 — 교육 자료 17번 재무제표분석 단계의 논리를 내 말로 옮긴 것.
 * 기준: ①전기 대비 변동비율 ±20% ②총자산 대비 구성비 15% 이상 ③금액이 중요성 금액 이상.
 * 대부분의 계정은 "①또는 ②를 충족하면서 ③을 충족"할 때 선정하고, 대여금·유가증권처럼 금액이 있으면 바로 선정하는 계정,
 * 지분법 투자주식·자본금처럼 존재·변동만으로 선정하는 계정이 따로 있다.
 * 중요성 금액의 기준(교재 표기: "매출액-자산총계의 1%")은 읽기 모호해 계산하지 않고 호출하는 쪽이 금액으로 넘긴다.
 */
const CHANGE_PCT = 20, SHARE_PCT = 15;

const RULES = {
  '현금 및 현금성자산': 'threshold', '유가증권/장기투자증권': 'exists', '매출채권': 'threshold', '대여금': 'exists', '재고자산': 'threshold',
  '미수금/선급금': 'threshold', '유형자산': 'threshold', '개발비': 'threshold', '무형자산': 'threshold', '지분법적용투자주식': 'exists',
  '장기미수금': 'threshold', '장기선급금': 'threshold', '매입채무': 'threshold', '차입금': 'threshold', '사채': 'threshold', '선수금': 'threshold',
  '퇴직급여충당부채': 'retirement', '자본금': 'changed',
};

/**
 * accounts: { 계정명: { cur, prev } } (교재의 18개 계정명 사용), totalAssets: 당기 자산총계, materiality: 중요성 금액(같은 단위),
 * retirementBase: 손익계산서 급여(선택, 퇴직급여충당부채 판정에 필요)
 * → { flagged:[{name, reasons[]}], skipped:[{name, why}], errors[] }
 */
function riskAccounts({ accounts, totalAssets, materiality, retirementBase } = {}) {
  const errors = [], flagged = [], skipped = [];
  if (!(totalAssets > 0)) errors.push('자산총계가 필요합니다');
  if (!Number.isFinite(materiality) || materiality < 0) errors.push('중요성 금액이 필요합니다(기준은 사용자가 정해 넘김)');
  if (errors.length) return { flagged, skipped, errors };
  for (const [name, kind] of Object.entries(RULES)) {
    const a = accounts && accounts[name];
    if (!a || !Number.isFinite(a.cur)) { skipped.push({ name, why: '당기 금액 없음' }); continue; }
    const reasons = [];
    const prev = a.prev, change = Number.isFinite(prev) && prev !== 0 ? ((a.cur - prev) / Math.abs(prev)) * 100 : null;
    const share = (a.cur / totalAssets) * 100;
    if (kind === 'exists') { if (a.cur !== 0) reasons.push('금액이 있음'); }
    else if (kind === 'changed') { if (Number.isFinite(prev) && a.cur !== prev) reasons.push('전기 대비 변동 있음'); else if (!Number.isFinite(prev)) skipped.push({ name, why: '전기 금액 없음' }); }
    else if (kind === 'retirement') {
      if (!(retirementBase > 0)) { skipped.push({ name, why: '급여(손익계산서) 금액이 없어 판정 불가' }); continue; }
      if (a.cur < retirementBase * 0.1) reasons.push(`충당부채가 급여의 10% 미만(${((a.cur / retirementBase) * 100).toFixed(1)}%)`);
    } else {
      const c1 = change !== null && Math.abs(change) >= CHANGE_PCT, c2 = Math.abs(share) >= SHARE_PCT, c3 = Math.abs(a.cur) >= materiality;
      if ((c1 || c2) && c3) {
        if (c1) reasons.push(`전기 대비 ${change.toFixed(1)}% 변동`);
        if (c2) reasons.push(`총자산의 ${share.toFixed(1)}%`);
        reasons.push('중요성 금액 이상');
      }
      if (change === null && !c2) skipped.push({ name, why: '전기 금액 없음 — 변동 기준 미적용' });
    }
    if (reasons.length) flagged.push({ name, reasons });
  }
  return { flagged, skipped, errors };
}

module.exports = { CHANGE_PCT, SHARE_PCT, RULES, riskAccounts };
