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
  assert.ok(!/@[a-z0-9-]+\.(com|kr)/i.test(all), '이메일 주소 없음');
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
  const DATA = ['engine.js', 'data/bok-2025.csv', 'data/finance-causes.json', 'data/assessment.json', 'data/onto-model.json', 'data/onto-patterns.json', 'data/recovery-sample.json', ...['quality', 'production', 'finance', 'hr', 'marketing'].map((k) => `data/kb-${k}-assess.json`)];
  const before = DATA.map(read);
  require('child_process').execFileSync('node', [path.join(W, 'build-engine.js')], { stdio: 'pipe' });
  const after = DATA.map(read);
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
  const calls = html.match(/(fetch|jget)\(('[^']*'|[^)]*)/g) || [];
  assert.ok(calls.every((c) => /'data\/|\(u\)|\(u\b|jget\(u|fetch\(u/.test(c) || /function\(k\)/.test(c)), '요청은 같은 출처의 data/ 정적 파일만: ' + calls.join(' | '));
  assert.ok(!/fetch\(\s*['"]https?:/.test(html));
  for (const t of ['내 컴퓨터 밖으로 나가지 않습니다', '공식 평가·감정·회계감사가 아닙니다', '확정이 아닙니다', '사람이 확인하세요']) assert.ok(html.includes(t), t);
});

test('웹 엔진: 설문 진단(영역 점수·원인 순위·재무 교차 확인)이 Node 경로와 같다', async () => {
  const D = loadEngine(), J = (x) => JSON.parse(JSON.stringify(x));
  const A = require('../src/assess'), AC = require('../src/assess/causes');
  const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));
  const kbs = ['quality', 'production', 'finance', 'hr', 'marketing'].map((k) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', `${k}-assess-causes.draft.json`), 'utf8')));
  const resp = { self: { QA05: 0, QA19: 0, QA20: 1, PD04: 0, FN02: 1 }, consultant: { QA05: 2 }, evidence: { QA05: '대장' }, warnings: [] };
  const a = A.analyze(bank, resp, {}), w = D.analyzeAssess(bank, J(resp), {});
  assert.deepStrictEqual(J(w.areas), J(a.areas));
  const top = (R) => R.ranked.top.map((x) => `${x.causeId}${x.strength}${x.score.toFixed(3)}`);
  assert.deepStrictEqual(J(top(D.rankAssess(w, { kb: D.mergeKbs(J(kbs)), topN: 10 }))), top(AC.rankAssess(a, { kb: AC.mergeKbs(kbs), topN: 10 })));
});

test('웹 엔진: 응답 CSV 내보내기는 그대로 다시 불러올 수 있다(쉼표·따옴표·줄바꿈 포함 근거)', () => {
  const D = loadEngine(), J = (x) => JSON.parse(JSON.stringify(x));
  const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));
  const resp = { self: { QA05: 0, HR01: 3, PD04: 1 }, consultant: { QA05: 2 }, evidence: { QA05: '대장, "v2"\n별첨', HR01: '규정집' }, warnings: [] };
  const csv = D.responsesCsv(bank, resp);
  const back = D.readResponses([{ sheet: 'x', rows: D.parseCsv(csv) }], bank.items, 'self');
  assert.deepStrictEqual(J(back.self), resp.self);
  assert.deepStrictEqual(J(back.consultant), resp.consultant);
  assert.deepStrictEqual(J(back.evidence), resp.evidence);
  assert.strictEqual(back.found, bank.items.length);
});

test('웹 엔진: 과제·성과 모듈이 브라우저에서도 같은 규칙을 강제한다', () => {
  const D = loadEngine(), P = D.Project;
  const p = P.init({ name: '시험' });
  P.tasksFromCauses(p, { ranked: { top: [{ causeId: 'X-1', name: '원인', strength: '중', target: null, directions: [{ horizon: '즉시', action: '조치', metric: '지표' }] }] } });
  assert.throws(() => P.setStatus(p, 'T-001', '계획'), /담당자와 기한/);
  assert.throws(() => P.addResult(p, { metric: '불량률', baseline: 2, target: 1, better: 'lower', actual: 1.5 }), /출처/);
  assert.ok(!/--[a-z]/.test((() => { try { P.addResult(p, { metric: '불량률', baseline: 2, target: 1, better: 'lower', actual: 1.5 }); } catch (e) { return e.message; } })()), '웹에서 보이는 오류에 CLI 옵션 이름이 없어야 함');
  assert.ok(/검토용 초안/.test(D.projectMarkdown(p)));
});

test('워크벤치: 외부로 요청하지 않고, 브라우저 번들의 온톨로지 경로가 Node 경로와 같은 그래프·진단을 낸다', () => {
  const html = read('onto.html');
  assert.ok(html.startsWith('<!DOCTYPE html>') && /<html lang="ko"/.test(html));
  const calls = html.match(/fetch\([^)]*\)/g) || [];
  assert.ok(calls.length >= 3 && calls.every((c) => /'data\//.test(c)), calls.join(' | '));
  assert.ok(!/@[\w.-]+\.(com|net|kr)/.test(html), '이메일 형태 없음');
  assert.match(html, /공식 평가·감정·회계감사가 아닙니다/);
  assert.match(html, /확정 전에는|미확인/);
  // 같은 입력이 양쪽에서 같은 결과
  const D = loadEngine(), J = (x) => JSON.parse(JSON.stringify(x));
  const csv = '과목,당기,전기\n부채총계,900,800\n자본총계,100,150\n영업이익,10,90\n이자비용,8,7\n매출액,1000,1100\n자산총계,1000,950\n';
  const docs = [{ name: 'a.csv', tables: [{ sheet: 'a.csv', rows: D.parseCsv(csv) }] }];
  const bench = D.parseBenchmark(D.parseCsv(read('data/bok-2025.csv')));
  const M = D.Onto.model(JSON.parse(read('data/onto-model.json'))), pats = JSON.parse(read('data/onto-patterns.json')).patterns;
  const b = D.Onto.build(docs, bench, { industry: '제조업', size: '중소기업' }, { company: 'A', file: 'a.csv' });
  assert.strictEqual(b.blocked, false);
  {
    const F = require('../src/finance'), { readStatements } = require('../src/finance/statements');
    const { fromStatements } = require('../src/onto/ingest'), { attachFinance } = require('../src/onto/finance');
    const nodeDocs = [{ name: 'a.csv', tables: [{ sheet: 'a.csv', rows: require('../src/adapters/table').parseCsv(csv) }] }];
    const nb = require('../src/finance/benchmark').parseBenchmarkRows(require('../src/adapters/table').parseCsv(read('data/bok-2025.csv')));
    const rep = F.run(nodeDocs, nb, { industry: '제조업', size: '중소기업' });
    const g = attachFinance(fromStatements(readStatements(nodeDocs), { company: 'A', file: 'a.csv' }), rep);
    assert.deepStrictEqual(J(b.graph), J(g));
    const dn = require('../src/onto/diagnose').diagnose(g, require('../src/onto/model').load(), { patterns: pats });
    assert.deepStrictEqual(J(D.Onto.diagnose(b.graph, M, { patterns: pats }).findings.map((f) => [f.code, f.strength, f.confirmed])), J(dn.findings.map((f) => [f.code, f.strength, f.confirmed])));
  }
});

test('웹 엔진이 기업회생·기술가치·경쟁력 계산을 내보내고, 계산 도구 페이지가 캐시 목록에 있다', () => {
  const D = loadEngine();
  const model = JSON.parse(read('data/recovery-sample.json'));
  const r = D.Onto.recovery(model);
  assert.ok(r.res.compare.gcAhead && r.graph.nodes.length > 10);
  assert.ok(D.TechValue.economicLife({ tct: 10, factorScores: Array(10).fill(0), yearsSinceRegistration: 1, legalRemainingYears: 20 }).effectiveLife === 9);
  assert.ok(D.Competitiveness.percentileScore(5, [1, 2, 3, 4, 6, 7]).score > 0);
  assert.ok(/tools\.html/.test(read('sw.js')) && fs.existsSync(path.join(W, 'tools.html')));
});
