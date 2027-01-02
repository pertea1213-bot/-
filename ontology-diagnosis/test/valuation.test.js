'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const fs = require('fs');
const { dcf, ipValue, pv } = require('../src/valuation/model');
const V = require('../src/valuation');

const SAMPLE = path.join(__dirname, '..', 'samples', 'valuation', 'assumptions.EXAMPLE-NOT-REAL.json');
const sample = () => JSON.parse(fs.readFileSync(SAMPLE, 'utf8'));
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);
const T = (b, k, n) => ({ 비관: b, 기준: k, 낙관: n });
const STM = { values: { 자본총계: { cur: 4000 }, 영업이익: { cur: 600 } }, units: ['천원'] };

test('DCF: 닫힌 형태 해와 일치한다', () => {
  // FCF 100 영구, r=10%, g=0 → EV = 100/0.10 = 1000 (n=3 + TV 일치)
  const d = dcf([100, 100, 100], 0.1, 0, false);
  close(d.ev, 1000);
  close(pv([110], 0.1), 100);
  assert.strictEqual(dcf([1], 0.05, 0.05), null); // r ≤ g 거부
});

test('특허 로열티 면제법: 수기 계산과 일치한다', () => {
  const ip = { name: 'x', status: '등록', expiry: '2026-01-01', revenue: { 비관: [1000, 1000], 기준: [1000, 1000], 낙관: [1000, 1000] }, royaltyRate: T(0.05, 0.05, 0.05), discountRate: T(0.1, 0.1, 0.1), taxRate: 0.2 };
  const v = ipValue(ip, '기준', Date.parse('2024-01-01'));
  close(v.value, (1000 * 0.05 * 0.8) / 1.1 + (1000 * 0.05 * 0.8) / 1.21, 1e-3); // 잔여 약 2.0년
});

test('출원 중 특허는 등록 확률을 곱한다', () => {
  const base = { name: 'x', expiry: '2026-01-01', revenue: { 기준: [1000, 1000] }, royaltyRate: { 기준: 0.05 }, discountRate: { 기준: 0.1 }, taxRate: 0.2 };
  const reg = ipValue({ ...base, status: '등록' }, '기준', Date.parse('2024-01-01')).value;
  const app = ipValue({ ...base, status: '출원', probabilityOfGrant: 0.4 }, '기준', Date.parse('2024-01-01')).value;
  close(app, reg * 0.4, 1e-6);
});

test('샘플: 세 접근법과 특허가 계산되고 가정 등록부가 채워진다', async () => {
  const r = V.run(sample(), STM);
  assert.strictEqual(r.blocked, false);
  for (const k of ['자산', '수익', '시장']) assert.ok(r.approaches[k], k);
  close(r.approaches.수익.scenarios.기준.equity, r.approaches.수익.scenarios.기준.ev - 2000, 1e-6);
  assert.ok(r.ips[0].value.비관 < r.ips[0].value.기준 && r.ips[0].value.기준 < r.ips[0].value.낙관);
  assert.ok(r.register.length >= 8);
  assert.ok(r.warnings.some((w) => w.includes('예시 가정')));
});

test('이중 계상 방지: 수익·시장접근에는 특허를 더하지 않고, 자산접근에만 장부가 대비로 반영', () => {
  const a = sample();
  const base = V.run(a, STM);
  const noIp = V.run({ ...a, ips: [] }, STM);
  assert.strictEqual(base.approaches.수익.scenarios.기준.ev, noIp.approaches.수익.scenarios.기준.ev);
  assert.strictEqual(base.approaches.시장.items[0].res.기준.value, noIp.approaches.시장.items[0].res.기준.value);
  const diff = base.approaches.자산.scenarios.기준.equity - noIp.approaches.자산.scenarios.기준.equity;
  close(diff, base.ips[0].value.기준 - 100, 1e-6);
});

test('특허 가치가 기업가치를 넘으면 오류급 가설을 낸다', () => {
  const a = sample();
  a.ips[0].royaltyRate = { value: T(0.9, 0.9, 0.9), source: 's' };
  const r = V.run(a, STM);
  assert.ok(r.hypotheses.some((h) => h.severity === '오류급' && h.hypothesis.includes('이중 계상')));
});

