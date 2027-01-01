'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { XMLValidator } = require('fast-xml-parser');
const F = require('../src/flow/process');
const { readCorpus } = require('../src/loader');

const S = (...p) => path.join(__dirname, '..', 'samples', ...p);
const tables = async (file) => (await readCorpus([{ file }])).docs.flatMap((d) => d.tables);
const csvTable = (text) => readCorpus([{ name: 'x.csv', kind: 'csv', text }]).then((c) => c.docs.flatMap((d) => d.tables));


// 병목이 전혀 없는 균일한 라인 생성 (시드 고정)
function uniform(seed, lots = 120) {
  let s = seed; const r = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const f = (m) => { const d = new Date(m * 60000).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };
  const rows = ['로트번호,공정,시작시각,종료시각,투입수량,불량수량'];
  const base = Date.UTC(2024, 0, 8, 8) / 60000;
  for (let i = 0; i < lots; i++) {
    let t = base + i * 120;
    for (const n of ['A', 'B', 'C', 'D']) {
      const st = t + (n === 'A' ? 0 : 10 + Math.floor(r() * 10)), en = st + 20 + Math.floor(r() * 10);
      let d = 0; for (let k = 0; k < 60; k++) if (r() < 0.02) d++;
      rows.push(`L${i},${n},${f(st)},${f(en)},60,${d}`); t = en;
    }
  }
  return rows.join('\n');
}

test('샘플: 도장을 대기+처리 병목으로, 용접을 불량 집중으로, 검사→도장 재작업을 찾는다', async () => {
  const r = F.analyze(await tables(S('flow', 'process-log.csv')));
  assert.ok(r.ok);
  assert.deepStrictEqual(r.processes.map((p) => p.name), ['절단', '가공', '용접', '도장', '검사', '포장']);
  const k = (kind, proc) => r.hypotheses.find((h) => h.kind === kind && h.process === proc);
  assert.ok(k('대기병목', '도장'));
  assert.ok(k('병목(대기+처리)', '도장'));
  assert.ok(k('불량집중', '용접'));
  assert.ok(k('재작업', '검사→도장'));
  assert.ok(!r.hypotheses.some((h) => h.kind === '대기병목' && h.process !== '도장'));
  assert.ok(r.hypotheses.every((h) => h.verify && h.caveats.length));
});

test('병목이 없는 균일한 라인에서는 오탐이 없다 (시드 5개)', async () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const r = F.analyze(await csvTable(uniform(seed)));
    assert.strictEqual(r.hypotheses.length, 0, `seed ${seed}: ${r.hypotheses.map((h) => h.kind + h.process)}`);
  }
});

test('로트가 적으면 가설을 만들지 않고 경고한다', async () => {
  const r = F.analyze(await csvTable(uniform(9, 8)));
  assert.strictEqual(r.hypotheses.length, 0);
  assert.ok(r.warnings.some((w) => w.includes('로트가 8개')));
});

test('필수 열이 없으면 이유를 설명하고 ok=false', async () => {
  const r = F.analyze(await csvTable('로트,공정\nL1,A\nL2,B\nL3,C\n'));
  assert.strictEqual(r.ok, false);
  assert.ok(r.warnings[0].includes('종료시각'));
});

test('종료가 시작보다 빠르거나 시각이 깨진 행은 제외하고 알린다', async () => {
  const csv = uniform(3, 40) + '\nLX,A,2024-03-01 10:00,2024-03-01 09:00,10,0\nLY,A,깨짐,깨짐,10,0\n';
  const r = F.analyze(await csvTable(csv));
  assert.ok(r.warnings.some((w) => w.includes('2개를 제외')));
});

test('앞 공정이 끝나기 전에 시작한 병행 작업은 대기시간에서 제외하고 알린다', async () => {
  const rows = ['로트번호,공정,시작시각,종료시각'];
  for (let i = 0; i < 40; i++) rows.push(`L${i},A,2024-02-01 08:00,2024-02-01 09:00`, `L${i},B,2024-02-01 08:30,2024-02-01 09:30`);
  const r = F.analyze(await csvTable(rows.join('\n')));
  assert.ok(r.warnings.some((w) => w.includes('병행')));
  assert.strictEqual(r.processes.find((p) => p.name === 'B').waitN, 0);
});

