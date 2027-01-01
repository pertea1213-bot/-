'use strict';
/**
 * 한국은행 기업경영분석 PDF의 "경영분석지표" 표(업종×규모별 평균)에서 필요한 지표를 OCR로 읽는다.
 * 이 표의 숫자는 PDF에 글꼴이 내장되지 않아 pdftotext로는 빠지므로 쪽을 그림으로 그려 읽는다.
 *   필요: pdftoppm(poppler), tesseract(eng)
 * 신뢰 장치: ① 해상도별 판독(300·400dpi, 어긋나면 500·600dpi 추가)에서 2표 이상이고 다른 후보보다 엄격히 많은 값만 채택 ② 행 번호(코드)로 지표를 식별
 *           ③ 제목 OCR로 쪽이 기대한 업종·규모인지 확인 ④ 호출 측이 개황 표와 교차검증
 * 하나라도 어긋나면 값을 만들지 않고 예외를 던진다.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// 행 번호 → 이 도구의 지표 (한국은행 코드표: 5xx 성장성, 6xx 손익, 7xx 자산·자본 관계, 8xx 회전율)
const CODES = { 506: '매출액증가율', 610: '매출액순이익률', 602: '총자산순이익률', 606: '자기자본순이익률', 611: '매출액영업이익률', 629: '이자보상비율', 701: '자기자본비율', 702: '유동비율', 703: '당좌비율', 707: '부채비율', 801: '총자산회전율', 807: '재고자산회전율', 809: '매출채권회전율' };
const SIZE_OFFSET = { 종합: 0, 대기업: 2, 중소기업: 6 }; // 전산업 기준: 종합 62쪽, 대기업 +2, 중견 +4, 중소기업(Small & Medium) +6

const run = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); if (r.error) throw new Error(`${cmd} 실행 실패: ${r.error.message}`); return r; };

function normToken(t) {
  let s = t.replace(/[^\d.,-]/g, '');
  if (!s || /^[-.,]+$/.test(s)) return null;
  if (s.includes(',') && s.includes('.')) s = s.replace(/,/g, '');
  else if (s.includes(',')) s = s.replace(',', '.');
  if (!s.includes('.')) { const neg = s.startsWith('-'); const d = s.replace('-', ''); if (d.length < 3) return null; s = (neg ? '-' : '') + d.slice(0, -2) + '.' + d.slice(-2); } // 소수점 누락 복원
  return /^-?\d+\.\d{2}$/.test(s) ? Number(s) : null;
}

function ocrPage(pdf, page, dpi, dir) {
  const base = path.join(dir, `p${page}-${dpi}`);
  run('pdftoppm', ['-f', String(page), '-l', String(page), '-r', String(dpi), '-png', pdf, base]);
  const png = fs.readdirSync(dir).find((f) => f.startsWith(`p${page}-${dpi}`) && f.endsWith('.png'));
  if (!png) throw new Error(`${page}쪽을 그리지 못했습니다.`);
  const img = path.join(dir, png);
  const py = `from PIL import Image;import sys;im=Image.open(sys.argv[1]);w,h=im.size;im.crop((0,int(h*.15),w//2,int(h*.92))).save(sys.argv[2]+'L.png');im.crop((w//2,int(h*.15),w,int(h*.92))).save(sys.argv[2]+'R.png');im.crop((0,0,w,int(h*.08))).resize((w//2,int(h*.04))).save(sys.argv[2]+'T.png')`;
  run('python3', ['-I', '-c', py, img, base]);
  const vals = {};
  for (const half of ['L', 'R']) {
    const out = run('tesseract', [`${base}${half}.png`, '-', '--psm', '6', '-c', 'tessedit_char_whitelist=0123456789.,-']).stdout;
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d{3,4})\s+(.*)$/);
      if (!m || !CODES[m[1]]) continue;
      const nums = m[2].split(/\s+/).map(normToken).filter((x) => x !== null);
      if (nums.length >= 3) vals[m[1]] = nums.slice(-3); // 2023, 2024, 2025
    }
  }
  const title = run('tesseract', [`${base}T.png`, '-', '--psm', '7']).stdout.trim();
  return { vals, title };
}

/** pages: {업종: 종합 쪽번호}, 업종 제목 확인어 titles: {업종: 정규식} */
function extract(pdf, pages, titles) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bokocr-'));
  const out = []; // {industry,size,metric,code,value(2025),prev}
  try {
    for (const [ind, base] of Object.entries(pages)) for (const [size, off] of Object.entries(SIZE_OFFSET)) {
      const page = base + off;
      const passes = [ocrPage(pdf, page, 300, dir), ocrPage(pdf, page, 400, dir)];
      const settled = () => Object.keys(CODES).every((c) => passes[0].vals[c] && passes[1].vals[c] && passes[0].vals[c].join() === passes[1].vals[c].join());
      if (!settled()) for (const dpi of [500, 600]) passes.push(ocrPage(pdf, page, dpi, dir)); // 한 해상도에서 숫자가 깨지면 해상도를 바꿔 다수결
      if (size === '종합' && !titles[ind].test(passes.map((p) => p.title).join(' '))) throw new Error(`${page}쪽 제목이 '${ind}'가 아닙니다(OCR: ${passes[0].title}).`);
      for (const code of Object.keys(CODES)) {
        // 해상도별 판독을 세어, 2표 이상이면서 다른 후보보다 엄격히 많은 값만 채택한다
        const votes = new Map();
        for (const p of passes) if (p.vals[code]) votes.set(p.vals[code].join(), (votes.get(p.vals[code].join()) || 0) + 1);
        const ranked = [...votes.entries()].sort((a, b) => b[1] - a[1]);
        if (!ranked.length || ranked[0][1] < 2 || (ranked[1] && ranked[1][1] === ranked[0][1])) throw new Error(`${ind}/${size} ${page}쪽 ${code}(${CODES[code]}) OCR을 신뢰할 수 없습니다(판독: ${[...votes.keys()].join(' | ') || '없음'}).`);
        const x = ranked[0][0].split(',').map(Number);
        out.push({ industry: ind, size, metric: CODES[code], code, value: x[2], prev: x[1] });
      }
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  return out;
}
module.exports = { extract, normToken, CODES };