test('기본값 없음: 필수 가정이 비면 그 섹션을 계산하지 않고 무엇이 필요한지 알린다', () => {
  const a = sample();
  delete a.income.discountRate;
  const r = V.run(a, STM);
  assert.ok(!r.approaches.수익);
  assert.ok(r.errors.some((e) => e.includes('수익') && e.includes('할인율')));
  assert.ok(r.approaches.자산 && r.approaches.시장); // 나머지는 계속
});

test('할인율 ≤ 영구성장률, 귀속 매출 부족, 출원 확률 누락은 거부한다', () => {
  let a = sample(); a.income.discountRate = { value: T(0.02, 0.02, 0.02), source: 's' };
  assert.ok(V.run(a, STM).errors.some((e) => e.includes('영구성장률')));
  a = sample(); a.ips[0].revenue = { value: { 비관: [1], 기준: [1], 낙관: [1] }, source: 's' };
  assert.ok(V.run(a, STM).errors.some((e) => e.includes('귀속 매출')));
  a = sample(); a.ips[0].status = '출원';
  assert.ok(V.run(a, STM).errors.some((e) => e.includes('probabilityOfGrant')));
});

test('만료된 특허는 0, 임박 특허는 경고', () => {
  let a = sample(); a.ips[0].expiry = '2020-01-01';
  const r = V.run(a, STM);
  assert.strictEqual(r.ips[0].value.기준, 0);
  assert.ok(r.warnings.some((w) => w.includes('만료')));
  a = sample(); a.ips[0].expiry = '2026-06-30'; a.ips[0].revenue = { value: { 비관: [1000, 1000], 기준: [1000, 1000], 낙관: [1000, 1000] }, source: 's' };
  assert.ok(V.run(a, STM).hypotheses.some((h) => h.id.startsWith('V-EXP')));
});

test('단위 불일치는 전체를 막는다', () => {
  const stmt = { values: { 자본총계: { cur: 4000 } }, units: ['백만원'] };
  const r = V.run(sample(), stmt);
  assert.strictEqual(r.blocked, true);
  assert.ok(r.errors.some((e) => e.includes('단위')));
});

test('출처 없는 가정은 등록부와 가설에 드러난다', () => {
  const a = sample();
  a.income.discountRate = T(0.14, 0.12, 0.10); // 래퍼 없이 값만
  const r = V.run(a, STM);
  assert.ok(r.noSourceCount >= 2);
  assert.ok(r.hypotheses.some((h) => h.id === 'V-SRC'));
});

test('양식(template)에는 숫자 기본값이 없다', () => {
  const t = JSON.stringify(V.template());
  assert.ok(!/"value":\s*[0-9]/.test(t));
  assert.ok(!/0\.1[0-9]?/.test(t));
});

test('HTML/Markdown 보고서가 생성되고 입력 값을 이스케이프한다', () => {
  const a = sample(); a.company = '<script>alert(1)</script>'; a.ips[0].name = '<img src=x>';
  const r = V.run(a, STM);
  const html = V.toHtml(r);
  assert.ok(!html.includes('<script>alert(1)') && !html.includes('<img src=x>'));
  assert.ok(V.toMarkdown(r).includes('범위 추정'));
});

test('CLI: 정상 실행 0, 입력 없음 2, 차단 시 1, --template 출력', () => {
  const { spawnSync } = require('child_process');
  const os = require('os');
  const bin = path.join(__dirname, '..', 'bin', 'valuation.js');
  const tmp = path.join(os.tmpdir(), `val-${process.pid}`);
  const stm = path.join(__dirname, '..', 'samples', 'finance', 'company.csv');
  assert.strictEqual(spawnSync('node', [bin, SAMPLE, '--statements', stm, '--out', tmp]).status, 0);
  assert.strictEqual(spawnSync('node', [bin]).status, 2);
  const bad = tmp + '-bad.json'; fs.writeFileSync(bad, JSON.stringify({ unit: '천원' }));
  assert.strictEqual(spawnSync('node', [bin, bad, '--out', tmp + 'b']).status, 1);
  assert.ok(JSON.parse(spawnSync('node', [bin, '--template']).stdout.toString()).ips);
  for (const s of ['.html', '.json', '.md']) { fs.rmSync(tmp + s, { force: true }); fs.rmSync(tmp + 'b' + s, { force: true }); }
  fs.rmSync(bad, { force: true });
});
