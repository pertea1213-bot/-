'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { load, check } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { basisClass, chainCap } = require('../src/onto/evidence');
const { loadDomain } = require('../src/onto/seed');
const M = load();
const FX = path.join(__dirname, 'fixtures', 'onto');

const obs = { source: 'R01 3행', confirmedBy: '담당자A', confirmedAt: '2026-01-05' };
const N = (id, type, extra = {}) => ({ id, type, name: id, status: 'OBSERVED', ...obs, ...extra });
const E = (id, rel, from, to, extra = {}) => ({ id, rel, from, to, scope: '전체', status: 'OBSERVED', evidence: ['R01'], ...extra });

test('상위 모델: 자체 일관성, 유형·관계·제약 수', () => {
  assert.strictEqual(M.types.length, 12);
  assert.ok(M.relations.length >= 17);
  assert.throws(() => check({ types: [{ id: 'a' }], relations: [{ id: 'r', domain: ['a'], range: ['zz'] }], constraints: [] }), /정의되지 않았습니다/);
  assert.throws(() => check({ types: [{ id: 'a' }, { id: 'a' }], relations: [], constraints: [] }), /중복/);
});

test('증거상태: 관측은 출처·확인자·확인일이 없으면 근거가 될 수 없다', () => {
  assert.strictEqual(basisClass({ status: 'OBSERVED', ...obs }).class, 'fact');
  const b = basisClass({ status: 'OBSERVED', source: 'R01' });
  assert.strictEqual(b.class, 'blocked');
  assert.match(b.reason, /확인자/);
  assert.strictEqual(basisClass({ status: 'PLANNED' }).class, 'blocked');
  assert.strictEqual(basisClass({ status: 'SIMULATED' }).class, 'blocked');
  assert.strictEqual(basisClass({ status: 'ASSUMED' }).class, 'scenario');
  assert.strictEqual(basisClass({ status: 'APPROVED', approver: 'X' }).class, 'blocked');
  assert.strictEqual(basisClass({ status: 'APPROVED', approver: 'X', scope: 'P1' }).class, 'fact');
  assert.strictEqual(basisClass({ status: 'XX' }).class, 'blocked');
});

test('강도 상한: 가장 약한 고리가 정하고, 미확인만 있으면 확정이 아니다', () => {
  assert.deepStrictEqual([chainCap([{ status: 'OBSERVED', ...obs }]).cap, chainCap([{ status: 'OBSERVED', ...obs }]).confirmed], ['강', true]);
  const a = chainCap([{ status: 'OBSERVED', ...obs }, { status: 'UNVERIFIED', label: '설문 응답' }]);
  assert.strictEqual(a.cap, '중'); assert.strictEqual(a.confirmed, false); assert.match(a.reasons[0], /설문 응답/);
  assert.strictEqual(chainCap([{ status: 'OBSERVED', ...obs }, { status: 'PLANNED' }]).cap, '약');
  assert.strictEqual(chainCap([]).confirmed, false);
});

test('검증기: 올바른 그래프는 통과', () => {
  const g = { nodes: [N('J1', 'judgement'), N('R1', 'rule'), N('T1', 'thing')], edges: [E('e1', 'governed_by', 'J1', 'R1'), E('e2', 'targets', 'J1', 'T1')] };
  const r = validate(g, M);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.warnings.length, 0);
});

test('검증기: 기준 없는 판정, 끝점 종류 오류, 범위 없는 관계, 없는 노드를 잡는다', () => {
  const g = { nodes: [N('J1', 'judgement'), N('T1', 'thing'), N('R1', 'rule')], edges: [
    E('e1', 'targets', 'J1', 'T1'),
    E('e2', 'governed_by', 'T1', 'J1'),          // 끝점 종류 오류
    E('e3', 'targets', 'J1', 'T1', { scope: '' }), // 범위 없음
    E('e4', 'targets', 'J1', 'ZZ'),              // 없는 노드
  ] };
  const r = validate(g, M);
  assert.ok(!r.ok);
  const codes = r.errors.map((e) => e.code);
  assert.ok(codes.includes('E005') && codes.includes('E006') && codes.includes('E003'));
  assert.ok(r.all.some((v) => v.code === 'C-JUDGE-RULE' && v.id === 'J1'), '기준 없는 판정');
});

test('검증기: 관측인데 확인자 없음, 근거 위치 없는 관계, 원표기 없는 연결을 오류로 본다', () => {
  const g = { nodes: [N('A', 'thing', { confirmedBy: '' }), N('B', 'thing')], edges: [
    E('e1', 'associated_with', 'A', 'B'),
    E('e2', 'contains', 'A', 'B', { evidence: [] }),
  ] };
  const codes = validate(g, M).errors.map((e) => e.code);
  assert.ok(codes.includes('E010') && codes.includes('E014') && codes.includes('E007'));
});

