'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ExcelJS = require('exceljs');
const { readCorpus } = require('../src/loader');
const A = require('../src/assess');
const R = require('../src/assess/report');

const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));
const resp = (self, cons, evidence = {}) => ({ self, consultant: cons, evidence, warnings: [], found: 1 });
const all = (v) => Object.fromEntries(bank.items.map((i) => [i.id, v]));

test('문항 은행: 120문항 이상, 영역 5개, 모든 문항에 하위 영역·질문·개선 방향, ID 중복 없음', () => {
  assert.ok(bank.items.length >= 120);
  assert.strictEqual(new Set(bank.items.map((i) => i.id)).size, bank.items.length);
  for (const a of bank.areas) assert.ok(new Set(bank.items.filter((i) => i.area === a).map((i) => i.sub)).size >= 5, `${a}: 하위 영역 5개 이상`);
  assert.deepStrictEqual(bank.areas, ['인사', '마케팅', '생산', '품질', '재무']);
  for (const i of bank.items) { assert.ok(i.question && i.action && i.sub, i.id); assert.ok(bank.areas.includes(i.area), i.id); }
});

test('자체 3 vs 컨설턴트 1은 인식 차이로 표시하고, 1점 차이는 경고로 세지 않는다', () => {
  const r = A.analyze(bank, resp({ HR01: 3, HR02: 2 }, { HR01: 1, HR02: 1 }, { HR01: 'x', HR02: 'y' }));
  assert.ok(r.flagged.some((f) => f.id === 'HR01' && f.flags.some((x) => x.type === 'gap' && x.text.includes('더 후함'))));
  assert.ok(!r.flagged.some((f) => f.id === 'HR02'));
});

test('2점 이상인데 근거가 없으면 표시', () => {
  const r = A.analyze(bank, resp({ HR01: 2, HR02: 2 }, {}, { HR01: '평가표.xlsx' }));
  assert.ok(!r.flagged.some((f) => f.id === 'HR01'));
  assert.ok(r.flagged.some((f) => f.id === 'HR02' && f.flags[0].type === 'evidence'));
});

test('미응답은 0점이 아니다: 응답이 60% 미만인 영역은 종합을 내지 않는다', () => {
  const r = A.analyze(bank, resp({ HR01: 0, HR02: 0, HR03: 0 }, {}));
  const hr = r.areas.find((a) => a.area === '인사');
  assert.strictEqual(hr.score, null);
  assert.strictEqual(hr.band, '응답 부족');
  assert.ok(r.unanswered.includes('HR04'));
  const full = A.analyze(bank, resp(all(2), {}));
  assert.strictEqual(full.areas.find((a) => a.area === '인사').score, 2);
});

test('두 평가자가 모두 답하면 평균, 한쪽만 답하면 그 값', () => {
  const r = A.analyze(bank, resp({ HR01: 3, HR02: 3 }, { HR01: 1 }));
  assert.strictEqual(r.rows.find((x) => x.id === 'HR01').basis, 2);
  assert.strictEqual(r.rows.find((x) => x.id === 'HR02').basis, 3);
});

test('문서 점검·재무 데이터와 어긋나면 표시', () => {
  const gap = { results: [{ req: { id: 'HR01' }, status: '불일치' }, { req: { id: 'QA02' }, status: '미확인' }] };
  const finance = { blocked: false, ratios: [{ name: '매출액영업이익률', value: 1, unit: '%', status: '미흡', benchmark: { value: 3.5 } }] };
  const r = A.analyze(bank, resp({ HR01: 2, QA02: 3, FN03: 2 }, {}, { HR01: 'a', QA02: 'b', FN03: 'c' }), { gap, finance });
  const t = (id) => r.flagged.find((f) => f.id === id).flags.map((x) => x.type);
  assert.ok(t('HR01').includes('doc'));
  assert.ok(t('QA02').includes('doc'));
  assert.ok(t('FN03').includes('data'));
  assert.strictEqual(r.finance.score, 0);
});

test('우선 개선 항목: 종합 1.5 이하, 필수가 권장보다 먼저', () => {
  const r = A.analyze(bank, resp({ MK03: 0, HR07: 1, HR01: 3 }, {}));
  assert.deepStrictEqual(r.weak.map((w) => w.id), ['HR07', 'MK03']);
});

