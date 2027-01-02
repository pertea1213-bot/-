'use strict';
/* 직무 로직 명세서(Job Logic Spec) 검증.
   명세서가 코드·지식과 어긋나면(없는 패턴, 정의되지 않은 유형·관계, 기준 없는 격차 진단) 오류로 알린다.
   또한 "기준 대기" 상태(사용자가 줄 입력이 없음)를 막힘으로 집계한다. */
const REQ = ['id', 'name', 'domain', 'status', 'question', 'inputs', 'ontology', 'findings', 'confirm', 'outputs', 'limits'];
const SUPPLIER = ['사용자', '내장', '공개'];
const KIND = ['파일', '표준', '기준표', '응답'];

function checkJob(job, { model, patterns, judgementNames } = {}) {
  const errors = [], warnings = [], blocked = [];
  const E = (m) => errors.push(m);
  for (const k of REQ) if (job[k] === undefined) E(`필수 항목 없음: ${k}`);
  if (errors.length) return { ok: false, errors, warnings, blocked };
  for (const i of job.inputs) {
    if (!SUPPLIER.includes(i.supplier)) E(`입력 ${i.id}: 공급자는 ${SUPPLIER.join('/')} 중 하나여야 합니다`);
    if (!KIND.includes(i.kind)) E(`입력 ${i.id}: 종류는 ${KIND.join('/')} 중 하나여야 합니다`);
    if (i.provided === false) blocked.push(`${i.id}(${i.desc}) — ${i.supplier} 제공 대기`);
    if (i.supplier === '내장' && !i.source) E(`입력 ${i.id}: 내장 기준은 출처를 적어야 합니다`);
  }
  if (model) {
    const types = new Set(model.types.map((t) => t.id)), rels = new Set(model.relations.map((r) => r.id)), cons = new Set((model.constraints || []).map((c) => c.id));
    for (const t of job.ontology.types) if (!types.has(t)) E(`정의되지 않은 유형: ${t}`);
    for (const r of job.ontology.relations) if (!rels.has(r)) E(`정의되지 않은 관계: ${r}`);
    for (const c of job.findings.violations) if (!cons.has(c)) E(`정의되지 않은 제약: ${c}`);
  }
  if (patterns) {
    const ids = new Set(patterns.map((p) => p.id));
    for (const p of job.findings.patterns) if (!ids.has(p)) E(`없는 패턴: ${p}`);
  }
  if (judgementNames) for (const j of job.ontology.judgements) if (!judgementNames.has(j)) E(`코드가 만들지 않는 산출: ${j}`);
  const needStd = job.findings.standards.length > 0;
  const stdInput = job.inputs.find((i) => i.kind === '표준');
  if (needStd && !stdInput) E('표준 격차 진단을 쓰는데 표준 입력이 없습니다');
  if (!needStd && stdInput && stdInput.provided === false) warnings.push('표준 입력이 아직 없어 표준 격차 진단은 꺼져 있습니다');
  if (!job.limits.length) E('한계를 한 줄 이상 적어야 합니다');
  return { ok: !errors.length, errors, warnings, blocked };
}
module.exports = { checkJob, REQ };
