'use strict';
/*
 * 기술가치평가(수익접근·DCF) 계산 골격. 사용자의 교육 자료(기술가치평가 과정)의 논리를 내 말로 옮긴 것이며,
 * 기본값(할인율·TCT·점수·산업기술요소)은 일절 두지 않는다: 모든 입력은 사용자가 근거와 함께 준다.
 * 흐름: 경제적 수명 → 적용기간 → 유효수명 → 현금흐름 추정기간 → 사업가치(기존 pv) → 기술기여도 → 기술가치.
 */
const { pv } = require('./model');

const need = (v, label, errs) => { if (!(typeof v === 'number' && Number.isFinite(v))) { errs.push(`${label}: 숫자가 필요합니다`); return false; } return true; };

/**
 * 기술의 경제적 수명 = 조정 인용특허수명(TCT 중앙값) × (1 + 평점합계/20), 평점합계는 -20~+20 (10개 요인).
 * 적용기간 = 경제적 수명 − 등록 후 경과년수. 유효수명 = min(적용기간, 법적 잔존기간).
 */
function economicLife({ tct, factorScores, yearsSinceRegistration, legalRemainingYears }) {
  const errs = [], warnings = [];
  need(tct, 'TCT(인용특허수명) 중앙값', errs); need(yearsSinceRegistration, '등록 후 경과년수', errs); need(legalRemainingYears, '법적 잔존기간', errs);
  if (!Array.isArray(factorScores) || !factorScores.length) errs.push('기술수명 영향요인 평점이 필요합니다');
  if (errs.length) return { errors: errs };
  const sum = factorScores.reduce((a, b) => a + b, 0);
  const clamped = Math.max(-20, Math.min(20, sum));
  if (clamped !== sum) warnings.push(`평점 합계 ${sum}를 범위(-20~+20)로 잘랐다`);
  if (factorScores.length !== 10) warnings.push(`요인 수가 ${factorScores.length}개다(교재 기준은 10개)`);
  const economic = tct * (1 + clamped / 20);
  const applied = Math.max(0, economic - yearsSinceRegistration);
  const effective = Math.min(applied, Math.max(0, legalRemainingYears));
  return { errors: [], warnings, scoreSum: clamped, economicLife: economic, appliedPeriod: applied, effectiveLife: effective, cappedByLaw: applied > legalRemainingYears };
}

/** 기술기여도 = 산업기술요소 × 개별기술강도. 산업기술요소 = 최대실현 무형자산가치비율 × 평균기술자산비율. */
function techFactor({ industryFactor, intangibleRatio, techAssetRatio, techScore, bizScore, techWeight, bizWeight }) {
  const errs = [], warnings = [];
  let ind = industryFactor;
  if (ind === undefined) {
    if (need(intangibleRatio, '최대실현 무형자산가치비율', errs) & need(techAssetRatio, '평균기술자산비율', errs)) ind = intangibleRatio * techAssetRatio;
  } else need(ind, '산업기술요소', errs);
  need(techScore, '기술성 점수', errs); need(bizScore, '사업성 점수', errs); need(techWeight, '기술성 가중치', errs); need(bizWeight, '사업성 가중치', errs);
  if (errs.length) return { errors: errs };
  const strength = techScore * techWeight + bizScore * bizWeight; // 교재 예: 34×100% + 39×100% = 73%
  if (strength < 0 || strength > 1.0001) warnings.push(`개별기술강도 ${(strength * 100).toFixed(1)}%가 0~100%를 벗어났다: 점수·가중치의 척도를 확인`);
  return { errors: [], warnings, industryFactor: ind, strength, factor: ind * strength };
}

/**
 * 기술가치. 사업가치는 추정 현금흐름(현금흐름 추정기간 = 사업화 투자기간 + 유효수명)의 현재가치.
 * cashflows: 해마다 현금흐름 배열. 유효수명보다 길면 잘라 계산하고, 짧으면 경고한다.
 */
