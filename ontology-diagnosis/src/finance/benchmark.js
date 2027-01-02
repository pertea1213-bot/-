'use strict';
const fs = require('fs');
const path = require('path');
const { parseCsv, readXlsxSheets } = require('../adapters/table');
const { normKey } = require('../util');

const COLS = { industry: ['업종', 'industry'], size: ['규모', '규모구분', 'size'], metric: ['지표', '비율', 'metric'], value: ['평균', '값', 'value', 'mean'], median: ['중앙값', 'median'], year: ['기준연도', '연도', 'year'], source: ['출처', 'source'], formula: ['산식', 'formula'] };

async function loadBenchmark(file) {
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  const rows = ext === '.xlsx' ? (await readXlsxSheets(buf))[0].rows : parseCsv(buf.toString('utf8'));
  return parseBenchmarkRows(rows);
}

/** 표 행(머리글 포함) → 기준 데이터. 브라우저 번들에서도 쓴다. */
function parseBenchmarkRows(rows) {
  const head = rows[0].map(normKey);
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, al]) => [k, head.findIndex((h) => al.map(normKey).includes(h))]));
  for (const k of ['industry', 'size', 'metric', 'value']) if (idx[k] < 0) throw new Error(`기준표에 '${COLS[k][0]}' 열이 없습니다 (열: ${rows[0].join(', ')})`);
  const get = (r, k) => (idx[k] >= 0 ? String(r[idx[k]] ?? '').trim() : '');
  const data = rows.slice(1).filter((r) => get(r, 'metric')).map((r) => ({
    industry: get(r, 'industry'), size: get(r, 'size'), metric: get(r, 'metric'),
    value: get(r, 'value') ? Number(get(r, 'value').replace(/,/g, '')) : NaN, median: get(r, 'median') ? Number(get(r, 'median').replace(/,/g, '')) : null,
    year: get(r, 'year'), source: get(r, 'source'), formula: get(r, 'formula'),
  })).filter((r) => Number.isFinite(r.value) || Number.isFinite(r.median));
  if (!data.length) throw new Error('기준표에 숫자 값이 있는 행이 없습니다.');
  return data;
}

/** 비교에 쓸 통계량 선택. 평균은 일부 대기업에 좌우되므로 중앙값을 고를 수 있다. 해당 통계량이 없는 행은 제외된다. */
function byStat(data, stat = 'mean') {
  const rows = stat === 'median'
    ? data.filter((d) => Number.isFinite(d.median)).map((d) => ({ ...d, value: d.median, source: `${d.source} [중앙값 기준]` }))
    : data.filter((d) => Number.isFinite(d.value));
  if (!rows.length) throw new Error(`기준표에 ${stat === 'median' ? '중앙값' : '평균'} 값이 있는 행이 없습니다.`);
  return rows;
}

function select(data, industry, size) {
  const combos = [...new Set(data.map((d) => `${d.industry} / ${d.size}`))];
  const pick = industry || size ? data.filter((d) => (!industry || normKey(d.industry) === normKey(industry)) && (!size || normKey(d.size) === normKey(size))) : (combos.length === 1 ? data : null);
  if (!pick || !pick.length) throw new Error(`기준표에서 업종/규모를 특정하지 못했습니다. --industry, --size로 지정하세요. 가능한 조합: ${combos.join(' | ')}`);
  const sel = new Set(pick.map((d) => `${d.industry} / ${d.size}`));
  if (sel.size > 1) throw new Error(`여러 조합이 걸렸습니다. 더 구체적으로 지정하세요: ${[...sel].join(' | ')}`);
  return pick;
}

const TH = { similar: 0.1, caution: 0.3 }; // 기준 대비 상대 차이

function status(better, v, b) {
  if (b === 0) return { status: '판단불가', rel: null };
  const rel = better === 'high' ? (v - b) / Math.abs(b) : (b - v) / Math.abs(b); // +면 기준보다 유리
  const s = rel >= TH.similar ? '유리' : rel > -TH.similar ? '유사' : rel > -TH.caution ? '주의' : '미흡';
  return { status: s, rel: Math.round(rel * 1000) / 10 };
}

