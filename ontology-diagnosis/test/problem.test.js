'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { loadKb, validate } = require('../src/diagnosis/kb');
const { fromQuality, fromFlow } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const R = require('../src/diagnosis/report');
const Q = require('../src/quality/defects');
const F = require('../src/flow/process');
const { readCorpus } = require('../src/loader');

const P = (...p) => path.join(__dirname, '..', ...p);
const KB = loadKb(P('knowledge', 'defect-causes.draft.json'));
const tables = async (f) => (await readCorpus([{ file: f }])).docs.flatMap((d) => d.tables);
const csv = (text) => readCorpus([{ name: 'x.csv', kind: 'csv', text }]).then((c) => c.docs.flatMap((d) => d.tables));

test('지식베이스 초안은 검증을 통과하고 모든 원인에 출처·개선 방향·확인 질문이 있다', () => {
  assert.ok(KB.causes.length >= 15);
  for (const c of KB.causes) {
    assert.ok(c.source && c.directions.length && c.confirm.length && c.status === '초안', c.id);
    assert.ok(c.directions.some((d) => d.horizon === '즉시'), `${c.id}: 즉시 조치 없음`);
  }
});

test('지식베이스 검증: 출처 없음·잘못된 신호·id 중복·horizon 오류를 거부한다', () => {
  const base = () => JSON.parse(JSON.stringify(KB));
  const bad = (f) => { const k = base(); f(k); return () => validate(k); };
  assert.throws(bad((k) => { k.causes[0].source = ''; }), /source/);
  assert.throws(bad((k) => { k.causes[0].triggers = [{ signal: 'nope' }]; }), /알 수 없는 신호/);
  assert.throws(bad((k) => { k.causes[1].id = k.causes[0].id; }), /중복/);
  assert.throws(bad((k) => { k.causes[0].directions[0].horizon = '내일'; }), /horizon/);
  assert.throws(() => validate({ causes: [] }), /causes/);
});

test('샘플: E2와 W3가 경쟁 가설로 모두 상위에 오르고, P1은 딸림이라 근거가 약하다', async () => {
  const q = Q.analyze(await tables(P('samples', 'quality', 'defects.csv')));
  const sig = fromQuality(q, { target: 0.01 });
  const byT = (t) => sig.find((s) => s.target === t);
  assert.strictEqual(byT('설비 E2').status, 'overlap');
  assert.strictEqual(byT('작업자 W3').status, 'overlap');
  assert.strictEqual(byT('공정 P1').status, 'explained');
  const r = rank(KB, sig);
  const targets = r.top.map((x) => x.target);
  assert.ok(targets.includes('설비 E2') && targets.includes('작업자 W3'));
  assert.ok(r.top.filter((x) => x.target === '설비 E2').length <= 2, '한 대상이 상위를 독점하면 안 됨');
  const p1 = r.all.filter((x) => x.target === '공정 P1');
  assert.ok(p1.length && p1.every((x) => x.weakEvidence && x.score < 0.4));
  assert.ok(r.top.every((x) => x.directions.length && x.questions.length));
});

test('확인 질문 답변이 순위를 바꾼다: 지지하면 오르고, 반박하면 배제 후보', async () => {
  const q = Q.analyze(await tables(P('samples', 'quality', 'defects.csv')));
  const sig = fromQuality(q);
  const find = (r, id, t) => r.all.find((x) => x.causeId === id && x.target === t);
  const base = find(rank(KB, sig), 'EQ-01', '설비 E2');
  const up = find(rank(KB, sig, { answers: { 'EQ-01@설비 E2': { q1: 'no', q2: 'yes', q3: 'no' } } }), 'EQ-01', '설비 E2');
  assert.ok(up.score > base.score);
  const down = rank(KB, sig, { answers: { 'EQ-01': { q1: 'yes', q2: 'no', q3: 'yes' } } });
  const x = find(down, 'EQ-01', '설비 E2');
  assert.ok(x.excluded && x.strength === '배제 후보');
  assert.ok(!down.top.includes(x) && down.rest.includes(x));
});

test('목표가 있고 집중 요인이 없으면 전반적(시스템) 신호를 만들고, 목표를 주지 않으면 만들지 않는다', async () => {
  const rows = ['설비,생산수량,불량수량'];
  for (const e of ['A', 'B', 'C', 'D']) rows.push(`${e},5000,150`); // 전부 3%
  const q = Q.analyze(await csv(rows.join('\n')));
  assert.ok(fromQuality(q, { target: 0.01 }).some((s) => s.type === 'diffuse'));
  assert.ok(!fromQuality(q).some((s) => s.type === 'diffuse'));
  const r = rank(KB, fromQuality(q, { target: 0.01 }));
  assert.ok(r.top.some((x) => x.causeId === 'SY-01' || x.causeId === 'SY-02'));
});

