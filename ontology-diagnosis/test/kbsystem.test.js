'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { loadKb, loadKbFile, validate } = require('../src/diagnosis/kb');
const { exportKb, importKb } = require('../src/diagnosis/kbxlsx');
const { fromGap, fromQuality } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const R = require('../src/diagnosis/report');
const { loadReference } = require('../src/gap/reference');
const { analyze } = require('../src/gap/analyze');
const Q = require('../src/quality/defects');
const { readCorpus } = require('../src/loader');

const P = (...p) => path.join(__dirname, '..', ...p);
const DEF = loadKb(P('knowledge', 'defect-causes.draft.json'));
const SYS = loadKb(P('knowledge', 'system-causes.draft.json'));
const gapOf = async () => {
  const docs = (await readCorpus([{ file: P('samples', 'gap', 'company-eval.csv') }, { file: P('samples', 'gap', 'company-policy.txt') }])).docs;
  return analyze(await loadReference(P('reference', 'standard-model.draft.json')), docs);
};

test('엑셀 왕복: 내보낸 뒤 다시 불러오면 내용이 동일하다 (두 지식베이스)', async () => {
  for (const kb of [DEF, SYS]) {
    const f = path.join(os.tmpdir(), `kb-${process.pid}-${kb.problem}.xlsx`);
    await exportKb(kb, f);
    const back = await importKb(f);
    const norm = (k) => k.causes.map((c) => ({ ...c, aggregate: !!c.aggregate }));
    assert.deepStrictEqual(norm(back), norm(kb));
    assert.strictEqual((await loadKbFile(f)).causes.length, kb.causes.length);
    fs.rmSync(f, { force: true });
  }
});

test('엑셀 편집 오류를 행 단위로 알려 준다 (없는 원인ID, 중복, 필수 시트 없음)', async () => {
  const ExcelJS = require('exceljs');
  const f = path.join(os.tmpdir(), `kb-bad-${process.pid}.xlsx`);
  await exportKb(DEF, f);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  wb.getWorksheet('확인질문').addRow(['ZZ-99', 'q1', '질문', 'yes']);
  wb.getWorksheet('원인').addRow([DEF.causes[0].id, '설비', '중복', '', '출처', '초안']);
  await wb.xlsx.writeFile(f);
  await assert.rejects(() => importKb(f), (e) => /ZZ-99/.test(e.message) && /중복/.test(e.message));
  const wb2 = new ExcelJS.Workbook(); wb2.addWorksheet('원인'); await wb2.xlsx.writeFile(f);
  await assert.rejects(() => importKb(f), /필수 시트/);
  fs.rmSync(f, { force: true });
});

test('엑셀에서 출처를 지우면 불러올 때 거부된다', async () => {
  const ExcelJS = require('exceljs');
  const f = path.join(os.tmpdir(), `kb-nosrc-${process.pid}.xlsx`);
  await exportKb(DEF, f);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f);
  wb.getWorksheet('원인').getRow(2).getCell(5).value = null;
  await wb.xlsx.writeFile(f);
  await assert.rejects(() => importKb(f), /source/);
  fs.rmSync(f, { force: true });
});

test('제도 지식베이스 초안 검증: 모든 원인에 출처·개선 방향·gap 요건이 있고 요건ID가 표준 모델에 존재한다', async () => {
  const ref = await loadReference(P('reference', 'standard-model.draft.json'));
  const ids = new Set(ref.requirements.map((r) => r.id));
  for (const c of SYS.causes) {
    assert.ok(c.source && c.directions.length, c.id);
    for (const t of c.triggers) assert.ok(t.signal === 'gap' && ids.has(t.requirement), `${c.id}: ${t.requirement}`);
    for (const r of c.requirements) assert.ok(ids.has(r), `${c.id}: ${r}`);
  }
  assert.throws(() => validate({ causes: [{ id: 'X', name: 'x', triggers: [{ signal: 'gap' }], directions: [{ action: 'a', horizon: '즉시' }], source: 's' }] }), /요건ID/);
});