test('검증기: 미확인·가정 관계는 근거 위치 없이도 들어오되, 관측은 안 된다', () => {
  const g = { nodes: [N('A', 'thing'), N('B', 'thing')], edges: [E('e1', 'contains', 'A', 'B', { status: 'UNVERIFIED', evidence: [] })] };
  assert.ok(validate(g, M).ok);
});

test('검증기: 대체됨은 덮어쓰기 없이 새 노드를 가리켜야 하고, 현행 관계가 옛 노드를 가리키면 오류', () => {
  const old = N('R1', 'rule', { status: 'SUPERSEDED', supersededBy: 'R2' });
  const g = { nodes: [old, N('R2', 'rule'), N('J1', 'judgement')], edges: [E('e1', 'governed_by', 'J1', 'R1')] };
  const r = validate(g, M);
  assert.ok(r.errors.some((e) => e.code === 'E011'));
  const g2 = { nodes: [N('R1', 'rule', { status: 'SUPERSEDED' })], edges: [] };
  assert.ok(validate(g2, M).errors.some((e) => e.code === 'E013'));
  const g3 = { nodes: [N('R1', 'rule', { status: 'SUPERSEDED', supersededBy: 'T9' }), N('T9', 'thing')], edges: [] };
  assert.ok(validate(g3, M).errors.some((e) => e.code === 'E012'));
});

test('검증기: 수행 중인 조치에 범위 있는 승인이 없으면 경고, 보류 결정은 범위 제약 제외', () => {
  const g = { nodes: [N('A1', 'action', { attrs: { state: '진행' } }), N('D1', 'decision', { attrs: { outcome: '보류' } }), N('D2', 'decision', { attrs: { outcome: '승인' } })], edges: [] };
  const w = validate(g, M).warnings;
  assert.ok(w.some((x) => x.code === 'C-ACTION-APPROVAL' && x.id === 'A1'));
  assert.ok(!w.some((x) => x.code === 'C-DECISION-SCOPE' && x.id === 'D1'));
  assert.ok(w.some((x) => x.code === 'C-DECISION-SCOPE' && x.id === 'D2'));
  assert.ok(!validate({ nodes: [N('A2', 'action', { attrs: { state: '계획' } })], edges: [] }, M).warnings.some((x) => x.code === 'C-ACTION-APPROVAL'));
});

test('시드: 작은 사례가 상위 모델에 수용되고 공백이 보고된다', () => {
  const c = loadDomain(FX, M, path.join(FX, 'map.json'));
  assert.ok(c.ok, JSON.stringify(c.problems));
  assert.deepStrictEqual(c.counts, { objects: 3, sourceObjects: 3, relations: 2, sourceRelations: 2 });
  assert.ok(c.gaps.some((g) => g.id === 'T1-OBJ-03' && g.constraint === 'C-JUDGE-RULE'), '기준 관계 없는 판정이 공백으로 보고');
  assert.ok(!c.gaps.some((g) => g.id === 'T1-OBJ-02'), '입고기록은 대상을 가리킴');
});

test('시드: 상위 모델이 허용하지 않는 대응은 수용 실패로 보고', () => {
  const bad = path.join(require('os').tmpdir(), 'onto-bad-map-' + process.pid + '.json');
  fs.writeFileSync(bad, JSON.stringify({ objects: { 'T1-OBJ-01': 'thing', 'T1-OBJ-02': 'record', 'T1-OBJ-03': 'judgement' }, relations: { 'T1-REL-01': { rel: 'governed_by' }, 'T1-REL-02': { rel: 'targets' } } }));
  try {
    const c = loadDomain(FX, M, bad);
    assert.ok(!c.ok);
    assert.match(c.problems[0].message, /허용하지 않습니다/);
    const none = path.join(require('os').tmpdir(), 'onto-none-map-' + process.pid + '.json');
    fs.writeFileSync(none, JSON.stringify({ objects: {}, relations: {} }));
    assert.ok(loadDomain(FX, M, none).problems.some((p) => /대응이 없습니다/.test(p.message)));
    fs.unlinkSync(none);
  } finally { fs.unlinkSync(bad); }
});

test('시드: 실제 FDE v6 패키지가 있으면 35개 객체·36행 관계를 무손실 수용(없으면 건너뜀)', (t) => {
  const dir = process.env.ONTO_FDE_DIR;
  if (!dir || !fs.existsSync(path.join(dir, 'Current_Objects_v6.csv'))) return t.skip('ONTO_FDE_DIR 미설정');
  const c = loadDomain(dir, M);
  assert.ok(c.ok, JSON.stringify(c.problems));
  assert.strictEqual(c.counts.objects, 35);
  assert.strictEqual(c.counts.sourceRelations, 36);
});
