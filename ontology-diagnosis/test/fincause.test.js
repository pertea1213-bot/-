'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { loadKbFile } = require('../src/diagnosis/kb');
const { exportKb, importKb } = require('../src/diagnosis/kbxlsx');
const { fromFinance } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');

const KB = path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json');
const R = (name, value, status, bv = 100, unit = '%') => ({ name, value, unit, status, rel: -20, benchmark: { value: bv } });
const rep = (ratios) => ({ blocked: false, ratios });

test('재무 KB는 검증을 통과하고 모든 원인에 출처·개선 방향·확인 질문이 있다', async () => {
  const kb = await loadKbFile(KB);
  assert.strictEqual(kb.causes.length, 10);
  for (const c of kb.causes) { assert.ok(c.source && c.directions.length >= 2 && c.confirm.length >= 3, c.id); assert.deepStrictEqual(c.problemTypes, ['재무']); }
});

test('주의·미흡 비율만 신호가 되고 유리·유사는 신호를 만들지 않는다', () => {
  const s = fromFinance(rep([R('부채비율', 150, '주의'), R('유동비율', 120, '유사'), R('매출채권회전율', 5, '미흡', 8, '회'), R('총자산회전율', 2, '유리')]));
  assert.deepStrictEqual(s.filter((x) => x.type === 'ratio').map((x) => x.metric).sort(), ['매출채권회전율', '부채비율']);
  assert.ok(s.find((x) => x.metric === '매출채권회전율').weight > s.find((x) => x.metric === '부채비율').weight);
});

test('입력 검증 오류(blocked)면 신호를 만들지 않는다', () => {
  assert.deepStrictEqual(fromFinance({ blocked: true, ratios: [R('부채비율', 150, '미흡')] }), []);
});

test('복합 패턴: 영업이익 흑자·순이익 적자, 성장 대비 이익 부진, 자본잠식', () => {
  const a = fromFinance(rep([R('매출액영업이익률', 5, '유사'), R('매출액순이익률', -1, '유사'), R('매출액증가율', 9, '유리')]));
  assert.ok(a.some((x) => x.name === 'profit-gap') && a.some((x) => x.name === 'growth-without-profit'));
  const b = fromFinance(rep([R('매출액영업이익률', 8, '유리'), R('매출액순이익률', 6, '유리'), R('매출액증가율', 9, '유리')]));
  assert.strictEqual(b.length, 0, '이익이 좋으면 성장-이익 패턴이 없어야 함');
  const c = fromFinance(rep([R('자기자본비율', -5, '미흡')]));
  assert.ok(c.some((x) => x.name === 'capital-erosion'));
  assert.ok(c.find((x) => x.name === 'capital-erosion').note.includes('전문가'));
});

test('비율 하나만으로는 "강"이 나오지 않고, 확인 질문에 "예"로 답하면 오른다(자본잠식은 사실이므로 예외)', async () => {
  const kb = await loadKbFile(KB);
  const sig = fromFinance(rep([R('매출채권회전율', 5, '미흡', 8, '회')]));
  const base = rank(kb, sig, {}).top.find((h) => h.causeId === 'FR-01');
  assert.ok(base && base.strength !== '강');
  const yes = { 'FR-01': { q1: 'yes', q3: 'yes', q4: 'yes' } };
  const asked = rank(kb, sig, { answers: yes }).top.find((h) => h.causeId === 'FR-01');
  assert.ok(asked.score > base.score);
  assert.strictEqual(asked.strength, '강', '근거 비율 + 확인 질문 3개 긍정이면 강');
});

test('무관한 비율은 무관한 원인을 끌어오지 않는다', async () => {
  const kb = await loadKbFile(KB);
  const top = rank(kb, fromFinance(rep([R('부채비율', 150, '주의')])), {}).top;
  assert.ok(top.every((h) => ['FR-04'].includes(h.causeId)), top.map((h) => h.causeId).join());
});

test('재무 KB 엑셀 왕복(ratio·pattern 트리거 포함)이 동일하다', async () => {
  const kb = await loadKbFile(KB);
  const f = path.join(os.tmpdir(), `fin-kb-${process.pid}.xlsx`);
  await exportKb(kb, f);
  const back = await loadKbFile(f);
  fs.rmSync(f, { force: true });
  assert.deepStrictEqual(back.causes.map((c) => c.triggers), kb.causes.map((c) => c.triggers));
  assert.deepStrictEqual(back.causes.map((c) => c.problemTypes), kb.causes.map((c) => c.problemTypes));
});