test('날짜만 있는 값이면 정확도 경고가 붙는다', async () => {
  const rows = ['로트번호,공정,시작,종료'];
  for (let i = 0; i < 35; i++) rows.push(`L${i},A,2024-02-01,2024-02-02`, `L${i},B,2024-02-03,2024-02-04`);
  assert.ok(F.analyze(await csvTable(rows.join('\n'))).warnings.some((w) => w.includes('날짜만')));
});

test('Mann–Whitney: 같은 분포는 유의하지 않고 이동한 분포는 유의하다', () => {
  const a = Array.from({ length: 60 }, (_, i) => 10 + (i % 7)), b = Array.from({ length: 60 }, (_, i) => 10 + ((i * 3) % 7));
  assert.ok(F.mwu(a, b).p > 0.3);
  assert.ok(F.mwu(a, b.map((x) => x + 20)).p < 1e-6);
  assert.strictEqual(F.mwu([5, 5, 5], [5, 5, 5]).p, 1);
});

test('시각 파서: 형식 변형과 날짜 전용', () => {
  assert.strictEqual(F.parseTs('2024-03-05 14:30').min - F.parseTs('2024-03-05 14:00').min, 30);
  assert.strictEqual(F.parseTs('2024/3/5').dateOnly, true);
  assert.strictEqual(F.parseTs('abc'), null);
});

test('관계도 SVG가 유효하고 병목 공정이 강조되며 CLI가 HTML을 쓴다', async () => {
  const { spawnSync } = require('child_process'), os = require('os'), fs = require('fs');
  const tmp = path.join(os.tmpdir(), `flow-${process.pid}`);
  const run = spawnSync('node', [path.join(__dirname, '..', 'bin', 'flow.js'), S('flow', 'process-log.csv'), '--out', tmp]);
  assert.strictEqual(run.status, 0);
  const html = fs.readFileSync(tmp + '.html', 'utf8');
  assert.strictEqual(XMLValidator.validate(html.match(/<svg[\s\S]*?<\/svg>/)[0]), true);
  assert.ok(html.includes('#c0392b') && html.includes('재작업'));
  for (const e of ['.html', '.json', '.md']) fs.rmSync(tmp + e, { force: true });
  assert.strictEqual(spawnSync('node', [path.join(__dirname, '..', 'bin', 'flow.js'), '/없는파일.csv']).status, 1); // 분석 불가=1 (quality.js와 동일)
});

/* ---- 근무 달력 ---- */
const dt = (s) => F.parseTs(s).min;
const CAL = () => F.parseCalendar('월-금 08:00-17:00 12:00-13:00');

test('근무 시간 계산: 금 16:00 → 월 09:00 = 금 60분 + 월 60분, 점심시간 제외, 휴일 제외', () => {
  const c = CAL();
  assert.strictEqual(F.workMinutes(dt('2024-03-08 16:00'), dt('2024-03-11 09:00'), c), 120); // 금→월
  assert.strictEqual(F.workMinutes(dt('2024-03-05 11:30'), dt('2024-03-05 13:30'), c), 60); // 점심 1h 제외(30+30)
  assert.strictEqual(F.workMinutes(dt('2024-03-09 09:00'), dt('2024-03-10 18:00'), c), 0); // 토·일
  const h = F.parseCalendar('월-금 08:00-17:00', '2024-03-11');
  assert.strictEqual(F.workMinutes(dt('2024-03-08 16:00'), dt('2024-03-12 09:00'), h), 120); // 월 휴일 제외: 금 60 + 화 60
  assert.strictEqual(F.workMinutes(dt('2024-03-05 10:00'), dt('2024-03-05 09:00'), c), 0);
});

