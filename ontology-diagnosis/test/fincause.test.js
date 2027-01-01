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
  assert.strictEqual(kb.causes.length, 12);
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

test('새 비율(당좌비율·총자산순이익률·자기자본순이익률)이 계산되고 원인 후보로 이어진다', async () => {
  const { compute } = require('../src/finance/ratios');
  const v = (cur, prior = null) => ({ cur, prior });
  const r = compute({ 유동자산: v(60), 재고자산: v(20), 유동부채: v(40), 당기순이익: v(-2), 자산총계: v(100, 80), 자본총계: v(40, 40) }, 'avg');
  const by = Object.fromEntries(r.map((x) => [x.name, x]));
  assert.strictEqual(by.당좌비율.value, 100);
  assert.strictEqual(by.총자산순이익률.value, -2.22);
  assert.strictEqual(by.자기자본순이익률.value, -5);
  const kb = await loadKbFile(KB);
  const top = rank(kb, fromFinance(rep([R('당좌비율', 60, '미흡'), R('총자산순이익률', -2, '미흡'), R('자기자본순이익률', -5, '미흡')])), {}).top.map((h) => h.causeId);
  for (const id of ['FR-05', 'FR-06']) assert.ok(top.includes(id), id);
  assert.ok(!top.includes('FR-03'), '총자산순이익률만으로 자산 활용 비효율을 끌어오면 안 됨(회전율이 양호할 수 있음)');
});

test('기준표에 들어 있는 모든 지표는 도구가 계산하는 비율이며 주의·미흡일 때 가설 문구가 있다(누락 시 실행 중 오류)', async () => {
  const { DEFS } = require('../src/finance/ratios');
  const { loadBenchmark, compare } = require('../src/finance/benchmark');
  const bench = await loadBenchmark(path.join(__dirname, '..', 'benchmarks', 'bok-2025.csv'));
  const names = new Set(DEFS.map((d) => d.name));
  const unused = [...new Set(bench.map((b) => b.metric))].filter((m) => !names.has(m));
  assert.deepStrictEqual(unused, [], '계산하지 않는 지표가 기준표에 남아 있음');
  const rows = DEFS.map((d) => ({ name: d.name, value: d.better === 'high' ? -1000 : 100000, unit: d.unit, better: d.better, formula: '', basis: '기말' }));
  const sel = bench.filter((b) => b.industry === '전산업' && b.size === '종합' && Number.isFinite(b.value));
  assert.doesNotThrow(() => compare(rows, sel));
});

// ───── 손익 증감 분해 ─────
const { decompose } = require('../src/finance/decompose');
const ln = (sheet, rows) => rows.map(([label, cur, prior, roman], i) => ({ label, key: label.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''), roman: !!roman, cur, prior, sheet, order: i }));
const IS_ = ln('is', [['매출액', 1000, 1200, 1], ['매출원가', 900, 1000, 1], ['매출총이익', 100, 200, 1], ['판매비와관리비', 70, 40, 1], ['급여', 30, 30], ['차량유지비', 30, 2], ['복리후생비', 10, 8], ['영업이익', 30, 160, 1], ['영업외수익', 5, 1, 1], ['영업외비용', 15, 10, 1], ['법인세등', 2, 15, 1], ['당기순이익', 18, 136, 1]]);
const BS_ = ln('bs', [['현금및현금성자산', 10, 100], ['유동부채', 100, 400, 1], ['자산총계', 1000, 900, 1], ['장기차입금', 300, 100]]);

test('증감 분해: 영업이익 변화가 규모·마진·판관비로 나뉘고 합이 보고값과 일치', () => {
  const d = decompose([...IS_, ...BS_]);
  assert.ok(d.available);
  const sum = d.operating.bridge.reduce((a, b) => a + b.delta, 0);
  assert.strictEqual(d.operating.delta, -130);
  assert.ok(Math.abs(sum - -130) <= 1, `합계 ${sum}`);
  assert.strictEqual(d.operating.bridge[2].delta, -30, '판관비 +30 → 영업이익 −30');
  assert.ok(!d.warnings.some((w) => /다릅니다/.test(w)));
});

test('증감 분해: 순이익 단계 합계 일치, 판관비 항목은 변동 큰 순과 기여도', () => {
  const d = decompose([...IS_, ...BS_]);
  assert.strictEqual(d.net.unexplained, 0);
  assert.strictEqual(d.sgaItems[0].label, '차량유지비');
  assert.strictEqual(d.sgaItems[0].delta, 28);
  assert.strictEqual(d.sgaItems[0].shareOfSgaChangePct, 93.3);
  assert.ok(!d.sgaItems.some((x) => x.label === '판매비와관리비' || x.label === '영업이익'), '합계·손익 행은 항목에서 제외');
});

test('증감 분해: 현금 급감·유동부채 급감·큰 변동 계정 경고', () => {
  const d = decompose([...IS_, ...BS_]);
  const f = d.balance.flags.join(' ');
  assert.ok(f.includes('현금성 자산이 90% 감소') && f.includes('유동부채의 10%') && f.includes('유동부채가 75% 감소'));
  assert.ok(d.balance.bigMovers.some((x) => x.label === '장기차입금'));
});

test('증감 분해: 전기 금액이 없거나 손익계산서가 없으면 하지 않고 이유를 알린다', () => {
  assert.strictEqual(decompose(BS_).available, false);
  const noPrior = IS_.map((l) => ({ ...l, prior: null }));
  assert.strictEqual(decompose(noPrior).available, false);
  assert.ok(decompose(noPrior).warnings.length);
});

test('증감 분해: 분해 합계가 보고 영업이익과 다르면 경고(인식 오류를 숨기지 않음)', () => {
  const bad = IS_.map((l) => (l.label === '판매비와관리비' ? { ...l, cur: 50 } : l));
  assert.ok(decompose([...bad, ...BS_]).warnings.some((w) => /다릅니다/.test(w)));
});

test('증감 분해 패턴이 원인 후보로 이어진다: 판관비 주도 하락 → FR-12, 현금 급감 → FR-05', () => {
  const { fromFinance } = require('../src/diagnosis/signals');
  const { rank } = require('../src/diagnosis/match');
  const kb = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json'), 'utf8'));
  const IS2 = ln('is', [['매출액', 1000, 1000, 1], ['매출원가', 900, 900, 1], ['매출총이익', 100, 100, 1], ['판매비와관리비', 90, 40, 1], ['차량유지비', 60, 10], ['영업이익', 10, 60, 1], ['당기순이익', 10, 60, 1]]);
  const dc = decompose([...IS2, ...BS_]);
  const sig = fromFinance({ blocked: false, ratios: [], debt: null, decomposition: dc });
  const names = sig.map((s) => s.name);
  assert.ok(names.includes('sga-driven-decline') && names.includes('cash-squeeze'));
  const ids = rank(kb, sig, { topN: 12 }).top.map((x) => x.causeId);
  assert.ok(ids.includes('FR-12') && ids.includes('FR-05'));
  const bad = IS2.map((l) => (l.label === '판매비와관리비' ? { ...l, cur: 50 } : l));
  assert.ok(!fromFinance({ blocked: false, ratios: [], debt: null, decomposition: decompose([...bad, ...BS_]) }).some((s) => s.name === 'sga-driven-decline'), '분해가 안 맞으면 신호를 내지 않음');
});
