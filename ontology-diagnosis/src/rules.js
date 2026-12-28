'use strict';
const { normKey, dice, truncate } = require('./util');

const RULES = {
  R01: ['자기 참조', 'error', 'quality'],
  R02: ['상위-하위 순환', 'error', 'quality'],
  R03: ['부분-전체 순환', 'error', 'quality'],
  R04: ['중복 식별자', 'error', 'quality'],
  R05: ['미선언 참조', 'warn', 'quality'],
  R06: ['배타 클래스 동시 소속', 'error', 'quality'],
  R07: ['관계 충돌', 'error', 'quality'],
  R08: ['표기만 다른 중복 개념', 'warn', 'structure'],
  R09: ['유사 개념 후보', 'info', 'structure'],
  R10: ['고아 노드', 'warn', 'structure'],
  R11: ['정의 누락', 'info', 'structure'],
  R12: ['다중 상위(다중 상속)', 'info', 'structure'],
  R13: ['과도한 분기', 'warn', 'structure'],
  R14: ['계층 깊이 불균형', 'info', 'structure'],
  R15: ['분절된 계층(루트 과다)', 'warn', 'structure'],
  R16: ['명명 규칙 불일치', 'warn', 'structure'],
  R17: ['비계층 관계 부재', 'info', 'structure'],
  R18: ['자연어 추출 저신뢰/미해석', 'info', 'quality'],
  R19: ['규모 부족', 'info', 'readiness'],
};

function style(label) {
  if (/[\p{Script=Hangul}]/u.test(label)) return null; // 한글은 대소문자/구분자 스타일 비교 대상 아님
  if (!/[A-Za-z]/.test(label)) return null;
  if (/\s/.test(label)) return 'space separated';
  if (/_/.test(label)) return /^[A-Z0-9_]+$/.test(label) ? 'UPPER_SNAKE' : 'snake_case';
  if (/-/.test(label)) return 'kebab-case';
  if (/^[A-Z0-9]+$/.test(label) && label.length > 1) return 'UPPER';
  if (/^[a-z][a-z0-9]*[A-Z]/.test(label)) return 'camelCase';
  if (/^[A-Z][a-z0-9]*[A-Z]/.test(label) || /^[A-Z][a-z0-9]+$/.test(label)) return 'PascalCase';
  return 'lowercase';
}

