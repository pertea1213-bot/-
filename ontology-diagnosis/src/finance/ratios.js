'use strict';

/** 비율 정의. better: 'high'|'low'. need: 필요한 표준 계정. avg: 기초·기말 평균 대상 계정. */
const DEFS = [
  { name: '매출채권회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '매출채권'], avg: '매출채권', f: (v) => v.매출액 / v.매출채권, formula: '매출액 ÷ 매출채권' },
  { name: '재고자산회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '재고자산'], avg: '재고자산', f: (v) => v.매출액 / v.재고자산, formula: '매출액 ÷ 재고자산' },
  { name: '총자산회전율', category: '활동성', unit: '회', better: 'high', need: ['매출액', '자산총계'], avg: '자산총계', f: (v) => v.매출액 / v.자산총계, formula: '매출액 ÷ 자산총계' },
  { name: '부채비율', category: '안정성', unit: '%', better: 'low', need: ['부채총계', '자본총계'], f: (v) => (v.부채총계 / v.자본총계) * 100, formula: '부채총계 ÷ 자본총계 × 100', positive: ['자본총계'] },
  { name: '유동비율', category: '유동성', unit: '%', better: 'high', need: ['유동자산', '유동부채'], f: (v) => (v.유동자산 / v.유동부채) * 100, formula: '유동자산 ÷ 유동부채 × 100' },
  { name: '당좌비율', category: '유동성', unit: '%', better: 'high', need: ['유동자산', '재고자산', '유동부채'], f: (v) => ((v.유동자산 - v.재고자산) / v.유동부채) * 100, formula: '(유동자산 − 재고자산) ÷ 유동부채 × 100' },
  { name: '자기자본비율', category: '안정성', unit: '%', better: 'high', need: ['자본총계', '자산총계'], f: (v) => (v.자본총계 / v.자산총계) * 100, formula: '자본총계 ÷ 자산총계 × 100' },
  { name: '매출액영업이익률', category: '수익성', unit: '%', better: 'high', need: ['영업이익', '매출액'], f: (v) => (v.영업이익 / v.매출액) * 100, formula: '영업이익 ÷ 매출액 × 100' },
  { name: '매출액순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '매출액'], f: (v) => (v.당기순이익 / v.매출액) * 100, formula: '당기순이익 ÷ 매출액 × 100' },
  { name: '총자산순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '자산총계'], avg: '자산총계', f: (v) => (v.당기순이익 / v.자산총계) * 100, formula: '당기순이익 ÷ 자산총계 × 100' },
  { name: '자기자본순이익률', category: '수익성', unit: '%', better: 'high', need: ['당기순이익', '자본총계'], avg: '자본총계', f: (v) => (v.당기순이익 / v.자본총계) * 100, formula: '당기순이익 ÷ 자본총계 × 100', positive: ['자본총계'] },
  { name: '이자보상배율', category: '안정성', unit: '배', better: 'high', need: ['영업이익', '이자비용'], f: (v) => v.영업이익 / v.이자비용, formula: '영업이익 ÷ 이자비용' },
  { name: '매출액증가율', category: '성장성', unit: '%', better: 'high', need: ['매출액'], growth: '매출액', formula: '(당기 매출액 ÷ 전기 매출액 − 1) × 100' },
  // 기업진단 교재(재무비율분석)에 있으나 한국은행 기준표에는 아직 넣지 못한 비율. 기준값이 없으면 '기준없음'으로 표시하고 판정하지 않는다.
  { name: '비유동장기적합률', category: '안정성', unit: '%', better: 'low', twoSided: true, need: ['비유동자산', '비유동부채', '자본총계'], f: (v) => (v.비유동자산 / (v.자본총계 + v.비유동부채)) * 100, formula: '비유동자산 ÷ (자본총계 + 비유동부채) × 100', positive: ['자본총계'], reference: '교재 재무비율분석(100% 수준이 적정, 너무 높거나 낮으면 불량)' },
  { name: '현금비율', category: '유동성', unit: '%', better: 'high', need: ['현금및현금성자산', '유동부채'], f: (v) => (v.현금및현금성자산 / v.유동부채) * 100, formula: '현금 및 현금성자산 ÷ 유동부채 × 100', reference: '교재 재무비율분석(초단기 채무지급능력)' },
  { name: '총자산증가율', category: '성장성', unit: '%', better: 'high', need: ['자산총계'], growth: '자산총계', formula: '(당기말 총자산 ÷ 전기말 총자산 − 1) × 100', reference: '교재 재무비율분석' },
];

const r2 = (x) => Math.round(x * 100) / 100;

/** 계산 전 무결성 점검. error가 있으면 비율을 신뢰할 수 없으므로 호출 측이 경고를 최상단에 둔다. */
function integrity(values, units) {
  const issues = [];
  const v = (k) => values[k]?.cur;
  if (units.length > 1) issues.push({ severity: 'error', message: `표마다 단위가 다릅니다 (${units.join(', ')}). 대차대조표와 손익계산서의 단위를 맞추세요. 단위가 다르면 회전율·이자보상배율 등이 틀립니다.` });
  if (units.includes('unknown')) issues.push({ severity: 'warn', message: '표에서 "단위: 천원" 같은 표기를 찾지 못했습니다. 모든 표의 단위가 같은지 직접 확인하세요.' });
  if ([v('자산총계'), v('부채총계'), v('자본총계')].every((x) => x !== undefined)) {
    const diff = Math.abs(v('자산총계') - (v('부채총계') + v('자본총계')));
    if (diff / Math.abs(v('자산총계')) > 0.005) issues.push({ severity: 'error', message: `자산총계(${v('자산총계')})가 부채총계+자본총계(${v('부채총계') + v('자본총계')})와 ${(100 * diff / Math.abs(v('자산총계'))).toFixed(1)}% 차이 납니다. 계정 매핑 오류나 누락 행일 가능성이 큽니다.` });
  }
  if (v('유동자산') !== undefined && v('자산총계') !== undefined && v('유동자산') > v('자산총계')) issues.push({ severity: 'error', message: '유동자산이 자산총계보다 큽니다.' });
  if (v('유동부채') !== undefined && v('부채총계') !== undefined && v('유동부채') > v('부채총계')) issues.push({ severity: 'error', message: '유동부채가 부채총계보다 큽니다.' });
  if (v('매출액') !== undefined && v('매출액') <= 0) issues.push({ severity: 'warn', message: '매출액이 0 이하입니다. 회전율·이익률은 의미가 없습니다.' });
  return issues;
}

/** method: 'avg'(기초·기말 평균, 전기가 있을 때) | 'end'(기말). 사용한 방법을 결과에 기록한다. */
function compute(values, method = 'avg') {
  const out = [];
  for (const d of DEFS) {
    const missing = d.need.filter((k) => values[k] === undefined);
    if (missing.length) { out.push({ ...d, value: null, skipped: `필요 계정 없음: ${missing.join(', ')}` }); continue; }
    if (d.growth) {
      const x = values[d.growth];
      if (x.prior === null || x.prior === 0) out.push({ ...d, value: null, skipped: `전기 ${d.growth} 없음` });
      else out.push({ ...d, value: r2((x.cur / x.prior - 1) * 100), basis: '당기/전기' });
      continue;
    }
    const cur = Object.fromEntries(d.need.map((k) => [k, values[k].cur]));
    let basis = '기말';
    if (d.avg && method === 'avg' && values[d.avg].prior !== null) { cur[d.avg] = (values[d.avg].cur + values[d.avg].prior) / 2; basis = `${d.avg} 기초·기말 평균`; }
    const bad = (d.positive || []).find((k) => cur[k] <= 0);
    const denomKey = d.need[d.need.length - 1];
    if (bad) { out.push({ ...d, value: null, skipped: `${bad}이(가) 0 이하(자본잠식 가능)라 비율이 무의미합니다` }); continue; }
    if (cur[denomKey] === 0) { out.push({ ...d, value: null, skipped: `${denomKey}이(가) 0` }); continue; }
    out.push({ ...d, value: r2(d.f(cur)), basis });
  }
  return out;
}

module.exports = { compute, integrity, DEFS };