test('달력 파서: 요일 목록·범위, 잘못된 입력은 이유와 함께 거부', () => {
  assert.deepStrictEqual(F.parseCalendar('월,수,금 09:00-18:00').days, [1, 3, 5]);
  assert.deepStrictEqual(F.parseCalendar('금-월 08:00-17:00').days, [5, 6, 0, 1]); // 주를 감싸는 범위
  assert.strictEqual(F.parseCalendar('월-일 00:00-24:00').end, 1440);
  assert.throws(() => F.parseCalendar('08:00-17:00'), /요일/);
  assert.throws(() => F.parseCalendar('월-금'), /시간대/);
  assert.throws(() => F.parseCalendar('월-금 17:00-08:00'), /올바르지/);
});

function weekendLine() {
  // 모든 로트가 공정 A를 금요일 오후에 끝내고 공정 B를 월요일 아침에 시작 → 원시 대기는 ~63시간, 근무 시간 대기는 몇 분
  let s = 5; const r = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const f = (m) => { const d = new Date(m * 60000).toISOString(); return `${d.slice(0, 10)} ${d.slice(11, 16)}`; };
  const rows = ['로트번호,공정,시작시각,종료시각'];
  const fri = Date.UTC(2024, 0, 5, 0) / 60000; // 2024-01-05 금
  for (let i = 0; i < 50; i++) {
    const w = fri + i * 7 * 1440;
    const aEnd = w + 16 * 60 + 55 + Math.floor(r() * 4), bStart = w + 3 * 1440 + 8 * 60 + 1 + Math.floor(r() * 4);
    rows.push(`L${i},A,${f(aEnd - 30)},${f(aEnd)}`, `L${i},B,${f(bStart)},${f(bStart + 30)}`);
    rows.push(`L${i},C,${f(bStart + 30 + 10 + Math.floor(r() * 5))},${f(bStart + 75)}`, `L${i},D,${f(bStart + 85 + Math.floor(r() * 5))},${f(bStart + 110)}`);
  }
  return rows.join('\n');
}

test('주말 걸친 대기는 달력 없이는 가짜 병목이 되고, 달력을 적용하면 사라진다', async () => {
  const t = await csvTable(weekendLine());
  const raw = F.analyze(t);
  assert.ok(raw.hypotheses.some((h) => h.kind === '대기병목' && h.process === 'B'), '달력 없이는 B가 병목으로 보임');
  assert.ok(raw.warnings.some((w) => w.includes('근무 달력을 적용하지 않아')));
  const cal = F.analyze(t, { calendar: CAL() });
  assert.ok(!cal.hypotheses.some((h) => h.kind === '대기병목'), '근무 시간 기준으로는 병목 아님: ' + cal.hypotheses.map((h) => h.kind + h.process));
  assert.ok(cal.processes.find((p) => p.name === 'B').waitMed < 10);
  assert.strictEqual(cal.calendar, '월-금 08:00-17:00 12:00-13:00');
});

test('작업이 근무 달력 밖에서 많이 일어나면 달력 불일치를 경고한다', async () => {
  const r = F.analyze(await tables(S('flow', 'process-log.csv')), { calendar: CAL() });
  assert.ok(r.warnings.some((w) => w.includes('근무 달력 밖')));
  assert.ok(r.outsideShare > 0.5);
  const ok = F.analyze(await tables(S('flow', 'process-log.csv')), { calendar: F.parseCalendar('월-일 00:00-24:00') });
  assert.ok(!ok.warnings.some((w) => w.includes('근무 달력 밖')));
  assert.ok(ok.hypotheses.some((h) => h.kind === '대기병목' && h.process === '도장'), '24시간 달력은 기존 결과와 같음');
});

test('CLI: --calendar 적용, 잘못된 달력은 종료코드 2', () => {
  const { spawnSync } = require('child_process'), os = require('os'), fs = require('fs');
  const bin = path.join(__dirname, '..', 'bin', 'flow.js'), tmp = path.join(os.tmpdir(), `cal-${process.pid}`);
  const r = spawnSync('node', [bin, S('flow', 'process-log.csv'), '--calendar', '월-일 00:00-24:00', '--out', tmp], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes('대기시간은 지정한 근무 달력 기준'));
  assert.strictEqual(spawnSync('node', [bin, S('flow', 'process-log.csv'), '--calendar', '아무말'], { encoding: 'utf8' }).status, 2);
  for (const e of ['.html', '.json', '.md']) fs.rmSync(tmp + e, { force: true });
});