function techValue({ life, factor, cashflows, discountRate, investYears = 0, mid = false }) {
  const errs = [], warnings = [];
  need(discountRate, '할인율', errs);
  if (!Array.isArray(cashflows) || !cashflows.length) errs.push('현금흐름이 필요합니다');
  if (!life || life.errors?.length) errs.push('경제적 수명 계산이 먼저 필요합니다');
  if (!factor || factor.errors?.length) errs.push('기술기여도 계산이 먼저 필요합니다');
  if (errs.length) return { errors: errs };
  const horizon = Math.floor(investYears + life.effectiveLife); // 교재 화면: 적용기간 8.22→8년, 7.45→7년(내림)
  if (cashflows.length < horizon) warnings.push(`현금흐름 ${cashflows.length}년치가 추정기간 ${horizon}년보다 짧다`);
  if (cashflows.length > horizon) warnings.push(`현금흐름 ${cashflows.length}년치 중 ${horizon}년까지만 쓴다(유효수명 초과분 제외)`);
  const used = cashflows.slice(0, horizon);
  const businessValue = pv(used, discountRate, mid);
  const value = businessValue * factor.factor;
  if (factor.factor > 0.5) warnings.push(`기술기여도 ${(factor.factor * 100).toFixed(1)}%: 높다 — 경영·투자요인을 함께 공제했는지 확인`);
  return { errors: [], warnings, horizon, businessValue, techFactor: factor.factor, techValue: value };
}

/** 기술수명 영향요인 10개(교재 화면의 항목명). 0 = 보통, 우위면 가점·열위면 감점. */
const LIFE_FACTORS = {
  기술요인: ['대체기술 출현가능성', '기술적 우월성', '유사·경쟁기술의 존재(수)', '모방 용이성', '권리 범위'],
  시장요인: ['시장 집중도(주도기업 존재)', '시장경쟁의 변화', '시장경쟁성', '예상 시장점유율', '신제품 출현빈도'],
};

/**
 * 로열티공제(면제)법 변형: 기술가치 = Σ 로열티율×매출액/(1+r)^t × 조정계수. DCF와 달리 현금흐름 대신 로열티 절감액을 쓴다.
 * 로열티율은 유사 거래사례·업종 통계에서 사용자가 정해 출처와 함께 넣고, 조정계수는 기술성·시장성·사업성 평점으로 사용자가 정한다.
 */
function royaltyReliefValue({ sales, royaltyRate, discountRate, adjustment, life, mid = false }) {
  const errs = [], warnings = [];
  need(royaltyRate, '로열티율', errs); need(discountRate, '할인율', errs); need(adjustment, '조정계수', errs);
  if (!Array.isArray(sales) || !sales.length) errs.push('매출액이 필요합니다');
  if (!life || life.errors?.length) errs.push('경제적 수명 계산이 먼저 필요합니다');
  if (errs.length) return { errors: errs };
  const horizon = Math.floor(life.effectiveLife); // 교재 화면: 적용기간 8.22년 → 유효수명 8년(내림)
  if (sales.length < horizon) warnings.push(`매출액 ${sales.length}년치가 수명 ${horizon}년보다 짧다`);
  const saved = sales.slice(0, horizon).map((x) => x * royaltyRate);
  const base = pv(saved, discountRate, mid);
  return { errors: [], warnings, horizon, royaltySaved: saved, baseValue: base, adjustment, techValue: base * adjustment };
}

/**
 * 기술 할인율(WACC) = (CAPM+규모프리미엄+기술사업화 위험프리미엄) × 자기자본비율 + 타인자본비용 × 타인자본비율 × (1−법인세율).
 * 비율은 소수. 위험프리미엄은 체크리스트 평점에서 산업별 표로 구하는데 그 표는 자료에 없으므로 값 자체를 사용자가 넣는다.
 */
function techWacc({ capm, riskPremium, equityRatio, debtCost, taxRate }) {
  const errs = [];
  need(capm, 'CAPM(+규모 프리미엄)', errs); need(riskPremium, '기술사업화 위험프리미엄', errs); need(equityRatio, '자기자본비율', errs); need(debtCost, '타인자본비용', errs); need(taxRate, '법인세율', errs);
  if (errs.length) return { errors: errs };
  const ke = capm + riskPremium;
  return { errors: [], costOfEquity: ke, wacc: ke * equityRatio + debtCost * (1 - equityRatio) * (1 - taxRate) };
}

/** 연도별 순현금흐름 = 세후영업이익 + 감가상각비 − 자본적지출 − 운전자본증가 + 투자액 회수. */
function netCashflows(rows) {
  return rows.map((r) => r.noplat + (r.dep || 0) - (r.capex || 0) - (r.nwc || 0) + (r.recovery || 0));
}

module.exports = { economicLife, techFactor, techValue, royaltyReliefValue, techWacc, netCashflows, LIFE_FACTORS };