test('점수 파싱: 0~3 정수만, 그 밖은 미응답으로 처리', () => {
  assert.strictEqual(A.parseScore('2').v, 2);
  assert.strictEqual(A.parseScore('').v, null);
  assert.strictEqual(A.parseScore('5').bad, '5');
  assert.strictEqual(A.parseScore('2.5').bad, '2.5');
  assert.strictEqual(A.parseScore('abc').bad, 'abc');
});

test('양식 생성 → 채움 → 읽기 왕복, 점수 열 하나뿐이면 평가자 지정', async () => {
  const f = path.join(os.tmpdir(), `as-${process.pid}.xlsx`);
  await R.writeTemplate(bank, f, { withConsultant: false });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  const ws = wb.getWorksheet('진단문항'); ws.getCell('E2').value = 2; ws.getCell('F2').value = '규정집'; ws.getCell('E3').value = 7;
  await wb.xlsx.writeFile(f);
  const c = await readCorpus([{ file: f }]);
  fs.rmSync(f, { force: true });
  const r = A.readResponses(c.docs.flatMap((d) => d.tables), bank.items, 'consultant');
  assert.strictEqual(r.consultant.HR01, 2);
  assert.strictEqual(r.evidence.HR01, '규정집');
  assert.strictEqual(r.consultant.HR02, undefined);
  assert.ok(r.warnings.some((w) => w.includes('HR02')));
  assert.ok(!r.consultant.HR02 && !r.self.HR01, '작성법 시트와 다른 평가자 칸에 섞이지 않음');
});

test('보고서에 한계 고지와 확인 항목이 들어간다', () => {
  const r = A.analyze(bank, resp({ HR01: 3 }, { HR01: 1 }));
  assert.ok(R.toMarkdown(r).includes('통계 측정값이 아닙니다'));
  assert.ok(R.toHtml(r).includes('평가자 인식 차이'));
});

test('응답이 없는 하위 영역은 "미진단"으로 드러나고 종합 점수가 높게 보일 수 있다는 경고가 붙는다', () => {
  const subOf = (id) => bank.items.find((i) => i.id === id).sub;
  const hr = bank.items.filter((i) => i.area === '인사');
  const answered = Object.fromEntries(hr.filter((i) => i.sub === '평가').map((i) => [i.id, 3]));
  const r = A.analyze(bank, resp(answered, {}));
  const a = r.areas.find((x) => x.area === '인사');
  assert.ok(a.uncovered.includes('채용') && !a.uncovered.includes('평가'));
  assert.ok(subOf('HR01') === '평가');
  assert.ok(R.toMarkdown(r).includes('미진단'));
  assert.ok(R.toMarkdown(r).includes('종합에 반영되지 않았습니다'));
});

// ───── 온톨로지 엔진 연결(품질 영역) ─────
const { rank } = require('../src/diagnosis/match');
const { fromAssess } = require('../src/diagnosis/signals');
const { loadKb, validate: validateKb0 } = require('../src/diagnosis/kb');
const validateKb = (kbs) => validateKb0({ name: 'm', version: 'd', causes: kbs.flatMap((k) => k.causes) });
const DR = require('../src/diagnosis/report');
const qkb = loadKb(path.join(__dirname, '..', 'knowledge', 'quality-assess-causes.draft.json'));
const dkb = loadKb(path.join(__dirname, '..', 'knowledge', 'defect-causes.draft.json'));
const QIDS = bank.items.filter((i) => i.area === '품질').map((i) => i.id);

test('품질 KB: 모든 품질 문항이 적어도 한 원인에 연결되고, 연결 대상(문항·불량 원인)이 실제로 존재한다', () => {
  const used = new Set(qkb.causes.flatMap((c) => c.triggers.map((t) => t.item)));
  for (const id of QIDS) assert.ok(used.has(id), `${id}가 어느 원인에도 연결되지 않음`);
  for (const id of used) assert.ok(QIDS.includes(id), `${id}는 품질 문항이 아님`);
  const dids = new Set(dkb.causes.map((c) => c.id));
  for (const c of qkb.causes) for (const r of c.related) assert.ok(dids.has(r), `${c.id} → ${r} 불량 원인이 없음`);
  const ids = new Set(bank.items.map((i) => i.id));
  for (const i of bank.items) for (const r of i.requires || []) assert.ok(ids.has(r), `${i.id} requires ${r}`);
});

