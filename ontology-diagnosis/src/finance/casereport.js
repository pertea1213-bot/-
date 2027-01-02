'use strict';
/*
 * 재무 진단 사례 보고서(기승전결): 배경 → 문제 → 위치 → 원인 가설(1순위 + 대안 2) → 해법 → 한계.
 * 기존 재무 비율 진단(run)과 원인 후보 순위(rank)를 한 흐름으로 묶는다. 새 판정 규칙을 만들지 않는다.
 * 원인 가설마다 "어떤 확인 결과가 나오면 기각되는가"를 붙인다(확인 질문 = 기각 조건의 출발점).
 */
const { DEFS } = require('./ratios');

const SEV = { 미흡: 2, 주의: 1 };
const defBy = new Map(DEFS.map((d) => [d.name, d]));

/** 비율 → 그 비율을 만든 계정(표준 계정명·당기·전기·증감%) */
function accountsFor(rep, metric) {
  const need = (defBy.get(metric) || {}).need || [];
  const norm = (s) => String(s).replace(/\s/g, '');
  return rep.mapping.filter((m) => need.some((n) => norm(n) === norm(m.std))).map((m) => ({
    account: m.std, cur: m.cur, prior: m.prior,
    changePct: m.prior ? Math.round(((m.cur - m.prior) / Math.abs(m.prior)) * 1000) / 10 : null,
  }));
}

function build({ rep, ranked, company = '(가상 기업)' }) {
  const bad = rep.ratios.filter((r) => r.benchmark && SEV[r.status]).sort((a, b) => SEV[b.status] - SEV[a.status] || (a.rel ?? 0) - (b.rel ?? 0));
  const good = rep.ratios.filter((r) => r.benchmark && r.status === '유리').map((r) => r.name);
  const top = ranked && ranked.top ? ranked.top : [];
  const hyp = top.slice(0, 3).map((c, i) => ({
    rank: i + 1, role: i === 0 ? '가장 그럴듯한 원인' : `대안 가설 ${i}`, causeId: c.causeId, name: c.name, strength: c.strength,
    evidence: c.signals.map((s) => s.fact || s.label),
    refutedIf: (c.questions || []).slice(0, 3).map((q) => q.q),
    directions: (c.directions || []).slice(0, 3).map((d) => d.action || d),
  }));
  const limits = [
    '원인 후보는 초안 지식베이스에서 기준 대비 이탈 지표로 끌어낸 것이며 확정이 아니다. 증거 강도는 상대 표시이며 확률이 아니다.',
    '비교 기준이 실제 통계가 아니거나 업종이 다르면 판정이 달라진다.',
    '재무제표만으로는 원인 계정의 내부 사정(거래처·제품·공정)을 알 수 없다. 기각 조건의 확인이 진단의 마지막 단계다.',
  ];
  if (rep.warnings.some((w) => /예시값/.test(w))) limits.unshift('⚠ 기준표가 예시값(실제 통계 아님)이다. 실사용·제출 금지.');
  return {
    company, blocked: rep.blocked,
    background: { benchmark: `${rep.benchmark.industry} / ${rep.benchmark.size}`, years: rep.benchmark.years, units: rep.units },
    problem: { deviations: bad.map((r) => ({ metric: r.name, value: r.value, unit: r.unit, benchmark: r.benchmark.value, status: r.status })), healthy: good },
    location: bad.slice(0, 4).map((r) => ({ metric: r.name, accounts: accountsFor(rep, r.name) })),
    causes: hyp, limits,
  };
}

function toMarkdown(c) {
  const L = [`# ${c.company} 재무 진단 보고서`, ''];
  if (c.blocked) return L.concat(['입력 검증 오류로 진단하지 않았다.']).join('\n') + '\n';
  L.push('## 1. 배경', `- 비교 기준: ${c.background.benchmark}${c.background.years.length ? ` (${c.background.years.join(',')}년)` : ''}`);
  L.push('', '## 2. 문제 — 기준에서 벗어난 지표');
  if (!c.problem.deviations.length) L.push('- 기준 대비 주의·미흡 지표 없음. 원인 분석 대상이 없다.');
  c.problem.deviations.forEach((d) => L.push(`- ${d.metric}: ${d.value}${d.unit} (기준 ${d.benchmark}${d.unit}) → ${d.status}`));
  if (c.problem.healthy.length) L.push(`- 양호: ${c.problem.healthy.join(', ')}`);
  L.push('', '## 3. 위치 — 어느 계정에서 생겼나');
  c.location.forEach((l) => L.push(`- ${l.metric}: ${l.accounts.map((a) => `${a.account} ${a.prior ?? '-'}→${a.cur}${a.changePct !== null ? `(${a.changePct > 0 ? '+' : ''}${a.changePct}%)` : ''}`).join(', ') || '계정 정보 없음'}`));
  L.push('', '## 4. 원인 가설');
  if (!c.causes.length) L.push('- 제시할 원인 후보 없음');
  c.causes.forEach((h) => {
    L.push(`### ${h.role}: ${h.name} (증거 강도 ${h.strength})`, `- 근거: ${h.evidence.join(' / ')}`);
    h.refutedIf.forEach((q) => L.push(`- 기각 조건 확인: ${q}`));
  });
  L.push('', '## 5. 해법 방향(가설이 확인된 경우)');
  c.causes.forEach((h) => h.directions.forEach((d) => L.push(`- [${h.name}] ${d}`)));
  L.push('', '## 6. 한계'); c.limits.forEach((x) => L.push(`- ${x}`));
  return L.join('\n') + '\n';
}

module.exports = { build, toMarkdown, accountsFor };
