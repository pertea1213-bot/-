#!/usr/bin/env node
'use strict';
/**
 * 한국은행 「기업경영분석」 PDF(pdftotext -layout 으로 변환한 텍스트)에서 기준표 CSV를 만든다.
 *   pdftotext -layout 기업경영분석.pdf bok.txt
 *   node scripts/bok-benchmark.js bok.txt <연도> <출처URL> > benchmarks/bok-2025.csv
 *
 * 추출 범위(의도적으로 좁게): 전산업 × 종합/대기업/중소기업의 평균(개황 표)과 중위수(분위수 통계 2분위),
 *   제조업·비제조업 × 종합의 중위수. 서식이 달라 숫자를 확신할 수 없으면 오류로 멈춘다(추측하지 않는다).
 * 이자보상비율(%)은 이 도구의 이자보상배율(배)로 ÷100 변환한다.
 * 한국은행은 집계 평균이 일부 대기업에 좌우되므로 분위수(중위수) 병행 활용을 권고한다.
 */
const fs = require('fs');

const [file, year, url] = process.argv.slice(2);
if (!file || !year) { console.error('사용법: node scripts/bok-benchmark.js bok.txt 2025 <출처URL>'); process.exit(2); }
const text = fs.readFileSync(file, 'utf8');
const lines = text.split('\n');
const pageOf = (idx) => text.slice(0, lines.slice(0, idx).join('\n').length).split('\f').length; // PDF 쪽
const NUM = '(-?[\\d,]+\\.?\\d*)';
const n = (s) => Number(String(s).replace(/,/g, ''));
const fail = (m) => { console.error('추출 실패: ' + m); process.exit(1); };
const squash = (s) => s.replace(/\s+/g, '');

// 1) 개황 표: 지표명 + 6개 숫자(2024 전체·대기업·중소기업, 2025 전체·대기업·중소기업)
const SUMMARY = { 매출액증가율: '매출액증가율', 매출액영업이익률: '매출액영업이익률', 부채비율: '부채비율' };
const mean = {}; let sumPage = 0;
lines.slice(0, 700).forEach((l, i) => {
  const m = l.match(new RegExp('^\\s*(매출액증가율|매출액영업이익률|부채비율)\\s+' + Array(6).fill(NUM).join('\\s+')));
  if (m && !mean[m[1]]) { mean[m[1]] = m.slice(2).map(n).slice(3); sumPage = sumPage || pageOf(i); }
});
for (const k of Object.keys(SUMMARY)) if (!mean[k]) fail(`개황 표에서 ${k}를 찾지 못했습니다.`);
// 본문 문장과 교차 확인: "매출액영업이익률(4.6%→5.2%)" 의 5.2가 표의 2025 종합 값과 같아야 한다
const narr = text.match(/매출액영업이익률\(([\d.-]+)%→([\d.-]+)%\)/);
if (!narr || Number(narr[2]) !== mean.매출액영업이익률[0]) fail('개황 표 값이 본문 문장과 다릅니다. 서식을 확인하세요.');
const narr2 = text.match(/부채비율\(([\d.-]+)%→([\d.-]+)%\)/);
if (!narr2 || Number(narr2[2]) !== mean.부채비율[0]) fail('부채비율이 본문 문장과 다릅니다.');

// 2) 분위수 통계: 블록마다 (1·2·3분위) × 8지표 = 24행, 지표명은 2분위 행에 있다. 2025 = 각 3열 묶음의 세 번째.
const QM = ['매출액증가율', '총자산증가율', '유형자산증가율', '매출액영업이익률', '매출액순이익률', '이자보상비율', '부채비율', '차입금의존도'];
const NUMS = '(-?[\\d,]+\\.?\\d*|\\*)'; // * = 비공표
const rowRe = new RegExp('^\\s*(.*?)\\s*([123])분위\\s+' + Array(9).fill(NUMS).join('\\s+') + '\\s*$');
function block(header) {
  const h = lines.findIndex((l, i) => i > 50000 && squash(l) === header);
  if (h < 0) fail(`분위수 통계에서 '${header}' 블록을 찾지 못했습니다.`);
  const rows = [];
  for (let i = h; i < lines.length && rows.length < 24; i++) { const m = lines[i].match(rowRe); if (m) rows.push({ name: squash(m[1]), q: +m[2], v: m.slice(3).map(n) }); }
  if (rows.length < 24) fail(`'${header}' 블록에서 행 24개를 읽지 못했습니다(${rows.length}개).`);
  const out = {};
  for (let k = 0; k < 8; k++) {
    const g = rows.slice(k * 3, k * 3 + 3);
    if (g.map((r) => r.q).join() !== '1,2,3' || g[1].name !== QM[k]) fail(`'${header}' 블록 ${k + 1}번째 지표가 기대와 다릅니다(${g[1].name}).`);
    out[QM[k]] = { q1: g.map((r) => r.v), med: g[1].v }; // med: 2023,2024,2025 × (종합,대기업,중소기업)
  }
  return { out, page: pageOf(h) };
}
const pick = (b, m, col) => b.out[m].med[col * 3 + 2]; // col 0=종합 1=대기업 2=중소기업
const all = block('전산업'), mfg = block('제조업'.replace(/^/, 'C.')), non = block('비제조업');
// 표본 점검: 전산업 종합 중위 부채비율은 개황 평균과 큰 차이가 없어야 한다(같은 모집단)
if (Math.abs(pick(all, '부채비율', 0) - mean.부채비율[0]) > 20) fail('전산업 부채비율 중위수와 평균이 비정상적으로 다릅니다.');

const src = (what, page) => `한국은행 기업경영분석 ${year} ${what}(PDF ${page}쪽)${url ? ' ' + url : ''}`;
const out = [['업종', '규모', '지표', '평균', '중앙값', '기준연도', '출처', '산식']];
const SIZES = ['종합', '대기업', '중소기업'];
const MAP = [['매출액증가율', '매출액증가율', 1], ['매출액영업이익률', '매출액영업이익률', 1], ['매출액순이익률', '매출액순이익률', 1], ['이자보상비율', '이자보상배율', 0.01], ['부채비율', '부채비율', 1]];
const r1 = (x) => Math.round(x * 1000) / 1000;
SIZES.forEach((sz, c) => {
  for (const [bokName, name, k] of MAP) {
    const mv = mean[bokName] ? mean[bokName][c] : '';
    out.push(['전산업', sz, name, mv === '' ? '' : r1(mv * k), r1(pick(all, bokName, c) * k), year, src('개황 표(평균)·분위수 통계 전산업(중위수)', `${sumPage}·${all.page}`), k === 1 ? '' : '이자보상비율(%)÷100']);
  }
});
for (const [nm, b] of [['제조업', mfg], ['비제조업', non]]) for (const [bokName, name, k] of MAP) out.push([nm, '종합', name, '', r1(pick(b, bokName, 0) * k), year, src(`분위수 통계 ${nm}(중위수만)`, b.page), k === 1 ? '' : '이자보상비율(%)÷100']);
process.stdout.write(out.map((r) => r.map((x) => (/[",\n]/.test(String(x)) ? `"${x}"` : x)).join(',')).join('\n') + '\n');