test('설문 신호: 1.5점 이하만, 점수가 낮을수록 강하지만 모두 0.5 이하(데이터 신호보다 약함)', () => {
  const rep = A.analyze(bank, resp({ QA03: 0, QA04: 1, QA05: 1, QA06: 2, QA10: 3 }, {}));
  const s = fromAssess(rep);
  assert.deepStrictEqual(s.map((x) => x.item).sort(), ['QA03', 'QA04', 'QA05']);
  assert.ok(s.every((x) => x.weight <= 0.5 && x.type === 'assess'));
  assert.ok(s.find((x) => x.item === 'QA03').weight > s.find((x) => x.item === 'QA04').weight);
});

test('설문만으로는 "강"이 되지 않고, 확인 질문에 예(근거)가 쌓여야 강해진다', () => {
  const low = Object.fromEntries(QIDS.map((id) => [id, 0]));
  const sig = fromAssess(A.analyze(bank, resp(low, {})));
  const r0 = rank(qkb, sig, {});
  assert.ok(r0.top.length >= 6);
  assert.ok(r0.top.every((x) => x.strength !== '강'), '전부 0점이어도 설문만으로는 강이 아님');
  const ans = { 'QX-02': { q1: 'yes', q2: 'no', q3: 'yes' } };
  const r1 = rank(qkb, sig, { answers: ans });
  assert.strictEqual(r1.top.find((x) => x.causeId === 'QX-02').strength, '강');
});

test('문항이 연결된 원인만 나온다: 계측기 문항만 낮으면 QX-03 계열만', () => {
  const sig = fromAssess(A.analyze(bank, resp({ QA05: 0, QA19: 0, QA20: 0, QA21: 0 }, {})));
  const r = rank(qkb, sig, {});
  assert.strictEqual(r.top[0].causeId, 'QX-03');
  assert.ok(r.top.every((x) => ['QX-03'].includes(x.causeId)));
  assert.deepStrictEqual(r.top[0].related, ['MS-01']);
  assert.ok(r.top[0].cross.some((t) => t.includes('MS-01')));
});

test('불량 KB에 연결: 같은 설문 신호가 불량 원인(측정·유출)을 약하게 끌어올리되 데이터 신호를 대체하지 않는다', () => {
  const sig = fromAssess(A.analyze(bank, resp({ QA19: 0, QA21: 0, QA11: 0, QA12: 0 }, {})));
  const r = rank(dkb, sig, {});
  const ids = r.top.map((x) => x.causeId);
  assert.ok(ids.includes('MS-01') && ids.includes('RW-01'));
  assert.ok(r.top.every((x) => x.strength !== '강'));
});

test('선행 관계: 기록(QA11)이 거의 없는데 원인 분석(QA14)이 높다는 응답은 모순으로 표시', () => {
  const r = A.analyze(bank, resp({ QA11: 0, QA15: 0, QA14: 3 }, {}, { QA14: '시정조치서' }));
  const f = r.flagged.find((x) => x.id === 'QA14');
  assert.ok(f && f.flags.some((x) => x.type === 'chain' && x.text.includes('QA11')));
  const ok = A.analyze(bank, resp({ QA11: 2, QA15: 2, QA14: 3 }, {}, { QA14: '시정조치서' }));
  assert.ok(!ok.flagged.some((x) => x.id === 'QA14'));
});

test('원인 보고서: 설문 신호는 "데이터가 확인한 사실"이 아니라 판단으로 구분해 표시', () => {
  const sig = fromAssess(A.analyze(bank, resp({ QA19: 0, QA21: 0 }, {})));
  const ranked = rank(qkb, sig, {});
  const d = DR.build({ problem: 'x', target: null, q: null, flow: null, signals: sig, ranked, kb: qkb, gapUsed: false, noGapWarn: true, warnings: [], notice: ['a'] });
  assert.strictEqual(d.facts.length, 0);
  assert.strictEqual(d.survey.length, 2);
  const md = DR.toMarkdown(d);
  assert.ok(md.includes('판단이며 데이터가 아님'));
  assert.ok(!md.includes('통계적으로 유의한 집중·이탈 신호가 없습니다'));
  assert.ok(DR.toHtml(d).includes('판단이며 데이터가 아님'));
});

