'use strict';
const { flowRow } = require('./svg');

const fm = (m) => (m === null || m === undefined ? '-' : m < 60 ? `${m.toFixed(0)}분` : `${(m / 60).toFixed(1)}시간`);
const HOT = new Set(['대기병목', '병목(대기+처리)']);

function flowGraph(res) {
  const G = res.graph;
  if (!G || !G.nodes.length) return { svg: '', html: '' };
  const nodes = G.nodes.map((n) => {
    const bott = n.flags.some((f) => HOT.has(f)), defect = n.flags.includes('불량집중');
    return {
      id: n.name, label: n.name, bold: bott || defect || n.flags.includes('처리시간'), fill: defect ? '#fdecea' : '#fff', stroke: bott ? '#c0392b' : n.flags.includes('처리시간') ? '#e08a00' : defect ? '#e08a00' : '#9aa4b5',
      lines: [`처리 ${fm(n.cycleMed)}`, `대기 ${fm(n.waitMed)}`, n.defectRate === null ? `로트 ${n.lots}` : `불량 ${(n.defectRate * 100).toFixed(2)}%`],
      title: `${n.name}\n로트 ${n.lots}, 처리 중앙 ${fm(n.cycleMed)} (p90 ${fm(n.cycleP90)})\n앞 대기 중앙 ${fm(n.waitMed)} (p90 ${fm(n.waitP90)})${n.defectRate !== null ? `\n불량률 ${(n.defectRate * 100).toFixed(2)}% (${n.defects}/${n.units})` : ''}${n.flags.length ? `\n가설: ${n.flags.join(', ')}` : ''}`,
    };
  });
  const base = G.waitBase || 0;
  const edges = G.edges.map((e) => {
    const ratio = base > 0 && e.waitMed !== null ? e.waitMed / base : 1;
    return { from: e.from, to: e.to, lots: e.lots, backward: e.backward, color: e.backward ? '#c0392b' : ratio >= 2 ? '#c0392b' : ratio >= 1.3 ? '#e08a00' : '#7b8699',
      label: `${e.lots}건·대기 ${fm(e.waitMed)}`, title: `${e.from} → ${e.to}${e.backward ? ' (역행: 재작업)' : ''}\n${e.lots}개 로트, 대기 중앙 ${fm(e.waitMed)}` };
  });
  const svg = flowRow(nodes, edges);
  const legend = `<div class="legend"><span style="border-color:#c0392b">병목 후보</span><span style="border-color:#e08a00">처리시간 김</span><span style="border-color:#e08a00;background:#fdecea">불량 집중</span> · 선 굵기=통과한 로트 수, 선 색=앞 대기시간(전체 중앙값 대비 빨강 ≥ 2배, 주황 ≥ 1.3배) · 위쪽 호=공정 건너뛰기 · <b style="color:#c0392b">아래쪽 점선=재작업(역행)</b></div>`;
  return { svg, html: `<div class="graph">${legend}<div class="scroll">${svg}</div><div class="note">공정 순서는 로트 기록의 평균 위치로 추정했습니다. 대기시간에는 야간·주말·교대 공백이 포함되며, 이 그림은 상관을 보여줄 뿐 원인을 확정하지 않습니다.</div></div>` };
}

module.exports = { flowGraph };
