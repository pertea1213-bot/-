'use strict';
/*
 * 기업 경쟁력 점수화(교육 자료 17번 기본분석의 논리를 내 말로 옮김).
 * 지표별로 같은 업종 분포에서 기업이 차지하는 백분위를 1~100점으로 보고, 30점 이하는 위험요인(Risk Factor)으로 표시한다.
 * 4개 범주(성장성·안정성·활동성·가치) 점수의 평균이 총평균 점수다. 분포 자료(업종 내 기업별 값)는 사용자가 출처와 함께 준다:
 * 한국은행 통계편은 평균·중앙값만 있어 이 점수를 만들 수 없다.
 */
const RISK_CUTOFF = 30;

/** 낮을수록 좋은 지표(부채비율 등)는 lowerBetter로 뒤집는다. 점수 = 기업보다 나쁜 값의 비율 × 100, 1~100으로 자른다. */
function percentileScore(value, distribution, { lowerBetter = false } = {}) {
  if (!Number.isFinite(value)) return { error: '기업 값이 숫자가 아닙니다' };
  const d = (distribution || []).filter(Number.isFinite);
  if (d.length < 5) return { error: `업종 분포 값이 ${d.length}개뿐이다(5개 이상 필요)` };
  const worse = d.filter((x) => (lowerBetter ? x > value : x < value)).length;
  const score = Math.max(1, Math.min(100, Math.round((worse / d.length) * 100)));
  return { score, risk: score <= RISK_CUTOFF, n: d.length };
}

/** items: [{name, category, value, distribution, lowerBetter}] → 지표별 점수, 범주 평균, 총평균, 위험요인 목록. */
function competitiveness(items) {
  const rows = [], errors = [];
  for (const it of items) {
    const r = percentileScore(it.value, it.distribution, { lowerBetter: it.lowerBetter });
    if (r.error) { errors.push(`${it.name}: ${r.error}`); continue; }
    rows.push({ name: it.name, category: it.category, value: it.value, score: r.score, risk: r.risk });
  }
  const cats = {};
  for (const r of rows) (cats[r.category] ||= []).push(r.score);
  const byCategory = Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, v.reduce((a, b) => a + b, 0) / v.length]));
  const vals = Object.values(byCategory);
  return { rows, errors, byCategory, total: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, riskFactors: rows.filter((r) => r.risk).map((r) => r.name) };
}

/** 교재의 표기: 고유위험 할인율 = 지역 부도율 × (1 − 총평균 점수/100). 교재 예시 값(0.43%·52.75점 → 0.25%)은 이 식으로 재현되지 않는다(0.20%). */
function specificRiskDiscount(regionDefaultRate, totalScore) {
  if (![regionDefaultRate, totalScore].every(Number.isFinite)) return { error: '지역 부도율과 총평균 점수가 필요합니다' };
  return { rate: regionDefaultRate * (1 - totalScore / 100) };
}

module.exports = { RISK_CUTOFF, percentileScore, competitiveness, specificRiskDiscount };
