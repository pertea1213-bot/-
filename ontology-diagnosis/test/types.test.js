'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const Q = require('../src/quality/defects');
const { fromTypes } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const { loadKb, validate } = require('../src/diagnosis/kb');
const { readCorpus } = require('../src/loader');

const P = (...p) => path.join(__dirname, '..', ...p);
const KB = loadKb(P('knowledge', 'defect-causes.draft.json'));
const tables = async (f) => (await readCorpus([{ file: f }])).docs.flatMap((d) => d.tables);
const csv = (text) => readCorpus([{ name: 'x.csv', kind: 'csv', text }]).then((c) => c.docs.flatMap((d) => d.tables));

test('유형별로 나뉜 행의 생산수량은 한 번만 집계한다 (분모 중복 방지)', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects-types.csv')));
  assert.strictEqual(r.overall.units, 360000); // 3설비 × 120일 × 1000, 유형 3행이 있어도 ×3 되면 안 됨
  assert.ok(r.warnings.some((w) => w.includes('한 번만 집계')));
});

test('파레토: 건수 내림차순, 누적 100%, 우세 유형 가설', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects-types.csv')));
  const t = r.types;
  assert.deepStrictEqual(t.types.map((x) => x.name), ['치수불량', '외관불량', '기능불량']);
  assert.ok(Math.abs(t.types[2].cum - 1) < 1e-9);
  assert.ok(t.hypotheses.some((h) => h.kind === '유형우세' && h.type === '치수불량'));
});

test('유형 집중은 불량률이 유의하게 높은 요인에만: E2의 치수불량은 잡고, 불량 낮은 E1·E3의 "외관 치우침" 착시는 만들지 않는다', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects-types.csv')));
  const conc = r.types.hypotheses.filter((h) => h.kind === '유형집중');
  assert.ok(conc.some((h) => h.dim === '설비' && h.value === 'E2' && h.type === '치수불량'));
  assert.ok(conc.every((h) => ['E2', 'W3'].includes(h.value)), '불량률이 낮은 요인이 포함되면 안 됨: ' + conc.map((h) => h.value));
});

test('유형 구성이 모두 같으면 유형 집중을 만들지 않는다 (오탐 없음)', async () => {
  let s = 3; const r = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const rows = ['설비,불량유형,생산수량,불량수량'];
  for (let d = 0; d < 60; d++) for (const e of ['A', 'B', 'C']) for (const [t, p] of [['치수불량', 0.5], ['외관불량', 0.5]]) { let k = 0; for (let i = 0; i < 1000; i++) if (r() < 0.02 * p) k++; rows.push(`${e},${t},1000,${k}`); }
  const res = Q.analyze(await csv(rows.join('\n')));
  assert.ok(!res.types || res.types.hypotheses.every((h) => h.kind !== '유형집중'));
});

test('유형 열이 없으면 types는 null이고 기존 분석은 그대로 동작한다', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects.csv')));
  assert.strictEqual(r.types, null);
  assert.ok(r.ok);
});

test('유형 신호가 원인 후보를 특정한다: 치수 → 정밀도·설정 조건, 외관 → 환경 (키워드 매칭)', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects-types.csv')));
  const sig = fromTypes(r);
  assert.ok(sig.some((s) => s.typeName === '치수불량' && s.target === '설비 E2'));
  const ranked = rank(KB, [...require('../src/diagnosis/signals').fromQuality(r), ...sig]);
  const e2 = ranked.all.filter((x) => x.target === '설비 E2').map((x) => x.causeId);
  assert.ok(e2.includes('EQ-02') && e2.includes('EQ-03'));
  const eq2 = ranked.all.find((x) => x.causeId === 'EQ-02' && x.target === '설비 E2');
  const eq1 = ranked.all.find((x) => x.causeId === 'EQ-01' && x.target === '설비 E2');
  assert.ok(eq2.score > eq1.score, '치수 불량 단서가 있는 정밀도 원인이 일반 보전 원인보다 위');
  assert.ok(!ranked.all.some((x) => x.causeId === 'EQ-02' && x.target === '작업자 W3'), '설비 원인이 작업자 대상에 붙으면 안 됨');
  assert.ok(!ranked.all.some((x) => x.causeId === 'EN-01'), '외관 원인은 외관 유형이 두드러진 고불량 요인이 없으면 나오지 않음');
});

test('지식베이스 검증: defect-type에는 키워드가 필요하다', () => {
  const bad = JSON.parse(JSON.stringify(KB));
  bad.causes[0].triggers.push({ signal: 'defect-type' });
  assert.throws(() => validate(bad), /match/);
});

test('품질 보고서(md/html)에 파레토와 유형 가설이 들어간다', async () => {
  const r = Q.analyze(await tables(P('samples', 'quality', 'defects-types.csv')));
  assert.ok(Q.toMarkdown(r).includes('불량 유형 (파레토)') && Q.toMarkdown(r).includes('치수불량'));
  assert.ok(Q.toHtml(r).includes('불량 유형 (파레토)'));
});

test('같은 날 같은 설비에서 같은 수량의 로트가 여러 번 생산되어도 분모를 줄이지 않는다 (유형 열이 있어도)', async () => {
  const rows = ['일자,설비,불량유형,생산수량,불량수량'];
  for (let d = 1; d <= 20; d++) for (const e of ['A', 'B']) for (let lot = 0; lot < 2; lot++) rows.push(`2024-01-${String(d).padStart(2, '0')},${e},외관불량,1000,${e === 'B' ? 40 : 10}`);
  const r = Q.analyze(await csv(rows.join('\n')));
  assert.strictEqual(r.overall.units, 80000, '로트를 한 기록으로 합쳐 분모를 줄이면 안 됨');
  assert.ok(!r.warnings.some((w) => w.includes('한 번만 집계')));
});

test('유형별 분할 기록이 섞여 있을 때: 분할된 날만 합치고 나머지는 그대로 센다', async () => {
  const rows = ['일자,설비,불량유형,생산수량,불량수량'];
  for (let d = 1; d <= 10; d++) rows.push(`2024-02-${String(d).padStart(2, '0')},A,치수불량,500,5`, `2024-02-${String(d).padStart(2, '0')},A,외관불량,500,7`);
  for (let d = 11; d <= 20; d++) rows.push(`2024-02-${String(d).padStart(2, '0')},A,치수불량,500,5`);
  const r = Q.analyze(await csv(rows.join('\n')));
  assert.strictEqual(r.overall.units, 10000);
  assert.strictEqual(r.overall.defects, 10 * 12 + 10 * 5);
});