// ───── 생산 영역 ─────
const pkb = loadKb(path.join(__dirname, '..', 'knowledge', 'production-assess-causes.draft.json'));
const PIDS = bank.items.filter((i) => i.area === '생산').map((i) => i.id);

test('생산 KB: 모든 생산 문항이 원인에 연결되고, 연결 대상(불량 원인·문항)이 존재한다', () => {
  const used = new Set(pkb.causes.flatMap((c) => c.triggers.map((t) => t.item)));
  for (const id of PIDS) assert.ok(used.has(id), `${id}가 어느 원인에도 연결되지 않음`);
  for (const id of used) assert.ok(PIDS.includes(id), `${id}는 생산 문항이 아님`);
  const dids = new Set(dkb.causes.map((c) => c.id));
  for (const c of pkb.causes) { for (const r of c.related) assert.ok(dids.has(r), `${c.id} → ${r}`); assert.ok(c.source && c.confirm.length && c.directions.length); }
  const all = new Set([...qkb.causes, ...pkb.causes].map((c) => c.id));
  assert.strictEqual(all.size, qkb.causes.length + pkb.causes.length, '품질·생산 원인 ID가 겹치지 않음');
});

test('설비 문항만 낮으면 설비 보전 원인(PX-03)이 나오고 불량 원인 EQ-01·EQ-02와 연결된다', () => {
  const sig = fromAssess(A.analyze(bank, resp({ PD04: 0, PD12: 0, PD13: 0, PD14: 0 }, {})));
  const r = rank(pkb, sig, {});
  assert.strictEqual(r.top[0].causeId, 'PX-03');
  assert.ok(r.top.every((x) => ['PX-03', 'PX-07'].includes(x.causeId)), 'PD13(가동 손실)은 병목 원인(PX-07)에도 걸리는 것이 의도');
  assert.ok(r.top[0].related.includes('EQ-01') && r.top[0].strength !== '강');
  const d = rank(dkb, sig, {});
  assert.ok(d.top.some((x) => x.causeId === 'EQ-01') && d.top.every((x) => x.strength !== '강'));
});

test('생산 설문 신호는 작업표준 불량 원인(MN-02)을 약하게 끌어올린다', () => {
  const sig = fromAssess(A.analyze(bank, resp({ PD09: 0, PD10: 0 }, {})));
  const d = rank(dkb, sig, {});
  assert.ok(d.top.some((x) => x.causeId === 'MN-02'));
});

test('선행 관계(생산): 실적 기록(PD10)이 없는데 납기 준수율 측정(PD03)이 높으면 모순', () => {
  const r = A.analyze(bank, resp({ PD10: 0, PD03: 3 }, {}, { PD03: '납기표' }));
  assert.ok(r.flagged.find((x) => x.id === 'PD03').flags.some((f) => f.type === 'chain'));
});

