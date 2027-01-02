'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { load } = require('../src/onto/model');
const { diagnose, toMarkdown, loadStandard } = require('../src/onto/diagnose');
const M = load();
const STD = loadStandard('standard-quality-action.draft.json');
const obs = { source: 'R1', confirmedBy: '담당자', confirmedAt: '2026-01-05' };
const N = (id, type, extra = {}) => ({ id, type, name: id, status: 'OBSERVED', ...obs, ...extra });
const E = (id, rel, from, to, extra = {}) => ({ id, rel, from, to, scope: '전체', status: 'OBSERVED', evidence: ['R1'], confirmedBy: '담당자', confirmedAt: '2026-01-05', ...extra });
const appr = { approver: '책임자', scope: 'P1~P2' };

// 가상 사례
const base = () => ({
  nodes: [
    N('U1', 'thing'), N('U2', 'thing'), N('U3', 'thing'),
    N('A1', 'action', { attrs: { state: '진행' } }),
    N('D1', 'decision', { status: 'APPROVED', ...appr, scopeIds: ['U1', 'U2'] }),
    N('J1', 'judgement'), N('Q1', 'rule'),
  ],
  edges: [
    E('e1', 'targets', 'A1', 'U1'), E('e2', 'targets', 'A1', 'U3'),
    E('e3', 'permits_within_scope', 'D1', 'A1', { status: 'APPROVED', approver: '책임자', scope: 'P1~P2' }),
    E('e4', 'targets', 'J1', 'U1'),
  ],
});

test('패턴: 승인 범위 밖 대상에 적용된 조치를 위치와 함께 잡는다', () => {
  const r = diagnose(base(), M, { standards: [STD] });
  const f = r.findings.filter((x) => x.code === 'P-ACTION-OUTSIDE-SCOPE');
  assert.strictEqual(f.length, 1);
  assert.match(f[0].location, /A1 →\(대상\) U3/);
  assert.strictEqual(f[0].strength, '강', '근거가 모두 관측·승인이면 상한이 강');
  assert.strictEqual(f[0].confirmed, true);
  assert.ok(f[0].counter && f[0].confirm.length);
});

test('표준 격차·정합성 위반: 기준 없는 판정은 잡히되 부재 자체가 미확인이라 확정이 아니다', () => {
  const r = diagnose(base(), M, { standards: [STD] });
  const gap = r.findings.find((x) => x.code === 'STD-QA-ACTION:R1' && /J1/.test(x.title));
  assert.ok(gap);
  assert.strictEqual(gap.confirmed, false);
  assert.strictEqual(gap.strength, '중');
  assert.match(gap.absent, /부재|없음/);
  assert.ok(!r.findings.some((x) => x.code === 'C-JUDGE-RULE' && /J1/.test(x.location)), '표준 격차와 중복되어 제약 위반은 숨김');
});

test('미확인 입력: 판정이 확인되지 않은 기록을 입력으로 쓰면 상한이 중이고 확정이 아니다', () => {
  const g = base();
  g.nodes.push({ id: 'REC', type: 'record', name: 'REC', status: 'UNVERIFIED' });
  g.edges.push(E('e5', 'uses_input', 'J1', 'REC'));
  const f = diagnose(g, M).findings.find((x) => x.code === 'P-JUDGE-UNCONFIRMED-INPUT');
  assert.ok(f);
  assert.strictEqual(f.confirmed, false);
  assert.strictEqual(f.strength, '중');
  assert.match(f.capReasons.join(' '), /미확인/);
});

test('가상시험·계획 근거가 끼면 상한이 약으로 내려간다', () => {
  const g = base();
  g.nodes.push({ id: 'SIM', type: 'record', name: 'SIM', status: 'SIMULATED' });
  g.edges.push(E('e5', 'uses_input', 'J1', 'SIM', { status: 'UNVERIFIED', evidence: [] }));
  // 입력이 SIMULATED → 패턴 감지 + 상한 약
  const f = diagnose(g, M).findings.find((x) => x.code === 'P-JUDGE-UNCONFIRMED-INPUT');
  assert.strictEqual(f.strength, '약');
});

test('패턴: 대체된 기준 버전으로 내린 판정', () => {
  const g = { nodes: [N('J1', 'judgement'), N('Q1', 'rule', { status: 'SUPERSEDED', supersededBy: 'Q2' }), N('Q2', 'rule')], edges: [E('e1', 'governed_by', 'J1', 'Q1')] };
  const r = diagnose(g, M);
  assert.ok(r.findings.some((x) => x.code === 'P-JUDGE-SUPERSEDED-RULE'));
  assert.ok(r.inputErrors.some((e) => e.code === 'E011'), '동시에 현행 관계가 옛 노드를 가리킨다는 입력 오류');
});

test('표준: 검사 판정이 전혀 없으면 격차, 전부 미확인이어도 격차', () => {
  const none = diagnose({ nodes: [N('U1', 'thing')], edges: [] }, M, { standards: [STD] });
  const f = none.findings.find((x) => x.code === 'STD-QA-ACTION:R3');
  assert.ok(f); assert.strictEqual(f.confirmed, false); assert.match(f.absent, /기록이 없는지/);
  const unv = diagnose({ nodes: [{ id: 'J9', type: 'judgement', name: 'J9', status: 'UNVERIFIED' }], edges: [] }, M, { standards: [STD] });
  assert.ok(unv.findings.some((x) => x.code === 'STD-QA-ACTION:R3' && /미확인/.test(x.title)));
});

test('승인 범위가 문장형(목록 없음)이면 범위 밖이라고 단정하지 않는다', () => {
  const g = base(); delete g.nodes.find((n) => n.id === 'D1').scopeIds;
  assert.ok(!diagnose(g, M).findings.some((x) => x.code === 'P-ACTION-OUTSIDE-SCOPE'));
});

test('형식 오류는 입력 오류로 분리되고 가설로 섞이지 않는다', () => {
  const g = base(); g.edges.push(E('bad', 'targets', 'J1', 'ZZ'));
  const r = diagnose(g, M);
  assert.ok(r.inputErrors.some((e) => e.code === 'E003'));
  assert.ok(!r.findings.some((f) => f.code === 'E003'));
});

test('보고서: 확정 아님 표기, 근거 사슬, 확인 질문이 출력되고 발견이 없어도 "문제 없음"이라 쓰지 않는다', () => {
  const md = toMarkdown(diagnose(base(), M, { standards: [STD] }));
  assert.match(md, /확정 아님/); assert.match(md, /근거 사슬/); assert.match(md, /확인 질문/);
  const empty = toMarkdown({ inputErrors: [], findings: [], validation: {} });
  assert.match(empty, /문제 없음"으로 읽지 마세요/);
});

test('같은 대상의 같은 관계 부재는 제약 위반과 표준 격차로 중복 보고하지 않는다', () => {
  const r = diagnose(base(), M, { standards: [STD] });
  const dup = r.findings.filter((f) => /J1/.test(f.location + f.title) && (f.code === 'C-JUDGE-RULE' || f.code === 'STD-QA-ACTION:R1'));
  assert.strictEqual(dup.length, 1);
  assert.strictEqual(dup[0].kind, '표준 격차');
  // 표준이 없으면 제약 위반은 그대로 남는다
  assert.ok(diagnose(base(), M).findings.some((f) => f.code === 'C-JUDGE-RULE'));
});
