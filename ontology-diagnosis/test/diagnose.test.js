'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { loadAll } = require('../src/loader');
const { diagnose } = require('../src/rules');
const { assess } = require('../src/readiness');
const { matchSentence } = require('../src/adapters/text');
const cfg = require('../src/config');
const S = (f) => path.join(__dirname, '..', 'samples', f);

const run = async (inputs) => {
  const g = await loadAll(inputs);
  const d = diagnose(g, cfg);
  return { g, d, rules: new Set(d.issues.map((i) => i.rule)) };
};
const labelsOf = (d, rule) => d.issues.filter((i) => i.rule === rule).flatMap((i) => i.nodes.map((n) => n.label));

test('Turtle: 심어둔 결함을 규칙별로 탐지한다', async () => {
  const { d, rules } = await run([{ file: S('flawed.ttl') }]);
  for (const r of ['R02', 'R05', 'R06', 'R08', 'R10', 'R12']) assert.ok(rules.has(r), `${r} 미탐지`);
  assert.ok(labelsOf(d, 'R06').includes('ContractEmployee'));
  assert.ok(labelsOf(d, 'R05').includes('Missing'));
  assert.ok(labelsOf(d, 'R10').includes('Standalone'));
  assert.ok(d.issues.find((i) => i.rule === 'R02').severity === 'error');
});

test('깨끗한 입력에는 error가 없다 (오탐 방지)', async () => {
  const csv = 'id,label,parent,definition\nA,동물,,생물\nB,포유류,A,젖먹이\nC,조류,A,날개\nD,고래,B,바다\n';
  const { d } = await run([{ name: 'ok.csv', text: csv, kind: 'csv' }]);
  assert.strictEqual(d.issues.filter((i) => i.severity === 'error').length, 0);
});

test('CSV 목록형: 순환·중복 식별자·미선언 부모', async () => {
  const csv = 'id,label,parent\nA,가,B\nB,나,A\nA,다,\nC,라,Z\n';
  const { rules } = await run([{ name: 'x.csv', text: csv, kind: 'csv' }]);
  assert.ok(rules.has('R02') && rules.has('R04') && rules.has('R05'));
});

test('CSV 경로형(NCS 대/중/소분류): 빈 셀은 위 행을 이어받는다', async () => {
  const { g } = await run([{ file: S('ncs.csv') }]);
  const e = g.edges.find((x) => x.from === '사업계획서작성');
  assert.ok(e && e.to === '사업기획');
  assert.ok(g.nodes.get('사업환경분석').definition.includes('분석'));
});

test('CSV 삼중항 및 관계명 매핑(역방향 포함)', async () => {
  const csv = '주어,관계,목적어\n엔진,일부,자동차\n자동차,구성,바퀴\n기획,선행,실행\n';
  const { g } = await run([{ name: 't.csv', text: csv, kind: 'csv' }]);
  const rels = g.edges.map((e) => `${e.from}>${e.to}:${e.rel}`);
  assert.ok(rels.includes('엔진>자동차:partOf'));
  assert.ok(rels.includes('바퀴>자동차:partOf')); // "구성"은 역방향
  assert.ok(g.edges.some((e) => e.rel === 'related' && e.name === '선행'));
});

test('RDF/XML(OWL) 입력', async () => {
  const xml = `<?xml version="1.0"?><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:owl="http://www.w3.org/2002/07/owl#" xmlns:rdfs="http://www.w3.org/2000/01/rdf-schema#" xml:base="http://ex.org/o">
  <owl:Class rdf:about="http://ex.org/o#A"><rdfs:label>가</rdfs:label></owl:Class>
  <owl:Class rdf:about="http://ex.org/o#B"><rdfs:label xml:lang="ko">나</rdfs:label><rdfs:subClassOf rdf:resource="http://ex.org/o#A"/><rdfs:comment>설명</rdfs:comment></owl:Class>
  <owl:Class rdf:about="http://ex.org/o#C"><rdfs:subClassOf><owl:Restriction><owl:onProperty rdf:resource="http://ex.org/o#p"/></owl:Restriction></rdfs:subClassOf></owl:Class></rdf:RDF>`;
  const { g } = await run([{ name: 'a.owl', text: xml }]);
  assert.strictEqual(g.nodes.get('http://ex.org/o#B').label, '나');
  assert.ok(g.edges.some((e) => e.rel === 'subClassOf' && e.to === 'http://ex.org/o#A'));
  assert.strictEqual(g.nodes.get('http://ex.org/o#B').definition, '설명');
});

test('JSON: 트리형과 nodes/edges형', async () => {
  const tree = JSON.stringify({ name: '루트', children: [{ name: '가', children: [{ name: '가1' }] }, { name: '나' }] });
  const a = await run([{ name: 't.json', text: tree }]);
  assert.ok(a.g.edges.some((e) => e.from === '가1' && e.to === '가'));
  const graph = JSON.stringify({ nodes: [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], edges: [{ from: 'x', to: 'y', rel: 'isa' }] });
  const b = await run([{ name: 'g.json', text: graph }]);
  assert.ok(b.g.edges.some((e) => e.rel === 'subClassOf'));
});

