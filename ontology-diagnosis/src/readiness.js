'use strict';

const clamp = (x) => Math.max(0, Math.min(100, x));
const LEVELS = ['1 초기', '2 인식', '3 정의', '4 관리', '5 최적화'];
const levelOf = (s) => (s >= 85 ? 5 : s >= 70 ? 4 : s >= 50 ? 3 : s >= 30 ? 2 : 1);

const SURVEY_TEMPLATE = {
  _설명: '각 문항에 score를 1(전혀 아니다)~5(완전히 그렇다)로 입력하세요. null이면 미응답으로 처리합니다.',
  questions: [
    { id: 'G1', dimension: '거버넌스', text: '온톨로지(표준 용어)의 책임자와 변경 승인 절차가 명시되어 있다', score: null },
    { id: 'G2', dimension: '거버넌스', text: '용어/개념 변경 이력이 기록되고 버전이 관리된다', score: null },
    { id: 'U1', dimension: '활용', text: '온톨로지를 실제 업무(검색, 매핑, 분석, 보고)에 사용하는 사례가 2개 이상 있다', score: null },
    { id: 'U2', dimension: '활용', text: '활용 성과를 측정하는 지표가 있다', score: null },
    { id: 'D1', dimension: '데이터', text: '핵심 업무 용어의 정의가 문서화되어 있고 조직 내에서 합의되었다', score: null },
    { id: 'D2', dimension: '데이터', text: '서로 다른 시스템/부서의 용어를 매핑하는 기준이 있다', score: null },
    { id: 'T1', dimension: '기술', text: '온톨로지를 저장·조회할 도구(그래프 DB, 스프레드시트 표준 양식 등)가 정해져 있다', score: null },
    { id: 'P1', dimension: '인력', text: '온톨로지를 모델링·검수할 수 있는 담당 인력이 있다', score: null },
  ],
};

function surveyScore(survey) {
  if (!survey || !Array.isArray(survey.questions)) return null;
  const answered = survey.questions.filter((q) => Number.isFinite(q.score) && q.score >= 1 && q.score <= 5);
  if (!answered.length) return null;
  const dims = {};
  for (const q of answered) (dims[q.dimension || '기타'] ||= []).push(q.score);
  const dimScores = Object.fromEntries(Object.entries(dims).map(([d, a]) => [d, clamp(((a.reduce((x, y) => x + y, 0) / a.length) - 1) / 4 * 100)]));
  const overall = Object.values(dimScores).reduce((a, b) => a + b, 0) / Object.keys(dimScores).length;
  return { overall, dimScores, answered: answered.length, total: survey.questions.length };
}

function assess(g, diag, cfg, survey) {
  const { metrics: m, issues, _internal } = diag;
  const N = Math.max(1, m.nodes);
  const involved = (sev) => new Set(issues.filter((i) => i.severity === sev).flatMap((i) => i.nodes.map((n) => n.id)));
  const errN = involved('error').size, warnN = involved('warn').size;
  const structure = clamp(100 * (1 - Math.min(1, (errN / N) * 2 + (warnN / N) * 0.5)));
  const definition = clamp(100 * m.defCoverage);
  const relTypeScore = Math.min(1, Math.max(0, m.relTypes - 1) / 4);
  const nonHierShare = Math.min(1, m.nonHierEdges / Math.max(1, N * 0.5));
  const relations = clamp(50 * relTypeScore + 50 * nonHierShare);

  // 최대 연결 성분 비중
  const adj = new Map();
  for (const n of _internal.live) adj.set(n.id, []);
  for (const e of g.edges) { adj.get(e.from)?.push(e.to); adj.get(e.to)?.push(e.from); }
  const seen = new Set(); let best = 0;
  for (const id of adj.keys()) {
    if (seen.has(id)) continue;
    let size = 0; const q = [id]; seen.add(id);
    while (q.length) { const v = q.pop(); size++; for (const w of adj.get(v) || []) if (!seen.has(w) && adj.has(w)) { seen.add(w); q.push(w); } }
    best = Math.max(best, size);
  }
  const connectivity = clamp(100 * best / Math.max(1, adj.size));

  const styleCounts = Object.values(m.styles);
  const styled = styleCounts.reduce((a, b) => a + b, 0);
  const dominance = styled ? Math.max(...styleCounts) / styled : 1;
  const dupPenalty = issues.filter((i) => i.rule === 'R08' || i.rule === 'R09').reduce((a, i) => a + i.count, 0) / N;
  const naming = clamp(100 * (dominance - Math.min(0.5, dupPenalty)));

  const declared = [...g.nodes.values()].filter((n) => n.declared).length;
  const structuredShare = [...g.nodes.values()].filter((n) => n.origins.has('structured')).length / N;
  const provenance = clamp(100 * (0.6 * declared / N + 0.4 * structuredShare));

  const dims = { structure, definition, relations, connectivity, naming, provenance };
  const w = cfg.weights;
  const data = Object.entries(dims).reduce((a, [k, v]) => a + v * w[k], 0) / Object.values(w).reduce((a, b) => a + b, 0);

  const sv = surveyScore(survey);
  const overall = sv ? cfg.dataShare * data + (1 - cfg.dataShare) * sv.overall : data;
  const limits = [];
  if (!sv) limits.push('조직 준비도(거버넌스·활용·인력)는 데이터만으로 측정할 수 없어 점수에서 제외했습니다. 설문(--survey)을 입력하면 반영됩니다.');
  if (m.nodes < 20) limits.push(`노드 ${m.nodes}개 규모라 점수의 변동성이 큽니다.`);
  if ([...g.nodes.values()].every((n) => n.origins.size === 1 && n.origins.has('nl'))) limits.push('모든 데이터가 자연어 추출 결과라 점수는 추정치입니다.');

  return {
    dims: Object.fromEntries(Object.entries(dims).map(([k, v]) => [k, Math.round(v)])),
    dataScore: Math.round(data),
    survey: sv && { ...sv, overall: Math.round(sv.overall), dimScores: Object.fromEntries(Object.entries(sv.dimScores).map(([k, v]) => [k, Math.round(v)])) },
    overall: Math.round(overall),
    level: levelOf(overall),
    levelName: LEVELS[levelOf(overall) - 1],
    limits,
  };
}

module.exports = { assess, SURVEY_TEMPLATE, LEVELS };
