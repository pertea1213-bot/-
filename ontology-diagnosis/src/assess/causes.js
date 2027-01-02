'use strict';
/* 자체·공동 진단 결과 → 원인 후보 순위. CLI(bin/assess.js)와 브라우저 앱이 같이 쓴다. */
const { rank } = require('../diagnosis/match');
const { fromAssess, fromFinance } = require('../diagnosis/signals');

const mergeKbs = (ks) => ({ name: '품질·생산·재무·인사·마케팅 체계 원인·개선 지식베이스 (초안)', version: ks.map((k) => k.version).join(' + '), note: ks.map((k) => k.note).join(' / '), causes: ks.flatMap((k) => k.causes) });

/** rep: assess.analyze 결과, kb: 원인 KB, finance: finance.run 결과(선택, 막히지 않은 것만 신호로 씀) */
function rankAssess(rep, { kb, finance = null, answers = {}, topN = 10 } = {}) {
  const fin = finance && !finance.blocked ? finance : null;
  const signals = [...fromAssess(rep), ...(fin ? fromFinance(fin) : [])];
  const ranked = rank(kb, signals, { answers, topN });
  // 설문으로 나온 체계 원인이 재무 데이터 원인과 같은 방향이면 교차 확인으로 표시한다
  const present = new Set(ranked.all.filter((x) => !x.excluded).map((x) => x.causeId));
  for (const x of ranked.top) {
    const both = (x.related || []).filter((id) => present.has(id) && /^FR-/.test(id));
    if (both.length && /^FX-/.test(x.causeId)) x.cross = [`재무 데이터도 같은 방향: ${both.join(', ')} — 설문과 데이터가 일치하므로 우선 확인`, ...x.cross];
  }
  return { signals, ranked };
}
module.exports = { rankAssess, mergeKbs };
