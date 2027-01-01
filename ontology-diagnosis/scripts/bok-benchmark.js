#!/usr/bin/env node
'use strict';
/**
 * 한국은행 「기업경영분석」 PDF(pdftotext -layout 으로 변환한 텍스트)에서 기준표 CSV를 만든다.
 *   pdftotext -layout 기업경영분석.pdf bok.txt
 *   node scripts/bok-benchmark.js bok.txt <연도> <출처URL> > benchmarks/bok-2025.csv
 *
 * 추출 범위(의도적으로 좁게): 전산업 × 종합/대기업/중소기업의 평균(개황 표)과 중위수(분위수 통계 2분위),
 *   제조업·비제조업 × 종합의 중위수. 서식이 달라 숫자를 확신할 수 없으면 오류로 멈춘다(추측하지 않는다).
 * 네 번째 인자로 PDF를 주면 경영분석지표 표(업종×규모 평균)를 OCR로 읽어 유동비율·자기자본비율·총자산/재고자산/매출채권 회전율과
 *   순이익률·이자보상배율 평균까지 채운다(두 해상도 일치 + 개황 표 교차검증, 어긋나면 중단). PDF 없이 실행하면 위 '추출 범위'만 나온다.
 * 이자보상비율(%)은 이 도구의 이자보상배율(배)로 ÷100 변환한다.
 * 한국은행은 집계 평균이 일부 대기업에 좌우되므로 분위수(중위수) 병행 활용을 권고한다.
 */
const fs = require('fs');

const [file, year, url, pdf] = process.argv.slice(2);
if (!file || !year) { console.error('사용법: node scripts/bok-benchmark.js bok.txt 2025 <출처URL> [기업경영분석.pdf]'); process.exit(2); }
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
const SIZES = ['종합', '대기업', '중소기업'];
// [한국은행 지표명, 이 도구 지표명, 단위 환산, 분위수표에 있는가]
const MAP = [['매출액증가율', '매출액증가율', 1, true], ['매출액영업이익률', '매출액영업이익률', 1, true], ['매출액순이익률', '매출액순이익률', 1, true], ['이자보상비율', '이자보상배율', 0.01, true], ['부채비율', '부채비율', 1, true],
  ['유동비율', '유동비율', 1, false], ['당좌비율', '당좌비율', 1, false], ['총자산순이익률', '총자산순이익률', 1, false], ['자기자본순이익률', '자기자본순이익률', 1, false], ['자기자본비율', '자기자본비율', 1, false], ['총자산회전율', '총자산회전율', 1, false], ['재고자산회전율', '재고자산회전율', 1, false], ['매출채권회전율', '매출채권회전율', 1, false]];
const r1 = (x) => Math.round(x * 1000) / 1000;

// 3) (선택) 경영분석지표 표 OCR: 업종×규모 평균
const ocr = {}; let ocrNote = '';
if (pdf) {
  const { extract } = require('./bok-ocr');
  const PAGES = { 전산업: 62, 제조업: 74, 비제조업: 450 };
  const rows = extract(pdf, PAGES, { 전산업: /All-industry/i, 제조업: /Manufacturing/i, 비제조업: /Non-manufacturing/i });
  for (const r of rows) ocr[`${r.industry}|${r.size}|${r.metric}`] = r.value;
  // 교차검증: 개황 표(텍스트)의 전산업 평균, 그리고 본문 문장의 제조업·비제조업 부채비율
  SIZES.forEach((sz, c) => {
    for (const k of Object.keys(SUMMARY)) {
      const o = ocr[`전산업|${sz}|${k}`];
      if (Math.abs(o - mean[k][c]) > 0.06) fail(`OCR 전산업/${sz} ${k} ${o} 가 개황 표 ${mean[k][c]} 와 다릅니다.`);
    }
  });
  const at = text.search(/부채비율\([\d.-]+%→[\d.-]+%\)과\s*차입금의존도/); // 안정성 절의 문장 이후에서만 찾는다(영업이익률 등 같은 서식 문장과 구분)
  const tail = at >= 0 ? text.slice(at, at + 3000) : '';
  const dm1 = tail.match(/(?<!비)제조업\(([\d.]+)%→([\d.]+)%, [\d.]+%→[\d.]+%\)/), dm2 = tail.match(/비제조업\(([\d.]+)%→([\d.]+)%, [\d.]+%→[\d.]+%\)/);
  if (!dm1 || !dm2) fail('본문에서 제조업·비제조업 부채비율 문장을 찾지 못해 OCR을 교차검증할 수 없습니다.');
  if (Math.abs(ocr['제조업|종합|부채비율'] - Number(dm1[2])) > 0.06 || Math.abs(ocr['비제조업|종합|부채비율'] - Number(dm2[2])) > 0.06) fail('OCR 제조업/비제조업 부채비율이 본문 문장과 다릅니다.');
  ocrNote = ' [OCR 평균]';
}

const out = [['업종', '규모', '지표', '평균', '중앙값', '기준연도', '출처', '산식']];
const combos = [['전산업', SIZES, all]]; if (pdf) combos.push(['제조업', SIZES, mfg], ['비제조업', SIZES, non]); else combos.push(['제조업', ['종합'], mfg], ['비제조업', ['종합'], non]);
for (const [ind, sizes, blk] of combos) for (const sz of sizes) {
  const c = SIZES.indexOf(sz);
  for (const [bokName, name, k, inQ] of MAP) {
    let mv = '';
    if (ind === '전산업' && mean[bokName]) mv = mean[bokName][c];
    if (pdf && ocr[`${ind}|${sz}|${bokName}`] !== undefined) mv = ocr[`${ind}|${sz}|${bokName}`];
    const med = inQ && (ind === '전산업' || sz === '종합') ? r1(pick(blk, bokName, c) * k) : '';
    if (mv === '' && med === '') continue;
    const where = [mv !== '' ? (pdf && ind !== '전산업' || pdf && !mean[bokName] ? '경영분석지표 표(평균, OCR)' : '개황 표·경영분석지표 표(평균)') : '', med !== '' ? `분위수 통계 ${ind}(중위수)` : ''].filter(Boolean).join('·');
    out.push([ind, sz, name, mv === '' ? '' : r1(mv * k), med, year, src(where, `${pdf ? '62·74·450·' : ''}${sumPage}·${blk.page}`.replace(/^·/, '')), k === 1 ? '' : '이자보상비율(%)÷100']);
  }
}
process.stdout.write(out.map((r) => r.map((x) => (/[",\n]/.test(String(x)) ? `"${x}"` : x)).join(',')).join('\n') + '\n');