const HYP = {
  매출채권회전율: ['매출채권 회수가 느리거나 장기 미회수 채권이 쌓여 있을 가능성', '거래처별 채권 연령 분석(aging), 대손충당금 설정률, 최근 12개월 회수 기간 추이'],
  재고자산회전율: ['과잉·장기 재고 또는 진부화 재고가 있을 가능성', '품목별 재고 연령, 장기 미출고 품목, 평가손실 설정 여부'],
  총자산회전율: ['매출에 기여하지 못하는 유휴·과다 투자 자산이 있을 가능성', '자산별 가동률과 매출 기여도, 최근 투자 자산의 활용 현황'],
  부채비율: ['차입 의존도가 높아 재무 안정성이 취약할 가능성', '차입금 만기 구조, 금리, 이자보상배율과 현금흐름으로 상환 여력 확인'],
  유동비율: ['단기 상환 자금이 부족해 유동성 압박이 있을 가능성', '현금흐름표, 향후 6개월 만기 도래 부채와 예상 현금 유입 대조'],
  당좌비율: ['재고를 빼면 단기 상환 여력이 더 작아 즉시 지급 능력이 부족할 가능성', '현금·예금·매출채권 등 당좌자산 구성, 재고 제외 후 유동부채 대비 여력, 단기 자금 계획'],
  총자산순이익률: ['자산 규모에 비해 순이익이 작아 자산 활용 또는 이익 구조가 업종 대비 불리할 가능성', '이익률(영업·순)과 자산회전율 중 어느 쪽이 낮은지(ROA = 이익률 × 회전율 분해)'],
  자기자본순이익률: ['자기자본 대비 수익이 낮거나(이익 구조) 자본 구성이 업종과 다를 가능성', '순이익률·자산회전율·재무 레버리지(자산/자본)로 분해해 낮은 원인 구간 확인'],
  자기자본비율: ['자본 기반이 얇아 외부 충격에 취약할 가능성', '이익잉여금 추이, 증자·배당 이력, 자본 항목 구성'],
  매출액영업이익률: ['원가 구조나 판매가격, 판관비 중 일부가 업종 대비 불리할 가능성', '원가·판관비 항목별 매출 대비 비중 추이와 주요 제품별 수익성'],
  매출액순이익률: ['영업 외 비용(이자·평가손실 등)이 순이익을 깎고 있을 가능성', '영업이익률과의 격차 원인(영업외손익, 법인세) 분해'],
  이자보상배율: ['영업이익으로 이자를 감당하는 여력이 낮을 가능성', '이자비용 구성(금리·차입 규모)과 영업이익 변동성'],
  매출액증가율: ['성장 정체 또는 역성장일 가능성', '고객·제품별 매출 추이, 단가 vs 물량 분해'],
};

function compare(ratios, bench) {
  const byMetric = new Map(bench.map((b) => [normKey(b.metric), b]));
  const matched = new Set();
  const rows = ratios.map((r) => {
    const b = byMetric.get(normKey(r.name));
    if (b) matched.add(normKey(r.name));
    if (r.value === null) return { ...r, benchmark: null, status: '계산불가' }; // 계산 못 한 비율은 기준과 비교하지 않는다(표시도 하지 않음)
    if (!b) return { ...r, benchmark: null, status: '기준없음' };
    if (r.twoSided) return { ...r, benchmark: b, status: '해석필요', rel: null }; // 너무 높아도 낮아도 불량(100% 부근이 적정)이라 한쪽 방향 판정을 하지 않는다
    return { ...r, benchmark: b, ...status(r.better, r.value, b.value), unstable: r.unit === '%' && Math.abs(b.value) < 1 };
  });
  const unusedMetrics = bench.filter((b) => !matched.has(normKey(b.metric))).map((b) => b.metric);
  const hypotheses = rows.filter((r) => r.status === '주의' || r.status === '미흡').map((r) => ({
    metric: r.name, status: r.status, hypothesis: (HYP[r.name] || ['기준 대비 벗어난 원인은 별도 확인이 필요합니다', '산식·입력 계정과 업종 특성 확인'])[0], verify: (HYP[r.name] || ['', '산식·입력 계정과 업종 특성 확인'])[1],
    evidence: `${r.name} ${r.value}${r.unit} vs 기준 ${r.benchmark.value}${r.unit} (기준 대비 ${r.rel}%, ${r.basis})`,
  }));
  return { rows, hypotheses, unusedMetrics };
}

module.exports = { loadBenchmark, parseBenchmarkRows, select, compare, byStat };
