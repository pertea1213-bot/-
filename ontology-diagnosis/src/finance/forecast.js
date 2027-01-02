'use strict';
/*
 * 미래 재무제표(손익·EBITDA·잉여현금흐름) 추정 — 교육 자료 17번 24~41쪽의 논리를 내 말로 옮긴 것.
 * 모든 비율은 호출하는 쪽이 넣는다(업종 통계·경제성장률 등은 이 코드에 내장하지 않음).
 * 교재의 화면 예시 2020·2029년 열을 테스트에서 재현한다(자료 안의 값, 검증용).
 */
const num = (x) => Number.isFinite(x);

/** 성장률(%) = 업종 매출증가율 + 조정들의 합(유형자산/인건비 조정, 경제성장률 조정, 진단자 조정 등) */
function growthRate({ industry, adjustments = [] }) {
  if (!num(industry)) return null;
  return industry + adjustments.filter(num).reduce((a, b) => a + b, 0);
}

/** 판관비율(%) = 100 − 매출원가율 − 영업이익률 (비제조업은 원가를 0으로 두고 영업이익률만 쓴다) */
function sgaRatio(cogsRatio, opMarginRatio) {
  if (!num(cogsRatio) || !num(opMarginRatio)) return null;
  return 100 - cogsRatio - opMarginRatio;
}

/** 한 해 손익: sales=직전 매출×(1+성장률) 은 호출부에서, 여기서는 매출과 비율로 영업이익·세전이익을 만든다. */
function incomeYear({ sales, cogsRatio, sgaRatio: sga, nonOpIncomeRatio = 0, nonOpCostRatio = 0, taxRatio = 0 }) {
  if (!num(sales) || !num(cogsRatio) || !num(sga)) throw new Error('매출·원가율·판관비율이 필요합니다');
  const cogs = sales * cogsRatio / 100, gross = sales - cogs, sgaAmt = sales * sga / 100, op = gross - sgaAmt;
  const nonInc = sales * nonOpIncomeRatio / 100, nonCost = sales * nonOpCostRatio / 100, pretax = op + nonInc - nonCost;
  const tax = pretax > 0 ? sales * taxRatio / 100 : 0;          // 세전 손실이면 법인세 부담 없음(교재 가정)
  return { sales, cogs, gross, sga: sgaAmt, op, nonInc, nonCost, pretax, tax, net: pretax - tax };
}

/** EBIT = 세전이익 + 이자비용, EBITDA = EBIT + 감가상각비(무형상각 포함은 호출부가 합산) */
function ebitda({ pretax, interest = 0, depreciation = 0 }) {
  const ebit = pretax + interest;
  return { ebit, ebitda: ebit + depreciation };
}

/**
 * 잉여현금흐름 = NOPLAT + 감가상각 − 순운전자본 증가 − 설비투자. 교재는 감가상각=설비투자로 가정(상쇄).
 * NOPLAT은 교재 화면에서 EBIT − 표시된 법인세로 계산됨(본문 식 EBIT×(1−실효세율)과 다름 — 주의).
 * 순운전자본 증가 = 당기순이익 × (업종 순운전자본/총자본 비율).
 */
function freeCashFlow({ ebit, tax, net, nwcRatio, depreciation = 0, capex = depreciation }) {
  const noplat = ebit - tax, dNwc = net * nwcRatio / 100;
  return { noplat, dNwc, fcf: noplat + depreciation - dNwc - capex };
}

module.exports = { growthRate, sgaRatio, incomeYear, ebitda, freeCashFlow };