test('XLSX: 여러 시트, 병합 셀 값', async () => {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('용어');
  ws.addRow(['id', 'label', 'parent', 'definition']);
  ws.addRow(['1', '동물', '', '생물']);
  ws.addRow(['2', '고양이', '동물', '']);
  const tmp = path.join(os.tmpdir(), `t-${process.pid}.xlsx`);
  await wb.xlsx.writeFile(tmp);
  const { g } = await run([{ file: tmp }]);
  fs.unlinkSync(tmp);
  assert.ok(g.edges.some((e) => e.from === '2' && e.to === '1'));
  assert.ok(g.sources[0].kind === 'xlsx');
});

test('DOCX: 제목/목록 수준이 계층으로 변환된다', async () => {
  const JSZip = require('jszip');
  const z = new JSZip();
  const p = (t, extra = '') => `<w:p><w:pPr>${extra}</w:pPr><w:r><w:t>${t}</w:t></w:r></w:p>`;
  z.file('word/document.xml', `<w:document><w:body>${p('직무', '<w:pStyle w:val="Heading2"/>')}${p('사무직', '<w:numPr><w:ilvl w:val="0"/></w:numPr>')}${p('회계', '<w:numPr><w:ilvl w:val="1"/></w:numPr>')}</w:body></w:document>`);
  const buf = await z.generateAsync({ type: 'nodebuffer' });
  const tmp = path.join(os.tmpdir(), `t-${process.pid}.docx`);
  fs.writeFileSync(tmp, buf);
  const { g } = await run([{ file: tmp }]);
  fs.unlinkSync(tmp);
  assert.ok(g.edges.some((e) => e.from === '회계' && e.to === '사무직'));
  assert.ok(g.edges.some((e) => e.from === '사무직' && e.to === '직무'));
});

test('자연어 패턴: 한국어/영어', () => {
  const t = (s) => matchSentence(s)?.facts;
  assert.deepStrictEqual(t('고양이는 동물의 일종이다'), [{ t: 'subClassOf', a: '고양이', b: '동물' }]);
  assert.deepStrictEqual(t('자동차는 엔진, 바퀴, 핸들로 구성된다').map((f) => f.a), ['엔진', '바퀴', '핸들']);
  assert.strictEqual(t('차와 자동차는 동의어이다')[0].t, 'equivalent');
  assert.strictEqual(t('A cat is a kind of animal')[0].b, 'animal');
  assert.strictEqual(t('오늘 날씨가 좋다'), undefined);
  assert.strictEqual(matchSentence('고양이는 동물의 종류별 특성을 분석한다'), null); // 끝맺음 없는 오탐 방지
});

test('자연어 유래 error는 warn으로 강등되고 NL 추정으로 표시된다', async () => {
  const { d } = await run([{ name: 'n.txt', kind: 'text', text: '개는 동물의 일종이다.\n동물은 개의 일종이다.' }]);
  const cyc = d.issues.find((i) => i.rule === 'R02');
  assert.ok(cyc && cyc.severity === 'warn' && cyc.basis === 'nl');
});

test('파일 하나가 깨져도 나머지는 진단된다', async () => {
  const { g, d } = await run([{ name: 'bad.ttl', text: '@prefix : <x#> . :a nope:b :c .' }, { name: 'ok.csv', kind: 'csv', text: 'id,label,parent\nA,가,\nB,나,A\n' }]);
  assert.ok(g.warnings.some((w) => w.includes('bad.ttl')));
  assert.ok(g.nodes.has('B'));
  assert.ok(d.metrics.nodes >= 2);
});

test('준비도: 설문이 없으면 한계를 명시하고, 있으면 반영한다', async () => {
  const { g, d } = await run([{ file: S('flawed.ttl') }]);
  const a = assess(g, d, cfg, null);
  assert.ok(a.limits.some((l) => l.includes('조직 준비도')));
  const b = assess(g, d, cfg, { questions: [{ dimension: '거버넌스', score: 1 }, { dimension: '활용', score: 1 }] });
  assert.ok(b.survey && b.overall < a.overall);
  assert.ok(a.level >= 1 && a.level <= 5);
});

test('CLI: 빈 입력은 종료코드 2, --fail-on은 error 시 1', () => {
  const { spawnSync } = require('child_process');
  const bin = path.join(__dirname, '..', 'bin', 'diagnose.js');
  const out = path.join(os.tmpdir(), `rep-${process.pid}`);
  assert.strictEqual(spawnSync('node', [bin]).status, 2);
  const r = spawnSync('node', [bin, S('flawed.ttl'), '--out', out, '--fail-on', 'error']);
  assert.strictEqual(r.status, 1);
  assert.ok(fs.readFileSync(out + '.html', 'utf8').includes('온톨로지 진단 보고서'));
  for (const e of ['.html', '.json', '.md']) fs.unlinkSync(out + e);
});

test('HTML 보고서는 입력 값을 이스케이프한다', async () => {
  const { toHtml, summarize } = require('../src/report');
  const { g, d } = await run([{ name: 'x.csv', kind: 'csv', text: 'id,label,parent\nA,<script>alert(1)</script>,\n' }]);
  const html = toHtml(summarize(g, d, assess(g, d, cfg, null)));
  assert.ok(!html.includes('<script>alert(1)'));
});
