'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const A = require('../src/assess');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { attachAssessment } = require('../src/onto/assess');
const { confirm } = require('../src/onto/ingest');
const { diagnose } = require('../src/onto/diagnose');
const M = load();
const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));

// 가상 응답: 인사 문항 전부 자체 3점·근거 없음, 컨설턴트 1점
const hr = bank.items.filter((i) => i.area === '인사');
const resp = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
for (const i of hr) { resp.self[i.id] = 3; resp.consultant[i.id] = 1; }
const an = A.analyze(bank, resp);
const g = attachAssessment({ nodes: [], edges: [] }, an, { company: 'A사', file: '가상응답' });

test('설문 그래프: 응답은 미확인 주장이고 영역 점검은 기준(문항은행)을 적용받으며 검증을 통과한다', () => {
  assert.ok(g.nodes.filter((n) => n.type === 'claim').length === hr.length * 2);
  assert.ok(g.nodes.filter((n) => n.type === 'claim').every((n) => n.status === 'UNVERIFIED'));
  const j = g.nodes.find((n) => n.id === 'JDG-A-인사');
  assert.ok(j && j.attrs.noEvidenceCnt >= 3 && j.attrs.selfVsConsultant >= 0.7);
  assert.ok(!g.nodes.some((n) => n.id === 'JDG-A-마케팅'), '응답 없는 영역은 점검을 만들지 않는다');
  const r = validate(g, M);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.warnings.filter((w) => w.code === 'C-JUDGE-RULE').length, 0);
});

test('설문 진단: 근거 없는 고득점·평가자 차이 패턴이 서지만, 전부 미확인이라 중 이하이고 확정이 아니다', () => {
  const f = diagnose(g, M).findings;
  const codes = f.map((x) => x.code);
  assert.ok(codes.includes('S-NO-EVIDENCE') && codes.includes('S-SELF-GENEROUS'), codes.join());
  assert.ok(f.filter((x) => x.code.startsWith('S-')).every((x) => x.strength !== '강' && !x.confirmed));
});

test('설문 진단: 근거를 적고 평가자가 일치하면 해당 패턴이 서지 않는다', () => {
  const r2 = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  for (const i of hr) { r2.self[i.id] = 2; r2.consultant[i.id] = 2; r2.evidence[i.id] = '규정집 제3장'; }
  const f = diagnose(attachAssessment({ nodes: [], edges: [] }, A.analyze(bank, r2), {}), M).findings.map((x) => x.code);
  assert.ok(!f.includes('S-NO-EVIDENCE') && !f.includes('S-SELF-GENEROUS') && !f.includes('S-AREA-LOW'), f.join());
});

test('설문 진단: 영역 점검과 입력 응답을 모두 확정하면 강도 상한이 올라간다', () => {
  const ids = g.nodes.filter((n) => n.id === 'JDG-A-인사' || n.type === 'claim').map((n) => n.id);
  const c = confirm(g, ids, { by: '검토자', at: '2027-01-02', source: '응답표 원본 대조' });
  const before = diagnose(g, M).findings.find((x) => x.code === 'S-SELF-GENEROUS');
  const after = diagnose(c, M).findings.find((x) => x.code === 'S-SELF-GENEROUS');
  assert.ok(before.strength !== '강' && !before.confirmed);
  assert.ok(after && after.strength === '강' && after.confirmed, JSON.stringify(after && after.capReasons));
});

test('설문 주장은 응답표 위치(파일·문항)로 역추적되어 별도 출처 없이 확정할 수 있다', () => {
  const claims = g.nodes.filter((n) => n.type === 'claim').map((n) => n.id);
  assert.ok(claims.every((id) => g.origin[id] && g.origin[id].includes('가상응답')));
  const c = confirm(g, claims, { by: '검토자', at: '2027-01-02' });
  assert.ok(c.nodes.filter((n) => n.type === 'claim').every((n) => n.status === 'OBSERVED'));
});

test('설문×재무 교차 패턴: 영역 2점 이상 응답과 수익성 미흡이 함께 있을 때만 서고, 응답 경고 문구가 붙는다', () => {
  const { attachFinance } = require('../src/onto/finance');
  const { fromStatements } = require('../src/onto/ingest');
  const base = attachFinance(fromStatements({ units: '원', values: {}, lines: [] }, { company: 'A사', file: 'f' }), { benchmark: { industry: '제조업', size: '중소기업', stat: 'mean', years: ['2025'], sources: ['기준표'] }, ratios: [{ name: '매출액영업이익률', value: 1, unit: '%', status: '미흡', rel: -70, formula: 'f', benchmark: { value: 3.5 } }], decomposition: { available: false, warnings: [] } });
  const r2 = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  for (const i of hr) { r2.self[i.id] = 2; r2.consultant[i.id] = 2; r2.evidence[i.id] = '규정집'; }
  const f = diagnose(attachAssessment(base, A.analyze(bank, r2), {}), M).findings;
  const x = f.find((h) => h.code === 'X-HR-HIGH-PROFIT-WEAK');
  assert.ok(x, f.map((h) => h.code).join());
  assert.ok(/제도가 실제로 운영되는지는 별도로/.test(x.cause) && !x.confirmed);
  const low = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  for (const i of hr) { low.self[i.id] = 0; low.consultant[i.id] = 0; }
  assert.ok(!diagnose(attachAssessment(base, A.analyze(bank, low), {}), M).findings.some((h) => h.code === 'X-HR-HIGH-PROFIT-WEAK'));
});
