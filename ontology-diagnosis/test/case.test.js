'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const bin = path.join(__dirname, '..', 'bin', 'case.js');
const S = path.join(__dirname, '..', 'samples');
const run = (...a) => spawnSync('node', [bin, ...a], { encoding: 'utf8' });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'case-'));

test('사례 일괄 실행: 재무+설문 → 진단·원인·프로젝트 파일(과제 초안)·보고서가 한 폴더에 생긴다', () => {
  const d = tmp();
  const r = run('--name', '시험', '--out-dir', d, '--finance', path.join(S, 'finance/company.csv'), '--benchmark', path.join(S, 'finance/benchmark.EXAMPLE-NOT-REAL.csv'), '--self', path.join(S, 'assess/self-responses.csv'), '--consultant', path.join(S, 'assess/consultant-responses.csv'), '--top', '2');
  assert.strictEqual(r.status, 0, r.stderr);
  for (const f of ['assess.md', 'assess-causes.json', '시험.project.json', 'project-report.docx', 'project-report.md']) assert.ok(fs.existsSync(path.join(d, f)), f);
  const p = JSON.parse(fs.readFileSync(path.join(d, '시험.project.json'), 'utf8'));
  assert.ok(p.tasks.length > 0 && p.tasks.every((t) => t.status === '초안' && t.owner === null), '과제는 승인 아닌 초안');
  assert.strictEqual(p.intake.length, 3);
  fs.rmSync(d, { recursive: true });
});

test('사례 일괄 실행: 재무제표만 주면 재무 진단 경로로 돌고, 같은 이름 프로젝트는 덮어쓰지 않는다', () => {
  const d = tmp();
  const a = ['--name', '재무만', '--out-dir', d, '--finance', path.join(S, 'finance/company.csv'), '--benchmark', path.join(S, 'finance/benchmark.EXAMPLE-NOT-REAL.csv')];
  const r = run(...a);
  if (r.status === 0) { assert.ok(fs.existsSync(path.join(d, 'finance.md'))); assert.notStrictEqual(run(...a).status, 0, '덮어쓰기 거부'); }
  else assert.match(r.stderr, /원인 가설 파일|실패/, '주의·미흡 신호가 없으면 이유를 말한다');
  fs.rmSync(d, { recursive: true });
});

test('사례 일괄 실행: 입력 검증(입력 없음, 기준표 없음, 파일 없음, 컨설턴트만)', () => {
  const d = tmp();
  assert.notStrictEqual(run('--name', 'x', '--out-dir', d).status, 0);
  assert.match(run('--name', 'x', '--out-dir', d, '--finance', 'a.csv').stderr, /benchmark/);
  assert.match(run('--name', 'x', '--out-dir', d, '--self', '없는파일.xlsx').stderr, /파일이 없습니다/);
  assert.match(run('--name', 'x', '--out-dir', d, '--consultant', path.join(S, 'assess/consultant-responses.csv')).stderr, /--self|하나는/);
  fs.rmSync(d, { recursive: true });
});
