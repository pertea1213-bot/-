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

// ───── 진단 앱(브라우저 번들) ─────
const vm = require('vm');
function loadEngine() { const g = {}; g.globalThis = g; vm.createContext(g); vm.runInContext(read('engine.js'), g); return g.Diag; }

test('웹 엔진 번들이 최신이다(src가 바뀌면 npm run web:build)', () => {
  const before = ['engine.js', 'data/bok-2025.csv', 'data/finance-causes.json'].map(read);
  require('child_process').execFileSync('node', [path.join(W, 'build-engine.js')], { stdio: 'pipe' });
  const after = ['engine.js', 'data/bok-2025.csv', 'data/finance-causes.json'].map(read);
  assert.deepStrictEqual(after, before, 'web/engine.js 또는 data가 src와 다릅니다 — npm run web:build 후 커밋하세요');
});

test('웹 엔진: Node 경로와 같은 진단 결과(비율·분해·원인 순위)를 낸다', async () => {
  const D = loadEngine();
  const F = require('../src/finance'), { loadBenchmark } = require('../src/finance/benchmark'), { readCorpus } = require('../src/loader');
  const file = path.join(__dirname, '..', 'samples', 'finance', 'company.csv'), bf = path.join(__dirname, '..', 'benchmarks', 'bok-2025.csv');
  const nodeRes = F.run((await readCorpus([{ file }])).docs, await loadBenchmark(bf), { industry: '제조업', size: '중소기업' });
  const webRes = D.runFinance([{ tables: [{ sheet: 'company.csv', rows: D.parseCsv(fs.readFileSync(file, 'utf8')) }] }], D.parseBenchmark(D.parseCsv(fs.readFileSync(bf, 'utf8'))), { industry: '제조업', size: '중소기업' });
  const pick = (r) => r.ratios.map((x) => [x.name, x.value, x.status]);
  const J = (x) => JSON.parse(JSON.stringify(x)); // vm 컨텍스트의 배열은 프로토타입이 달라 직렬화해 비교
  assert.deepStrictEqual(J(pick(webRes)), J(pick(nodeRes)));
  const kb = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json'), 'utf8'));
  const top = (R, S, M) => M.rank(kb, S.fromFinance(R), { topN: 5 }).top.map((x) => `${x.causeId}${x.strength}`);
  const webTop = D.rank(kb, D.signalsFromFinance(webRes), { topN: 5 }).top.map((x) => `${x.causeId}${x.strength}`);
  assert.deepStrictEqual(J(webTop), top(nodeRes, require('../src/diagnosis/signals'), require('../src/diagnosis/match')));
});

test('진단 앱 페이지: 서버 전송 코드가 없고 고지·파일 처리 안내가 있다', () => {
  const html = read('app.html');
  assert.ok(!/sendBeacon|XMLHttpRequest|WebSocket|method:\s*['"]POST/i.test(html));
  assert.ok((html.match(/fetch\(/g) || []).length === 2 && /fetch\('data\/bok-2025\.csv'\)/.test(html) && /fetch\('data\/finance-causes\.json'\)/.test(html), 'fetch는 같은 출처의 정적 데이터 두 개만');
  for (const t of ['내 컴퓨터 밖으로 나가지 않습니다', '공식 평가·감정·회계감사가 아닙니다', '확정이 아닙니다', '사람이 확인하세요']) assert.ok(html.includes(t), t);
  assert.ok(!/교분/.test(html + read('engine.js')));
});
