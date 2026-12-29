'use strict';
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { loadReference } = require('../src/gap/reference');
const { analyze } = require('../src/gap/analyze');
const { readCorpus } = require('../src/loader');

const REF = path.join(__dirname, '..', 'reference', 'standard-model.draft.json');
const run = async (inputs) => analyze(await loadReference(REF), (await readCorpus(inputs)).docs);

test('격차 분석: 배점 합계 불일치와 기준 미작성을 잡는다', async () => {
  const r = await run([
    { name: '평가표.csv', kind: 'csv', text: '평가항목,배점,평가기준\n성과,50,목표 달성률\n역량,30,\n태도,15,\n' },
    { name: '규정.txt', kind: 'text', text: '평가는 연 1회 실시하며 평가 결과는 성과급에 반영한다.' },
  ]);
  const h = Object.fromEntries(r.hypotheses.map((x) => [x.requirement, x]));
  assert.strictEqual(h.HR01.status, '불일치');
  assert.ok(h.HR01.evidence[0].includes('95'));
  assert.strictEqual(h.HR02.status, '부분');
  assert.strictEqual(h.HR07.status, '미확인'); // 이의신청 언급 없음 → "없다"가 아니라 "확인 안 됨"
  assert.ok(!h.HR08 && !h.HR09); // 성과급, 연 1회는 확인됨
});

test('격차 분석: 합계 100이고 기준이 모두 채워지면 HR01/HR02는 충족', async () => {
  const r = await run([{ name: 'ok.csv', kind: 'csv', text: '평가항목,배점,평가기준\n성과,60,a\n역량,40,b\n' }]);
  assert.ok(!r.hypotheses.some((x) => x.requirement === 'HR01' || x.requirement === 'HR02'));
});

test('기준 모델 검증: 알 수 없는 영역/점검방식은 거부한다', async () => {
  const fs = require('fs'), os = require('os');
  const bad = JSON.parse(fs.readFileSync(REF, 'utf8'));
  bad.requirements[0].check.type = 'magic';
  const f = path.join(os.tmpdir(), `bad-ref-${process.pid}.json`);
  fs.writeFileSync(f, JSON.stringify(bad));
  await assert.rejects(loadReference(f), /지원하지 않습니다/);
  bad.requirements[0].check.type = 'keyword';
  bad.requirements[0].domain = '없는영역';
  fs.writeFileSync(f, JSON.stringify(bad));
  await assert.rejects(loadReference(f), /정의되어 있지 않습니다/);
  fs.unlinkSync(f);
});
