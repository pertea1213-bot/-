'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const W = path.join(__dirname, '..', 'web');
const read = (f) => fs.readFileSync(path.join(W, f), 'utf8');

test('홈페이지: 필수 파일, 제목·언어, 매니페스트가 유효하고 외부로 데이터를 보내지 않는다', () => {
  const html = read('index.html');
  assert.ok(html.startsWith('<!DOCTYPE html>') && /<html lang="ko"/.test(html) && /<title>[^<]+<\/title>/.test(html));
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.start_url && m.icons.length);
  for (const f of ['icon.svg', 'sw.js']) assert.ok(fs.existsSync(path.join(W, f)), f);
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket/.test(html), '계산기는 브라우저 안에서만 동작');
});

test('홈페이지: 기업 실명·개인정보가 없고, 한계 고지와 가상 데이터 표시가 있다', () => {
  const all = ['index.html', 'manifest.webmanifest', 'sw.js'].map(read).join('\n');
  assert.ok(!/교분|@gmail|@[a-z0-9-]+\.(com|kr)/i.test(all));
  const html = read('index.html');
  for (const t of ['현재 상태와 한계', '가상', '확정 아님', '공식 평가·감정·회계감사가 아닙니다', '아직입니다']) assert.ok(html.includes(t), t);
});

test('홈페이지 계산기: 분해 공식이 src/finance/decompose.js와 같은 값을 낸다', () => {
  const { decompose } = require('../src/finance/decompose');
  const html = read('index.html');
  const js = html.slice(html.indexOf('function calc()'), html.indexOf('document.querySelectorAll(\'.grid input\')'));
  const [rev0, rev1, cg0, cg1, sga0, sga1] = [1200, 1100, 1080, 1000, 40, 87];
  const vol = (rev1 - rev0) * ((rev0 - cg0) / rev0), mar = rev1 * ((rev1 - cg1) / rev1 - (rev0 - cg0) / rev0), sg = -(sga1 - sga0);
  assert.ok(js.includes('(rev1-rev0)*m0') && js.includes('rev1*(m1-m0)'), '페이지의 공식이 바뀌면 이 테스트도 갱신해야 함');
  const ln = (rows) => rows.map(([label, cur, prior, roman], i) => ({ label, key: label, roman: !!roman, cur, prior, sheet: 'is', order: i }));
  const d = decompose(ln([['매출액', rev1, rev0, 1], ['매출원가', cg1, cg0, 1], ['매출총이익', rev1 - cg1, rev0 - cg0, 1], ['판매비와관리비', sga1, sga0, 1], ['영업이익', rev1 - cg1 - sga1, rev0 - cg0 - sga0, 1]]));
  const b = d.operating.bridge;
  assert.ok(Math.abs(b[0].delta - vol) <= 1 && Math.abs(b[1].delta - mar) <= 1 && b[2].delta === sg);
});
