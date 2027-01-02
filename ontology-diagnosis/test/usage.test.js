'use strict';
/* USAGE.md에 적힌 명령이 실제로 동작하는지 샘플로 실행해 확인한다 (문서가 낡는 것을 막는 테스트) */
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { spawnSync } = require('child_process');

const R = (...p) => path.join(__dirname, '..', ...p);
const run = (bin, ...a) => spawnSync('node', [R('bin', bin), ...a], { encoding: 'utf8', cwd: R() });
const out = path.join(os.tmpdir(), `usage-${process.pid}`);
const clean = () => { for (const e of fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(`usage-${process.pid}`))) fs.rmSync(path.join(os.tmpdir(), e), { force: true, recursive: true }); };
test.after(clean);

test('USAGE.md에 나온 모든 bin/*.js 명령 형태가 샘플로 성공한다', () => {
  const doc = fs.readFileSync(R('USAGE.md'), 'utf8');
  const cases = [
    ['problem.js', R('samples/quality/defects.csv'), '--target', '1%', '--problem', '도장 불량', '--out', out + '1'],
    ['problem.js', R('samples/quality/defects.csv'), '--flow', R('samples/flow/process-log.csv'), '--calendar', '월-일 00:00-24:00', '--out', out + '2'],
    ['problem.js', R('samples/quality/defects.csv'), '--docs', R('samples/gap/company-eval.csv'), R('samples/gap/company-policy.txt'), '--out', out + '3'],
    ['problem.js', '--type', '제도', R('samples/gap/company-eval.csv'), R('samples/gap/company-policy.txt'), '--out', out + '4'],
    ['problem.js', R('samples/quality/defects.csv'), '--answers-template', out + '-a.json', '--out', out + '5'],
    ['flow.js', R('samples/flow/process-log.csv'), '--calendar', '월-금 08:00-17:00', '--out', out + '6'],
    ['finance.js', R('samples/finance/company.csv'), '--benchmark', R('samples/finance/benchmark.EXAMPLE-NOT-REAL.csv'), '--out', out + '7'],
    ['valuation.js', R('samples/valuation/assumptions.EXAMPLE-NOT-REAL.json'), '--statements', R('samples/finance/company.csv'), '--out', out + '8'],
    ['diagnose.js', R('samples/flawed.ttl'), '--text', '고양이는 동물의 일종이다.', '--out', out + '9'],
    ['template.js', 'all', path.join(os.tmpdir(), `usage-${process.pid}-tpl`)],
    ['kb.js', 'check', R('knowledge/defect-causes.draft.json')],
  ];
  for (const c of cases) {
    const r = run(...c);
    assert.ok(r.status === 0 || (c[0] === 'diagnose.js' && r.status === 1), `${c[0]} ${c.slice(1, 3).join(' ')} → status ${r.status}\n${r.stderr}`);
  }
  // 문서가 언급한 명령 파일이 모두 존재하는지
  for (const m of doc.matchAll(/bin\/([a-z-]+\.js)/g)) assert.ok(fs.existsSync(R('bin', m[1])), `USAGE.md가 없는 명령을 언급: ${m[1]}`);
  // 문서가 쓰는 옵션이 해당 CLI의 도움말에 있는지
  const opts = { 'problem.js': ['--target', '--flow', '--calendar', '--docs', '--type', '--answers', '--answers-template', '--kb', '--problem'], 'flow.js': ['--calendar'], 'finance.js': ['--benchmark', '--no-causes'], 'valuation.js': ['--statements', '--template'] };
  for (const [bin, list] of Object.entries(opts)) { const h = run(bin, '--help').stdout; for (const o of list) assert.ok(h.includes(o), `${bin} 도움말에 ${o} 없음`); }
  assert.ok(!doc.includes('--assumptions'), '존재하지 않는 --assumptions 옵션');
});
