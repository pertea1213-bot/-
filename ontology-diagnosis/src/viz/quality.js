'use strict';
const { columns, esc } = require('./svg');

const pct = (x) => `${(x * 100).toFixed(2)}%`;
const heat = (rate, overall) => (rate >= overall * 2 ? '#c0392b' : rate >= overall * 1.3 ? '#e08a00' : rate <= overall * 0.7 ? '#2e8b57' : '#9aa4b5');

/** analyze() 결과의 graph를 불량 관계도 SVG로. 선 굵기=생산량, 색=불량률(전체 평균 대비). */
function qualityGraph(res) {
  const G = res.graph;
  if (!G || G.dims.length < 1) return { svg: '', html: '' };
  const cols = G.dims.map((d) => ({
    name: d.name,
    nodes: d.nodes.map((n) => ({
      value: n.value, label: `${n.value}  ${pct(n.rate)}`, bold: n.status === 'hot' || n.status === 'good', dashed: n.status === 'insufficient' || n.explained,
      fill: n.status === 'hot' ? '#fdecea' : n.status === 'good' ? '#e6f4ea' : '#fff',
      stroke: n.status === 'hot' ? '#c0392b' : n.status === 'good' ? '#2e8b57' : '#9aa4b5',
      title: `${d.name} ${n.value}: 불량률 ${pct(n.rate)} (생산 ${n.units.toLocaleString('ko-KR')}, 불량 ${n.defects.toLocaleString('ko-KR')})${n.status === 'insufficient' ? '\n표본 부족 — 판단 보류' : n.explained ? '\n통계적으로 높지만 다른 열의 값에 딸려 높아 보일 수 있음(점선)' : n.status === 'hot' ? '\n통계적으로 유의하게 높음' : n.status === 'good' ? '\n통계적으로 유의하게 낮음' : ''}`,
    })),
  }));
  const links = G.pairs.map((p) => ({ a: p.a, b: p.b, units: p.units, color: heat(p.rate, G.overall), title: `${p.a.value} × ${p.b.value}: 불량률 ${pct(p.rate)} (생산 ${p.units.toLocaleString('ko-KR')}, 불량 ${p.defects.toLocaleString('ko-KR')})` }));
  const svg = columns(cols, links, { title: `불량 관계도 — 전체 불량률 ${pct(G.overall)}` });
  const legend = `<div class="legend"><span style="border-color:#c0392b">유의하게 높음</span><span style="border-color:#2e8b57">유의하게 낮음</span><span style="border-style:dashed">표본 부족 또는 다른 요인에 딸려 높아 보임</span> · 선 굵기=두 값이 함께 생산한 양, 선 색=그 조합의 불량률(빨강 ≥ 평균 2배, 주황 ≥ 1.3배, 초록 ≤ 0.7배)</div>`;
  const conf = `<div class="note">한 값이 다른 열의 한 값하고만 굵은 선으로 이어져 있으면(예: 특정 작업자가 한 설비만 담당) 두 요인의 효과를 이 데이터만으로는 구분할 수 없습니다. 색은 상관을 보여줄 뿐 원인을 뜻하지 않습니다.</div>`;
  return { svg, html: `<div class="graph">${legend}<div class="scroll">${svg}</div>${conf}</div>` };
}

module.exports = { qualityGraph };
