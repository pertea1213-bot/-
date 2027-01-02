'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { XMLValidator } = require('fast-xml-parser');
const { loadAll } = require('../src/loader');
const { diagnose } = require('../src/rules');
const cfg = require('../src/config');
const { ontologyGraph } = require('../src/viz/ontology');
const { layered } = require('../src/viz/svg');
const { qualityGraph } = require('../src/viz/quality');
const Q = require('../src/quality/defects');
const { readCorpus } = require('../src/loader');

const S = (...p) => path.join(__dirname, '..', 'samples', ...p);
const svgOf = (html) => html.match(/<svg[\s\S]*?<\/svg>/)[0];

test('온톨로지 관계도: 유효한 SVG이고 오류 노드가 빨강으로 표시된다', async () => {
  const g = await loadAll([{ file: S('flawed.ttl') }]);
  const d = diagnose(g, cfg);
  const out = ontologyGraph(g, d.issues);
  assert.strictEqual(XMLValidator.validate(svgOf(out.html)), true);
  assert.ok(out.html.includes('#b3261e'));
  assert.ok(out.nodeCount >= 10 && out.edgeCount >= 10);
  assert.ok(out.html.includes('ContractEmployee'));
});

test('관계도는 결정론적이다 (같은 입력 → 같은 SVG)', async () => {
  const g = await loadAll([{ file: S('flawed.ttl') }]);
  const d = diagnose(g, cfg);
  assert.strictEqual(ontologyGraph(g, d.issues).svg, ontologyGraph(g, d.issues).svg);
});

test('라벨의 특수문자는 이스케이프된다 (SVG 주입 방지)', () => {
  const svg = layered([{ id: 'a', label: '<script>alert(1)</script>', title: '"><img src=x>' }, { id: 'b', label: 'B' }], [{ from: 'a', to: 'b', rel: 'subClassOf', title: '<x>' }]);
  assert.ok(!svg.includes('<script>') && !svg.includes('<img'));
  assert.strictEqual(XMLValidator.validate(svg), true);
});

test('순환 계층도 무한루프 없이 그려진다', () => {
  const svg = layered([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], [{ from: 'a', to: 'b', rel: 'subClassOf' }, { from: 'b', to: 'a', rel: 'subClassOf' }]);
  assert.strictEqual(XMLValidator.validate(svg), true);
});

test('동의 관계 노드는 짝 노드와 같은 행에 놓인다 (긴 선 방지)', () => {
  const nodes = ['부모', '자식', '동의어'].map((x) => ({ id: x, label: x }));
  const svg = layered(nodes, [{ from: '자식', to: '부모', rel: 'subClassOf' }, { from: '동의어', to: '부모', rel: 'equivalent' }]);
  const ys = [...svg.matchAll(/<rect x="[\d.]+" y="([\d.]+)"/g)].map((m) => m[1]);
  assert.strictEqual(new Set(ys).size, 2, '부모/동의어는 같은 행, 자식은 아래 행'); // 행이 3개로 갈라지면 실패
});

test('노드가 많으면 오류·경고 관련 노드와 이웃만 그리고 그 사실을 알린다', async () => {
  const csv = ['id,label,parent'].concat(Array.from({ length: 300 }, (_, i) => `N${i},개념${i},${i ? 'N' + Math.floor((i - 1) / 5) : ''}`)).join('\n') + '\nX,고립,\n';
  const g = await loadAll([{ name: 'big.csv', kind: 'csv', text: csv }]);
  const out = ontologyGraph(g, diagnose(g, cfg).issues, { maxNodes: 50 });
  assert.ok(out.nodeCount <= 50 && out.html.includes('전체 노드'));
});

test('불량 관계도: 열·선이 그려지고 교락 쌍(E2-W3)이 있으며 "딸림" 노드가 점선', async () => {
  const docs = (await readCorpus([{ file: S('quality', 'defects.csv') }])).docs;
  const res = Q.analyze(docs.flatMap((d) => d.tables));
  const g = qualityGraph(res);
  assert.strictEqual(XMLValidator.validate(svgOf(g.html)), true);
  const names = res.graph.dims.map((d) => d.name);
  assert.deepStrictEqual(names, ['공정', '설비', '작업자']);
  const p = res.graph.pairs.find((x) => x.a.value === 'E2' && x.b.value === 'W3');
  assert.ok(p && p.rate > 0.04);
  const p1 = res.graph.dims[0].nodes.find((n) => n.value === 'P1');
  assert.strictEqual(p1.status, 'hot');
  assert.strictEqual(p1.explained, true);
  assert.ok(g.html.includes('상관을 보여줄 뿐'));
});

test('분석 불가(분모 없음)면 관계도를 그리지 않는다', async () => {
  const docs = (await readCorpus([{ name: 'n.csv', kind: 'csv', text: '설비,불량수량\nE1,3\nE2,9\nE3,1\n' }])).docs;
  const res = Q.analyze(docs.flatMap((d) => d.tables));
  assert.strictEqual(qualityGraph(res).html, '');
  assert.ok(Q.toHtml(res).includes('분모'));
});

test('CLI가 관계도가 들어간 HTML을 쓴다', () => {
  const { spawnSync } = require('child_process');
  const os = require('os'), fs = require('fs');
  const bin = (n) => path.join(__dirname, '..', 'bin', n);
  const tmp = path.join(os.tmpdir(), `viz-${process.pid}`);
  assert.strictEqual(spawnSync('node', [bin('quality.js'), S('quality', 'defects.csv'), '--out', tmp + 'q']).status, 0);
  assert.strictEqual(spawnSync('node', [bin('diagnose.js'), S('flawed.ttl'), '--out', tmp + 'd']).status, 0);
  assert.ok(fs.readFileSync(tmp + 'q.html', 'utf8').includes('<svg'));
  assert.ok(fs.readFileSync(tmp + 'd.html', 'utf8').includes('<h2>관계도</h2>'));
  for (const s of ['q', 'd']) for (const e of ['.html', '.json', '.md']) fs.rmSync(tmp + s + e, { force: true });
});