test('제도 유형: 불일치·부분이 미확인 기반 가설보다 위에 오르고, 종합 가설은 약한 증거를 합쳐도 강해지지 않는다', async () => {
  const sig = fromGap(await gapOf());
  const r = rank(SYS, sig);
  assert.strictEqual(r.top[0].causeId, 'HS-01');
  assert.strictEqual(r.top[0].strength, '강');
  const byId = (id) => r.all.find((x) => x.causeId === id);
  assert.ok(byId('HS-07').strength === '약' && byId('PS-02').strength === '약' && byId('MS-11').strength === '약');
  assert.ok(byId('HS-07').score < byId('HS-02').score);
  assert.strictEqual(r.all.filter((x) => x.causeId === 'HS-07').length, 1, '종합 가설은 하나로 합쳐짐');
});

test('미확인 요건은 사실 목록에서 한 줄로 묶이고 "없다는 뜻이 아님"을 밝힌다', async () => {
  const sig = fromGap(await gapOf());
  const F = R.splitFacts(sig);
  assert.ok(F.shown.every((s) => s.status !== '미확인') && F.unknown.length > 10);
  assert.ok(F.unknownLine.includes('없다는 뜻이 아니라'));
});

test('불량 문제에 문서를 함께 주면 불량과 무관한 제도 가설(평가표·마케팅)은 합치지 않는다', async () => {
  const q = Q.analyze((await readCorpus([{ file: P('samples', 'quality', 'defects.csv') }])).docs.flatMap((d) => d.tables));
  const sysForDefect = { ...SYS, causes: SYS.causes.filter((c) => (c.problemTypes || ['불량', '제도']).includes('불량')) };
  assert.ok(sysForDefect.causes.length >= 3 && sysForDefect.causes.every((c) => /^(QS|PS)-/.test(c.id)));
  const kb = validate({ causes: [...DEF.causes, ...sysForDefect.causes] });
  const r = rank(kb, [...fromQuality(q, { target: 0.01 }), ...fromGap(await gapOf())]);
  assert.ok(r.top.slice(0, 4).every((x) => /^(EQ|MN|MD|MT|MS-01)/.test(x.causeId) || x.category !== '제도 운영'));
  assert.ok(!r.all.some((x) => /^(HS|MS-1)/.test(x.causeId)));
  assert.ok(r.top.some((x) => x.target === '설비 E2') && r.top.some((x) => x.target === '작업자 W3'));
  const i = r.top.findIndex((x) => x.target === '설비 E2'), j = r.top.findIndex((x) => /^(PS|QS)-/.test(x.causeId));
  assert.ok(i >= 0 && (j < 0 || i < j), '통계로 확인된 원인이 미확인 기반 제도 가설보다 위');
});

test('CLI: --type 제도, kb 도구 (export/check/to-json), 잘못된 사용', () => {
  const { spawnSync } = require('child_process');
  const run = (bin, ...a) => spawnSync('node', [P('bin', bin), ...a], { encoding: 'utf8' });
  const tmp = path.join(os.tmpdir(), `cli-${process.pid}`);
  const r1 = run('problem.js', '--type', '제도', P('samples', 'gap', 'company-eval.csv'), '--out', tmp);
  assert.strictEqual(r1.status, 0, r1.stderr);
  const rep = JSON.parse(fs.readFileSync(tmp + '.json', 'utf8'));
  assert.strictEqual(rep.overall, null);
  assert.strictEqual(rep.ranked.top[0].causeId, 'HS-01');
  assert.ok(fs.readFileSync(tmp + '.html', 'utf8').includes('제도 문제'));
  assert.strictEqual(run('problem.js', '--type', '제도', P('samples', 'gap', 'company-eval.csv'), '--docs', 'x.txt').status, 2);
  assert.strictEqual(run('problem.js', '--type', '기타', 'x').status, 2);
  const x = tmp + '.xlsx';
  assert.strictEqual(run('kb.js', 'export', P('knowledge', 'system-causes.draft.json'), x).status, 0);
  const chk = run('kb.js', 'check', x);
  assert.strictEqual(chk.status, 0);
  assert.ok(chk.stdout.includes('원인 13개'));
  // 엑셀 지식베이스를 problem.js가 직접 사용
  const r2 = run('problem.js', '--type', '제도', P('samples', 'gap', 'company-eval.csv'), '--system-kb', x, '--out', tmp);
  assert.strictEqual(r2.status, 0, r2.stderr);
  assert.strictEqual(run('kb.js', 'check', '/없는.xlsx').status, 2);
  for (const e of ['.html', '.json', '.md', '.xlsx']) fs.rmSync(tmp + e, { force: true });
});