function diagnose(g, cfg) {
  const T = cfg.thresholds;
  const issues = [];
  const off = new Set(cfg.disabled || []);
  const nodes = [...g.nodes.values()];
  const label = (id) => g.nodes.get(id)?.label ?? id;
  const onlyNl = (id) => {
    const n = g.nodes.get(id);
    return n && n.origins.size === 1 && n.origins.has('nl');
  };

  const add = (rule, ids, message, suggestion, edges = [], extra = {}) => {
    if (off.has(rule)) return;
    const [title, base, category] = RULES[rule];
    const nl = edges.some((e) => e.origin === 'nl') || (ids.length > 0 && ids.every(onlyNl));
    let severity = extra.severity || base;
    if (nl && severity === 'error') severity = 'warn'; // 추정 데이터로는 error를 확정하지 않는다
    issues.push({
      rule, title, category, severity, basis: nl ? 'nl' : 'structured',
      message, suggestion, count: ids.length,
      nodes: ids.slice(0, T.maxListed).map((id) => ({ id, label: label(id) })),
      truncated: Math.max(0, ids.length - T.maxListed),
    });
  };

  const byRel = (rel) => g.edges.filter((e) => e.rel === rel);
  const sub = byRel('subClassOf');
  const part = byRel('partOf');
  const parentsOf = new Map(), childrenOf = new Map();
  for (const e of sub) {
    if (e.from === e.to) continue;
    (parentsOf.get(e.from) || parentsOf.set(e.from, new Set()).get(e.from)).add(e.to);
    (childrenOf.get(e.to) || childrenOf.set(e.to, new Set()).get(e.to)).add(e.from);
  }

  // R01 자기 참조
  for (const e of g.edges) {
    if (e.from === e.to && e.rel !== 'equivalent') {
      add('R01', [e.from], `"${label(e.from)}"이(가) 자기 자신과 ${e.rel} 관계입니다.`, '해당 간선을 삭제하거나 대상 개념을 바로잡으세요.', [e]);
    }
  }

  // R02/R03 순환 (Tarjan SCC)
  const sccs = (edges) => {
    const adj = new Map();
    for (const e of edges) if (e.from !== e.to) (adj.get(e.from) || adj.set(e.from, []).get(e.from)).push(e.to);
    let idx = 0; const index = new Map(), low = new Map(), on = new Set(), st = [], out = [];
    const visit = (root) => {
      const work = [[root, 0]];
      index.set(root, idx); low.set(root, idx); idx++; st.push(root); on.add(root);
      while (work.length) {
        const top = work[work.length - 1];
        const [v] = top;
        const nbrs = adj.get(v) || [];
        if (top[1] < nbrs.length) {
          const w = nbrs[top[1]++];
          if (!index.has(w)) { index.set(w, idx); low.set(w, idx); idx++; st.push(w); on.add(w); work.push([w, 0]); }
          else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w)));
        } else {
          work.pop();
          if (work.length) { const u = work[work.length - 1][0]; low.set(u, Math.min(low.get(u), low.get(v))); }
          if (low.get(v) === index.get(v)) {
            const comp = []; let w;
            do { w = st.pop(); on.delete(w); comp.push(w); } while (w !== v);
            if (comp.length > 1) out.push(comp);
          }
        }
      }
    };
    for (const v of adj.keys()) if (!index.has(v)) visit(v);
    return out;
  };
  for (const [rule, edges, nm] of [['R02', sub, '상위-하위'], ['R03', part, '부분-전체']]) {
    for (const comp of sccs(edges)) {
      const set = new Set(comp);
      add(rule, comp, `${nm} 관계가 순환합니다: ${comp.slice(0, 6).map(label).join(' → ')}${comp.length > 6 ? ' …' : ''}`,
        '순환을 이루는 간선 중 방향이 잘못된 것을 찾아 뒤집거나 삭제하세요.', edges.filter((e) => set.has(e.from) && set.has(e.to)));
    }
  }

  // R04 중복 식별자
  const dupSeen = new Set();
  for (const d of g.dupIds) {
    const k = d.src + '\0' + d.id;
    if (dupSeen.has(k)) continue;
    dupSeen.add(k);
    add('R04', [d.id], `식별자 "${label(d.id)}"가 ${d.src} 안에서 두 번 이상 선언되었습니다.`, '식별자(코드)를 고유하게 부여하거나 중복 행을 병합하세요.');
  }

  // R05 미선언 참조 (구조화 입력에서만)
  const undeclared = nodes.filter((n) => !n.declared && n.origins.has('structured') && !n.origins.has('nl'));
  if (undeclared.length) {
    add('R05', undeclared.map((n) => n.id), `참조되지만 정의(선언)되지 않은 개념이 ${undeclared.length}개 있습니다.`,
      '해당 개념의 정의 행/선언을 추가하거나, 오타라면 참조를 수정하세요.');
  }

  // 조상 계산
  const ancMemo = new Map();
  const ancestors = (id, seen = new Set()) => {
    if (ancMemo.has(id)) return ancMemo.get(id);
    const out = new Set();
    seen.add(id);
    for (const p of parentsOf.get(id) || []) {
      out.add(p);
      if (!seen.has(p)) for (const a of ancestors(p, seen)) out.add(a);
    }
    seen.delete(id);
    ancMemo.set(id, out);
    return out;
  };

  // R06 배타 클래스 동시 소속
  const disjoint = new Map();
  for (const e of byRel('disjoint')) disjoint.set(e.from + '\0' + e.to, e);
  const isDisjoint = (a, b) => disjoint.get(a < b ? a + '\0' + b : b + '\0' + a);
  if (disjoint.size) {
    const classesOf = (id) => {
      const s = new Set([id, ...ancestors(id)]);
      for (const e of g.edges) if (e.rel === 'instanceOf' && e.from === id) { s.add(e.to); for (const a of ancestors(e.to)) s.add(a); }
      return [...s];
    };
    for (const n of nodes) {
      const cls = classesOf(n.id);
      for (let i = 0; i < cls.length; i++) for (let j = i + 1; j < cls.length; j++) {
        const d = isDisjoint(cls[i], cls[j]);
        if (d) add('R06', [n.id, cls[i], cls[j]], `"${label(n.id)}"이(가) 서로 배타적인 "${label(cls[i])}"와 "${label(cls[j])}"에 동시에 속합니다.`,
          '둘 중 하나의 소속을 제거하거나 배타 선언을 재검토하세요.', [d]);
      }
    }
  }

  // R07 관계 충돌
  const pairRels = new Map();
  for (const e of g.edges) {
    const k = [e.from, e.to].sort().join('\0');
    (pairRels.get(k) || pairRels.set(k, []).get(k)).push(e);
  }
  for (const es of pairRels.values()) {
    const rels = new Set(es.map((e) => e.rel));
    const has = (r) => rels.has(r);
    const bad = (has('subClassOf') && has('partOf')) || (has('subClassOf') && has('disjoint')) || (has('equivalent') && has('disjoint'));
    if (bad) add('R07', [es[0].from, es[0].to], `"${label(es[0].from)}"와 "${label(es[0].to)}" 사이에 양립할 수 없는 관계가 함께 있습니다: ${[...rels].join(' + ')}`,
      '하나의 관계로 정리하세요 (예: 상위-하위인지 부분-전체인지 결정).', es);
  }

  // R08 표기만 다른 중복, R09 유사 개념 후보
  const live = nodes.filter((n) => n.type !== 'property');
  const keyed = live.map((n) => ({ n, k: normKey(n.label) })).filter((x) => x.k.length > 0);
  const groups = new Map();
  for (const x of keyed) (groups.get(x.k) || groups.set(x.k, []).get(x.k)).push(x.n);
  const exact = new Set();
  for (const [, arr] of groups) {
    if (arr.length > 1) {
      arr.forEach((n) => exact.add(n.id));
      add('R08', arr.map((n) => n.id), `표기만 다른 동일 개념으로 보입니다: ${arr.map((n) => `"${n.label}"`).join(', ')}`,
        '하나를 표준 용어로 정하고 나머지는 동의어(equivalent)로 연결하거나 병합하세요.');
    }
  }
  const sorted = [...keyed].sort((a, b) => (a.k < b.k ? -1 : 1));
  const win = sorted.length > 1500 ? 40 : sorted.length;
  const near = [];
  for (let i = 0; i < sorted.length && near.length < 200; i++) {
    for (let j = i + 1; j < Math.min(sorted.length, i + 1 + win); j++) {
      const a = sorted[i], b = sorted[j];
      if (a.k === b.k || Math.abs(a.k.length - b.k.length) > 4) continue;
      if (exact.has(a.n.id) && exact.has(b.n.id)) continue;
      const sim = dice(a.k, b.k);
      if (sim >= T.nearDupSim) near.push([a.n, b.n, sim]);
    }
  }
  for (const [a, b, sim] of near.slice(0, 30)) {
    const linked = g.edges.some((e) => (e.from === a.id && e.to === b.id) || (e.from === b.id && e.to === a.id));
    if (linked) continue;
    add('R09', [a.id, b.id], `유사한 개념 후보: "${a.label}" ≈ "${b.label}" (유사도 ${sim.toFixed(2)})`, '같은 개념이면 병합/동의어 연결, 다르면 정의로 구분을 명시하세요.');
  }

  // R10 고아
  const deg = new Map();
  for (const e of g.edges) { deg.set(e.from, (deg.get(e.from) || 0) + 1); deg.set(e.to, (deg.get(e.to) || 0) + 1); }
  const orphans = live.filter((n) => !(deg.get(n.id) > 0));
  if (orphans.length && nodes.length > 1) {
    add('R10', orphans.map((n) => n.id), `어떤 관계에도 연결되지 않은 노드가 ${orphans.length}개 있습니다.`, '상위 개념에 연결하거나, 범위 밖이면 제거하세요.');
  }

  // R11 정의 누락
  const defTargets = live.filter((n) => n.type === 'class' && deg.get(n.id) > 0 || n.type === 'class' && live.length < 3);
  const noDef = defTargets.filter((n) => !n.definition);
  const defCov = defTargets.length ? 1 - noDef.length / defTargets.length : 1;
  if (noDef.length && defCov < 1) {
    add('R11', noDef.map((n) => n.id), `정의가 없는 클래스가 ${noDef.length}/${defTargets.length}개 (정의 보유율 ${(defCov * 100).toFixed(0)}%).`,
      '정의가 없으면 동음이의/중복 판단이 불가능합니다. 최소한 리프가 아닌 상위 개념부터 한 문장 정의를 부여하세요.',
      [], { severity: defCov < T.definitionCoverage ? 'warn' : 'info' });
  }

  // R12 다중 상위
  const multi = [...parentsOf].filter(([, ps]) => ps.size >= 2).map(([id]) => id);
  if (multi.length) add('R12', multi, `상위 개념이 2개 이상인 노드 ${multi.length}개. 의도된 다중 상속인지 확인이 필요합니다.`, '의도가 아니면 하나만 남기고, 의도라면 각 상위 개념과의 관계를 정의에 명시하세요.');

  // R13 과도한 분기
  const wide = [...childrenOf].filter(([, cs]) => cs.size > T.fanOut).map(([id]) => id);
  if (wide.length) add('R13', wide, `자식이 ${T.fanOut}개를 넘는 개념 ${wide.length}개: ${wide.slice(0, 5).map((id) => `${label(id)}(${childrenOf.get(id).size})`).join(', ')}`,
    '중간 분류 계층을 도입해 분기를 7±2 수준으로 나누세요.');

  // 깊이
  const depthMemo = new Map();
  const depthOf = (id, stack = new Set()) => {
    if (depthMemo.has(id)) return depthMemo.get(id);
    if (stack.has(id)) return 0;
    stack.add(id);
    let d = 0;
    for (const p of parentsOf.get(id) || []) d = Math.max(d, 1 + depthOf(p, stack));
    stack.delete(id);
    depthMemo.set(id, d);
    return d;
  };
  const leaves = live.filter((n) => parentsOf.has(n.id) && !childrenOf.has(n.id));
  let maxDepth = 0;
  if (leaves.length >= 3) {
    const ds = leaves.map((n) => depthOf(n.id));
    maxDepth = Math.max(...ds);
    const min = Math.min(...ds);
    if (maxDepth - min > T.depthSpread) {
      const deep = leaves.filter((n) => depthOf(n.id) === maxDepth)[0], shallow = leaves.filter((n) => depthOf(n.id) === min)[0];
      add('R14', [deep.id, shallow.id], `리프 깊이가 ${min}~${maxDepth}로 편차가 큽니다 (최심 "${deep.label}", 최천 "${shallow.label}").`, '얕은 가지는 세분화가 부족하거나 깊은 가지는 과분화일 수 있습니다. 분류 기준의 일관성을 확인하세요.');
    }
  } else for (const n of live) maxDepth = Math.max(maxDepth, depthOf(n.id));

  // R15 분절된 계층
  const classes = live.filter((n) => n.type === 'class');
  const roots = classes.filter((n) => deg.get(n.id) > 0 && !parentsOf.has(n.id));
  if (classes.length >= T.minNodesForStats && roots.length > 1 && roots.length / classes.length > T.rootRatio) {
    add('R15', roots.map((n) => n.id), `최상위(루트) 개념이 ${roots.length}개로 계층이 분절되어 있습니다 (클래스 ${classes.length}개 중 ${(100 * roots.length / classes.length).toFixed(0)}%).`,
      '공통 최상위 개념을 두거나, 별개 도메인이면 온톨로지를 분리하세요.');
  }

  // R16 명명 규칙
  const styles = new Map();
  for (const n of classes) { const s = style(n.label); if (s) (styles.get(s) || styles.set(s, []).get(s)).push(n); }
  const totalStyled = [...styles.values()].reduce((a, b) => a + b.length, 0);
  if (totalStyled >= T.minNodesForStats) {
    const [domStyle, domNodes] = [...styles].sort((a, b) => b[1].length - a[1].length)[0];
    if (domNodes.length / totalStyled < T.namingDominance) {
      const rest = [...styles].filter(([s]) => s !== domStyle).flatMap(([, arr]) => arr);
      add('R16', rest.map((n) => n.id), `영문 라벨의 명명 스타일이 섞여 있습니다 (${[...styles].map(([s, a]) => `${s} ${a.length}`).join(', ')}).`, `다수 스타일(${domStyle})로 통일하세요.`);
    }
  }
  const ko = classes.filter((n) => /[가-힣]/.test(n.label)).length, en = classes.filter((n) => !/[가-힣]/.test(n.label) && /[A-Za-z]/.test(n.label)).length;
  if (classes.length >= T.minNodesForStats && ko / classes.length >= 0.2 && en / classes.length >= 0.2) {
    add('R16', classes.filter((n) => !/[가-힣]/.test(n.label) && /[A-Za-z]/.test(n.label)).map((n) => n.id),
      `한글 라벨 ${ko}개와 영문 라벨 ${en}개가 혼재합니다.`, '다국어가 의도라면 prefLabel/altLabel로 분리하고, 아니면 한 언어로 통일하세요.', [], { severity: 'info' });
  }

  // R17 비계층 관계
  const HIER = new Set(['subClassOf', 'partOf', 'instanceOf', 'equivalent', 'disjoint']);
  const nonHier = g.edges.filter((e) => !HIER.has(e.rel));
  const hasNonHier = new Set(); nonHier.forEach((e) => { hasNonHier.add(e.from); hasNonHier.add(e.to); });
  if (classes.length >= T.minNodesForStats) {
    const lacking = classes.filter((n) => !hasNonHier.has(n.id));
    if (!nonHier.length) add('R17', [], '계층(상·하위) 외의 관계가 하나도 없습니다. 분류체계(taxonomy)일 뿐 온톨로지로서의 표현력이 없습니다.', '업무/개념 간 관계(예: 선행, 사용, 산출)를 최소 3종 정의하세요.', [], { severity: 'warn' });
    else if (lacking.length / classes.length > T.nonHierLack) add('R17', lacking.map((n) => n.id), `클래스의 ${(100 * lacking.length / classes.length).toFixed(0)}%가 계층 외 관계를 갖지 않습니다.`, '핵심 개념부터 비계층 관계를 보강하세요.');
  }

  // R18 자연어 추출 신뢰/미해석
  const lowConf = g.edges.filter((e) => e.origin === 'nl' && e.conf < T.nlLowConf);
  if (lowConf.length) add('R18', lowConf.flatMap((e) => [e.from, e.to]), `신뢰도 ${T.nlLowConf} 미만으로 추출된 관계 ${lowConf.length}건: 사람의 확인이 필요합니다.`, '보고서의 "자연어 추출 사실" 표에서 증거 문장을 확인하세요.');
  if (g.stats.unmatchedSentences > 0) add('R18', [], `자연어에서 구조로 해석하지 못한 문장이 ${g.stats.unmatchedSentences}개 있습니다. 추출기가 지원하는 문형 밖이거나 개념 관계가 없는 문장입니다.`, '핵심 관계는 "A는 B의 일종이다", "A는 B, C로 구성된다" 같은 문형이나 들여쓴 개요/표로 다시 작성하세요.');

  // R19 규모
  if (nodes.length > 0 && nodes.length < 10) add('R19', [], `노드가 ${nodes.length}개뿐이라 통계 기반 규칙(분기·깊이·명명·분절)이 적용되지 않았습니다.`, '진단 신뢰도를 높이려면 최소 10개 이상 개념을 입력하세요.');

  const order = { error: 0, warn: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity] || a.rule.localeCompare(b.rule));
  return {
    issues,
    metrics: { nodes: nodes.length, classes: classes.length, edges: g.edges.length, orphans: orphans.length, roots: roots.length, maxDepth, defCoverage: defCov, nonHierEdges: nonHier.length, relTypes: new Set(g.edges.map((e) => g.relKey(e))).size, styles: Object.fromEntries([...styles].map(([s, a]) => [s, a.length])) },
    _internal: { live, deg },
  };
}

module.exports = { diagnose, RULES, style };
