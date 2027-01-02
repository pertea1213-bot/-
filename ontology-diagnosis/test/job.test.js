'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { checkJob } = require('../src/onto/job');
const { load, loadPatterns } = (() => { const m = require('../src/onto/model'); return { load: m.load, loadPatterns: require('../src/onto/diagnose').loadPatterns }; })();
const { DEFS } = require('../src/finance/ratios');
const M = load();
const J = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'jobs', f), 'utf8'));
const ctx = { model: M, patterns: loadPatterns().patterns || loadPatterns(), judgementNames: new Set([...DEFS.map((d) => d.name), '영업이익 증감 분해', '현금성 자산 변동', '설문 영역 점검: 인사', ...require('../src/onto/recovery').JUDGEMENT_NAMES]) };

test('재무분석 명세서: 코드·패턴·모델과 일치하고 막힌 입력이 없다', () => {
  const r = checkJob(J('finance-analysis.job.json'), ctx);
  assert.ok(r.ok, r.errors.join('; '));
  assert.deepStrictEqual(r.blocked, []);
});

test('평가(인사) 명세서: 같은 틀로 표현되며 표준·제도문서·응답 입력이 막힘으로 집계된다', () => {
  const r = checkJob(J('hr-appraisal.job.json'), ctx);
  assert.ok(r.ok, r.errors.join('; '));
  assert.strictEqual(r.blocked.length, 3);
  assert.ok(r.warnings.some((w) => /표준 격차 진단은 꺼져/.test(w)));
});

test('명세서 검증기는 없는 패턴·미정의 관계·출처 없는 내장 기준·표준 없는 격차 진단을 잡는다', () => {
  const j = JSON.parse(JSON.stringify(J('finance-analysis.job.json')));
  j.findings.patterns.push('P-NOPE'); j.ontology.relations.push('no_rel'); j.inputs[1].source = '';
  j.findings.standards = ['STD-X'];
  const r = checkJob(j, ctx);
  assert.ok(!r.ok);
  for (const re of [/없는 패턴: P-NOPE/, /정의되지 않은 관계: no_rel/, /출처를 적어야/, /표준 입력이 없습니다/]) assert.ok(r.errors.some((e) => re.test(e)), String(re));
});

test('모든 재무 패턴(F-)은 재무분석 명세서에, 모든 설문 패턴(S-·X-)은 평가 명세서에 등록되어 있다(명세서 밖의 패턴 방지)', () => {
  const ps = ctx.patterns.map((p) => p.id);
  const fin = J('finance-analysis.job.json').findings.patterns, hr = J('hr-appraisal.job.json').findings.patterns;
  for (const id of ps.filter((x) => x.startsWith('F-'))) assert.ok(fin.includes(id), id);
  const cross = ps.filter((x) => x.startsWith('S-') || x.startsWith('X-HR'));
  for (const id of cross) assert.ok(hr.includes(id), id);
});

test('회생 직무 명세서는 통과하고, 입력 2건이 막혀 있으며, R- 패턴이 모두 명세서에 들어 있다', () => {
  const job = J('recovery-ctp.job.json');
  const r = checkJob(job, ctx);
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.strictEqual(r.blocked.length, 2);
  const all = (ctx.patterns.patterns || ctx.patterns).map((p) => p.id).filter((id) => id.startsWith('R-'));
  assert.deepStrictEqual([...job.findings.patterns].sort(), all.sort());
});
