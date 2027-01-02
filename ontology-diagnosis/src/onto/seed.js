'use strict';
/* FDE v6 사례 모델(객체·관계 CSV)을 상위 모델에 대응시켜 "무손실 수용"을 점검한다.
   FDE 객체는 개별 사실이 아니라 '객체 유형'이므로, 사례 그래프가 아니라 도메인 모듈(하위 유형과 관계 패턴)로 적재한다. */
const fs = require('fs');
const path = require('path');
const { parseCsv } = require('../adapters/table');
const DEFAULT_MAP = path.join(__dirname, '..', '..', 'knowledge', 'onto', 'seed-fde-v6.map.json');

function readCsv(file) {
  const rows = parseCsv(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  const head = rows[0].map((h) => String(h).trim());
  return rows.slice(1).filter((r) => r.some((c) => String(c).trim())).map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? '').trim()])));
}

function loadDomain(dir, M, mapFile = DEFAULT_MAP) {
  const map = JSON.parse(fs.readFileSync(mapFile, 'utf8'));
  const objs = readCsv(path.join(dir, 'Current_Objects_v6.csv'));
  const rels = readCsv(path.join(dir, 'Current_Relationships_v6.csv'));
  const problems = [];
  const byName = new Map();
  const subtypes = [];
  for (const o of objs) {
    const upper = map.objects[o.id];
    if (!upper) { problems.push({ severity: 'error', id: o.id, message: `${o.id}(${o.name}): 상위 유형 대응이 없습니다` }); continue; }
    if (!M.typeById.has(upper)) { problems.push({ severity: 'error', id: o.id, message: `${o.id}: 대응 유형 "${upper}"이 상위 모델에 없습니다` }); continue; }
    byName.set(o.case + '|' + o.name, o.id);
    subtypes.push({ id: o.id, case: o.case, name: o.name, upper, attrs: o.attributes.split('·'), modelStatus: o.model_status, approval: o.approval_status });
  }
  const sub = new Map(subtypes.map((s) => [s.id, s]));
  const patterns = [];
  for (const r of rels) {
    const m = map.relations[r.id];
    if (!m) { problems.push({ severity: 'error', id: r.id, message: `${r.id}: 상위 관계 대응이 없습니다` }); continue; }
    const rel = M.relById.get(m.rel);
    if (!rel) { problems.push({ severity: 'error', id: r.id, message: `${r.id}: 대응 관계 "${m.rel}"이 상위 모델에 없습니다` }); continue; }
    const [fromName, toName] = r.direction.split('→').map((s) => s.trim());
    const from = byName.get(r.case + '|' + fromName);
    const tos = m.to || [byName.get(r.case + '|' + toName)];
    if (!from) { problems.push({ severity: 'error', id: r.id, message: `${r.id}: 시작 객체 "${fromName}"을(를) 찾지 못했습니다` }); continue; }
    for (const to of tos) {
      if (!to || !sub.has(to)) { problems.push({ severity: 'error', id: r.id, message: `${r.id}: 끝 객체 "${toName}"을(를) 찾지 못했습니다` }); continue; }
      const fu = sub.get(from).upper, tu = sub.get(to).upper;
      if (!rel.domain.includes(fu) || !rel.range.includes(tu)) {
        problems.push({ severity: 'error', id: r.id, message: `${r.id}: "${rel.name}"은(는) ${fu}→${tu}를 허용하지 않습니다(${sub.get(from).name} → ${sub.get(to).name}). 상위 모델을 넓히거나 대응을 바꿔야 합니다` });
        continue;
      }
      patterns.push({ id: tos.length > 1 ? `${r.id}:${to}` : r.id, case: r.case, rel: m.rel, label: m.label || r.name, from, to, evidence: r.evidence || r['evidence refs'] || '', modelStatus: r.model_status, approval: r.approval_status });
    }
  }
  // 상위 모델이 요구하는 필수 관계를 FDE 모델이 갖추지 않은 곳 → 상위 모델 대비 FDE 모델의 공백(발견)
  const gaps = [];
  for (const c of M.constraints || []) {
    for (const s of subtypes.filter((x) => x.upper === c.type)) {
      const has = patterns.some((p) => [].concat(c.require.rel).includes(p.rel) && (c.require.dir === 'out' ? p.from : p.to) === s.id);
      if (!has) gaps.push({ constraint: c.id, id: s.id, case: s.case, name: s.name, message: `${s.id} ${s.name}: ${c.message}` });
    }
  }
  const loose = patterns.filter((p) => p.rel === 'associated_with');
  const errors = problems.filter((p) => p.severity === 'error');
  return {
    ok: errors.length === 0,
    counts: { objects: subtypes.length, sourceObjects: objs.length, relations: patterns.length, sourceRelations: rels.length },
    subtypes, patterns, problems, gaps,
    looseShare: patterns.length ? loose.length / patterns.length : 0,
    loose: loose.map((p) => p.id),
    status: { model: [...new Set(subtypes.map((s) => s.modelStatus))], approval: [...new Set(subtypes.map((s) => s.approval))] },
  };
}

function coverageMarkdown(c) {
  const L = ['# 상위 모델의 FDE v6 수용 점검', '', '> FDE v6은 "검토안·미승인" 교육용 가상 사례입니다. 이 점검은 **구조 수용 여부**만 보며 모델의 현실 타당성을 보증하지 않습니다.', ''];
  L.push(`- 객체 ${c.counts.objects}/${c.counts.sourceObjects} 수용, 관계 ${c.counts.relations} 패턴(원본 ${c.counts.sourceRelations}행)`);
  L.push(`- 결과: ${c.ok ? '**무손실 수용**(대응 실패 0건)' : `**수용 실패 ${c.problems.filter((p) => p.severity === 'error').length}건**`}`);
  L.push(`- 특정 관계 유형이 아닌 "연결된다(associated_with)"로 받은 관계: ${c.loose.length}건 (${(c.looseShare * 100).toFixed(0)}%) — 높으면 상위 관계 유형이 부족하다는 신호`);
  if (c.problems.length) { L.push('', '## 수용 실패'); for (const p of c.problems) L.push(`- ${p.message}`); }
  if (c.gaps.length) { L.push('', '## 상위 모델 대비 FDE 모델의 공백(필수 관계 없음)'); for (const g of c.gaps) L.push(`- ${g.message}`); }
  return L.join('\n') + '\n';
}
module.exports = { loadDomain, coverageMarkdown, readCsv };