// ───── 재무 영역 ─────
const fkb = loadKb(path.join(__dirname, '..', 'knowledge', 'finance-assess-causes.draft.json'));
const frkb = loadKb(path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json'));
const FIDS = bank.items.filter((i) => i.area === '재무').map((i) => i.id);

test('재무 KB: 재무 문항 28개가 모두 원인에 연결되고, 연결 대상(재무 데이터 원인 FR)이 존재한다', () => {
  const used = new Set(fkb.causes.flatMap((c) => c.triggers.map((t) => t.item)));
  for (const id of FIDS) assert.ok(used.has(id), `${id}가 어느 원인에도 연결되지 않음`);
  for (const id of used) assert.ok(FIDS.includes(id), `${id}는 재무 문항이 아님`);
  const frIds = new Set(frkb.causes.map((c) => c.id));
  for (const c of fkb.causes) for (const r of c.related) assert.ok(frIds.has(r), `${c.id} → ${r}`);
  const ids = [...qkb.causes, ...pkb.causes, ...fkb.causes, ...frkb.causes].map((c) => c.id);
  assert.strictEqual(new Set(ids).size, ids.length, '원인 ID 중복 없음');
});

test('채권 관련 문항이 낮으면 FX-04, 재무 데이터(매출채권회전율 미흡)가 더해지면 FR-01이 함께 나온다', () => {
  const sig = fromAssess(A.analyze(bank, resp({ FN04: 0, FN17: 0, FN18: 0, FN19: 0 }, {})));
  const all = validateKb([fkb, frkb]);
  const r0 = rank(all, sig, {});
  assert.deepStrictEqual(r0.top.map((x) => x.causeId), ['FX-04']);
  const fin = { blocked: false, ratios: [{ name: '매출채권회전율', value: 3, unit: '회', status: '미흡', rel: -50, benchmark: { value: 6 } }] };
  const r1 = rank(all, [...sig, ...require('../src/diagnosis/signals').fromFinance(fin)], {});
  const ids = r1.top.map((x) => x.causeId);
  assert.ok(ids.includes('FX-04') && ids.includes('FR-01'));
  assert.ok(r1.top.every((x) => x.strength !== '강'), '설문+비율 1개는 강이 아님');
});

test('재무 체계 원인도 설문만으로는 강이 되지 않는다', () => {
  const sig = fromAssess(A.analyze(bank, resp(Object.fromEntries(FIDS.map((id) => [id, 0])), {})));
  const r = rank(fkb, sig, { topN: 10 });
  assert.strictEqual(r.top.length, 7);
  assert.ok(r.top.every((x) => x.strength !== '강'));
});

test('선행 관계(재무): 월 결산(FN01)이 없는데 예산 대비 차이 설명(FN09)이 높으면 모순', () => {
  const r = A.analyze(bank, resp({ FN01: 0, FN09: 3 }, {}, { FN09: '월간보고' }));
  assert.ok(r.flagged.find((x) => x.id === 'FN09').flags.some((f) => f.type === 'chain'));
});

// ───── 전 영역 ─────
const hkb = loadKb(path.join(__dirname, '..', 'knowledge', 'hr-assess-causes.draft.json'));
const mkb = loadKb(path.join(__dirname, '..', 'knowledge', 'marketing-assess-causes.draft.json'));
const skb = loadKb(path.join(__dirname, '..', 'knowledge', 'system-causes.draft.json'));

test('전 영역: 모든 문항(121개)이 적어도 하나의 원인에 연결되고, 원인 ID가 겹치지 않으며 연결 대상이 실재한다', () => {
  const kbs = [qkb, pkb, fkb, hkb, mkb];
  const used = new Set(kbs.flatMap((k) => k.causes.flatMap((c) => c.triggers.map((t) => t.item))));
  for (const i of bank.items) assert.ok(used.has(i.id), `${i.id}가 어느 원인에도 연결되지 않음`);
  for (const id of used) assert.ok(bank.items.some((i) => i.id === id), `${id}는 문항 은행에 없음`);
  const every = [...kbs, dkb, frkb, skb];
  const ids = every.flatMap((k) => k.causes.map((c) => c.id));
  assert.strictEqual(new Set(ids).size, ids.length, '원인 ID 중복 없음');
  const idset = new Set(ids);
  for (const k of kbs) for (const c of k.causes) {
    assert.ok(c.source && c.confirm.length >= 3 && c.directions.length >= 3, c.id);
    assert.strictEqual(c.aggregate, true);
    for (const r of c.related || []) assert.ok(idset.has(r), `${c.id} → ${r}`);
  }
});

test('인사: 평가 공정성 문항만 낮으면 평가 원인(HX-01·02)만, 노무 문항만 낮으면 HX-07이 나온다', () => {
  const a = rank(hkb, fromAssess(A.analyze(bank, resp({ HR01: 0, HR02: 0, HR03: 0, HR04: 0, HR05: 0, HR06: 0, HR07: 0 }, {}))), { topN: 10 });
  assert.deepStrictEqual(a.top.map((x) => x.causeId).sort(), ['HX-01', 'HX-02']);
  assert.ok(a.top.find((x) => x.causeId === 'HX-01').related.includes('HS-01'));
  const b = rank(hkb, fromAssess(A.analyze(bank, resp({ HR22: 0, HR23: 0, HR24: 0 }, {}))), { topN: 10 });
  assert.strictEqual(b.top[0].causeId, 'HX-07');
});

test('마케팅: 고객 의존·이탈 문항과 영업 기록 문항이 서로 다른 원인으로 나뉜다', () => {
  const a = rank(mkb, fromAssess(A.analyze(bank, resp({ MK06: 0, MK20: 0, MK08: 0 }, {}))), { topN: 10 });
  assert.strictEqual(a.top[0].causeId, 'MX-04');
  const b = rank(mkb, fromAssess(A.analyze(bank, resp({ MK13: 0, MK14: 0, MK15: 0, MK03: 0 }, {}))), { topN: 10 });
  assert.strictEqual(b.top[0].causeId, 'MX-03');
  assert.ok(b.top.every((x) => x.strength !== '강'));
});

test('선행 관계(인사·마케팅)', () => {
  const r = A.analyze(bank, resp({ HR18: 0, HR19: 3, MK13: 0, MK14: 3 }, {}, { HR19: 'a', MK14: 'b' }));
  for (const id of ['HR19', 'MK14']) assert.ok(r.flagged.find((x) => x.id === id).flags.some((f) => f.type === 'chain'), id);
});

// ───── 순위 변별력 ─────
test('설문 종합 원인: 낮은 문항이 많고 점수가 낮을수록 강해지고, 설문만으로는 0.7(중)을 넘지 않는다', () => {
  const score = (resps) => rank(qkb, fromAssess(A.analyze(bank, resp(resps, {}))), { topN: 20 }).top.find((x) => x.causeId === 'QX-03');
  const one = score({ QA05: 1 });
  const two = score({ QA05: 0, QA19: 0 });
  const all = score({ QA05: 0, QA19: 0, QA20: 0, QA21: 0 });
  assert.ok(one.score < two.score && two.score < all.score, '범위가 넓을수록 강해짐');
  assert.strictEqual(one.strength, '약');
  assert.strictEqual(all.strength, '중');
  assert.ok(all.score <= 0.7 + 1e-9, '설문만으로 0.7 초과 금지');
  const mild = score({ QA05: 1.5, QA19: 1.5, QA20: 1.5, QA21: 1.5 });
  assert.ok(mild.score < all.score, '점수가 덜 낮으면 덜 강함');
});

test('평가자 간 2점 이상 차이가 있는 문항은 신호가 20% 약해진다', () => {
  const agree = fromAssess(A.analyze(bank, resp({ QA05: 0 }, { QA05: 0 })));
  const dispute = fromAssess(A.analyze(bank, resp({ QA05: 2 }, { QA05: 0 })));
  const quiet = fromAssess(A.analyze(bank, resp({ QA05: 0 }, {})));
  assert.strictEqual(quiet[0].weight, 0.5);
  assert.strictEqual(agree[0].weight, 0.5);
  assert.strictEqual(dispute.length, 1);
  assert.strictEqual(dispute[0].weight, 0.32, '자체 2·컨설턴트 0 → 평균 1점(0.4) × 0.8');
});

test('양식 분할: 영역·필수만 지정하면 해당 문항만 들어가고, 없는 조건은 실패', async () => {
  const bin = path.join(__dirname, '..', 'bin', 'assess.js');
  const { spawnSync } = require('child_process');
  const f = path.join(os.tmpdir(), `tpl-${process.pid}.xlsx`);
  const r = spawnSync('node', [bin, 'template', f, '--area', '품질', '--required-only'], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f); fs.rmSync(f);
  const ids = []; wb.getWorksheet('진단문항').eachRow((row, n) => { if (n > 1) ids.push(String(row.getCell(1).value)); });
  const expect = bank.items.filter((i) => i.area === '품질' && i.priority === '필수').map((i) => i.id);
  assert.deepStrictEqual(ids, expect);
  assert.notStrictEqual(spawnSync('node', [bin, 'template', f, '--area', '없는영역'], { encoding: 'utf8' }).status, 0);
});