test('신호가 없으면 원인 가설을 만들어내지 않는다 (오탐 없음)', async () => {
  const rows = ['설비,생산수량,불량수량'];
  for (const e of ['A', 'B', 'C']) rows.push(`${e},5000,50`);
  const q = Q.analyze(await csv(rows.join('\n')));
  const r = rank(KB, fromQuality(q));
  assert.strictEqual(r.all.length, 0);
  assert.ok(R.toMarkdown(R.build({ q, signals: [], ranked: r, kb: KB, warnings: [] })).includes('신호가 없습니다') || R.toMarkdown(R.build({ q, signals: [], ranked: r, kb: KB, warnings: [] })).includes('유의한'));
});

test('공정 흐름 신호(재작업·공정 불량 집중)가 원인 후보로 연결된다', async () => {
  const f = F.analyze(await tables(P('samples', 'flow', 'process-log.csv')));
  const sig = fromFlow(f);
  assert.ok(sig.some((s) => s.type === 'rework') && sig.some((s) => s.type === 'process-defect' && s.value === '용접'));
  const r = rank(KB, sig);
  assert.ok(r.all.some((x) => x.causeId === 'RW-01') && r.all.some((x) => x.causeId === 'MD-01' && x.target === '공정 용접'));
});

test('문서 점검 연계: --docs 없으면 표시하지 않고, 있으면 요건 상태를 붙인다', async () => {
  const { loadReference } = require('../src/gap/reference');
  const { analyze } = require('../src/gap/analyze');
  const q = Q.analyze(await tables(P('samples', 'quality', 'defects.csv')));
  const sig = fromQuality(q);
  const ref = await loadReference(P('reference', 'standard-model.draft.json'));
  const docs = (await readCorpus([{ name: 'p.txt', kind: 'text', text: '예방 보전 계획을 수립하고 설비 점검을 한다.' }])).docs;
  const gap = analyze(ref, docs);
  const withGap = rank(KB, sig, { gap }).all.find((x) => x.causeId === 'EQ-01');
  assert.ok(withGap.requirements.some((r) => r.id === 'PD04' && r.status !== '미점검'));
  const none = rank(KB, sig).all.find((x) => x.causeId === 'EQ-01');
  assert.ok(none.requirements.every((r) => r.status === '미점검'));
  const md = R.toMarkdown(R.build({ q, signals: sig, ranked: rank(KB, sig), kb: KB, gapUsed: false, warnings: [] }));
  assert.ok(!md.includes('문서 점검('));
});

test('CLI: 보고서·답변 템플릿 생성, 템플릿 답변으로 재실행, 잘못된 입력 처리', () => {
  const { spawnSync } = require('child_process'), os = require('os'), fs = require('fs');
  const bin = P('bin', 'problem.js'), tmp = path.join(os.tmpdir(), `prob-${process.pid}`);
  const run = (...a) => spawnSync('node', [bin, ...a], { encoding: 'utf8' });
  const r1 = run(P('samples', 'quality', 'defects.csv'), '--target', '1%', '--out', tmp, '--answers-template', tmp + '-a.json');
  assert.strictEqual(r1.status, 0, r1.stderr);
  const html = fs.readFileSync(tmp + '.html', 'utf8');
  assert.ok(html.includes('확인 질문') && html.includes('개선 방향') && html.includes('초안'));
  const tpl = JSON.parse(fs.readFileSync(tmp + '-a.json', 'utf8'));
  const key = Object.keys(tpl).find((k) => k.startsWith('EQ-01@'));
  tpl[key] = { q1: 'yes', q2: 'no', q3: 'yes' };
  fs.writeFileSync(tmp + '-a.json', JSON.stringify(tpl));
  const r2 = run(P('samples', 'quality', 'defects.csv'), '--out', tmp, '--answers', tmp + '-a.json');
  assert.strictEqual(r2.status, 0, r2.stderr);
  assert.ok(!JSON.parse(fs.readFileSync(tmp + '.json', 'utf8')).ranked.top.some((x) => x.causeId === 'EQ-01'));
  assert.strictEqual(run(P('samples', 'quality', 'defects.csv'), '--target', '200%').status, 2);
  assert.strictEqual(run('/없는파일.csv').status, 1);
  for (const e of ['.html', '.json', '.md', '-a.json']) fs.rmSync(tmp + e, { force: true });
});
