'use strict';
/**
 * 자체·공동 진단: 기업이 스스로(자체평가) 또는 컨설턴트와 함께(공동평가) 문항별 운영 수준(0~3)을 매기면
 *  - 영역별 수준과 응답 범위,
 *  - 평가자 간 인식 차이(특히 자체평가가 더 후한 경우),
 *  - 근거 없는 고득점, 문서·재무 데이터와 어긋나는 응답,
 *  - 우선 개선 항목과 개선 방향
 * 을 정리한다. 점수는 통계가 아니라 평가자의 판단이며, 이 모듈은 그 판단의 일관성과 근거를 점검한다.
 */
const { findCol, findHeader, isGuideSheet } = require('../tableutil');

const SELF = ['자체점수', '자체평가', '자가점수', '자가평가', '자체', 'self'];
const CONS = ['컨설턴트점수', '컨설턴트평가', '외부점수', '외부평가', '평가자점수', '컨설턴트', 'consultant'];
const EVID = ['근거', '근거문서', '증빙', '근거(문서기록명)', 'evidence'];
const IDS = ['항목id', '항목번호', '번호', 'id'];
const BAND = (x) => (x === null ? '응답 부족' : x < 1 ? '초기(없음~관행)' : x < 2 ? '기초(관행 위주)' : x < 2.5 ? '운영(문서화)' : '체계(점검·개선)');
const PW = { 필수: 2, 권장: 1 };
const r1 = (x) => Math.round(x * 10) / 10;
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

function parseScore(v) {
  const s = String(v ?? '').trim();
  if (s === '') return { v: null };
  const n = Number(s.replace(/[^\d.]/g, ''));
  if (!/^\d(\.0+)?$/.test(s.replace(/[점\s]/g, '')) || !Number.isFinite(n) || n < 0 || n > 3) return { v: null, bad: s };
  return { v: n };
}

/** 응답 표 읽기. tables = readCorpus의 d.tables 합. who: 'self'|'consultant'|undefined(열 이름으로 판단) */
function readResponses(tables, items, who) {
  const res = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  const ids = new Set(items.map((i) => i.id));
  for (const t of tables) {
    if (isGuideSheet(t.sheet)) continue;
    const h = findHeader(t.rows, [IDS]);
    if (!h) continue;
    const ci = { id: findCol(h.head, IDS), self: findCol(h.head, SELF), cons: findCol(h.head, CONS), ev: findCol(h.head, EVID) };
    // 점수 열이 하나뿐이고 평가자를 지정했으면 그 평가자의 열로 본다("점수" 열)
    if (ci.self < 0 && ci.cons < 0) { const one = findCol(h.head, ['점수', 'score', '평가']); if (one >= 0) { if (who === 'consultant') ci.cons = one; else ci.self = one; } }
    // --self/--consultant로 평가자를 지정했고 점수 열이 하나뿐이면, 열 이름과 무관하게 지정한 평가자의 점수로 본다
    if (who === 'consultant' && ci.cons < 0 && ci.self >= 0) { ci.cons = ci.self; ci.self = -1; }
    else if (who === 'self' && ci.self < 0 && ci.cons >= 0) { ci.self = ci.cons; ci.cons = -1; }
    if (ci.self < 0 && ci.cons < 0) continue;
    for (const r of h.body) {
      const id = String(r[ci.id] ?? '').trim().toUpperCase();
      if (!ids.has(id)) continue;
      res.found++;
      const put = (col, key) => { if (col < 0) return; const p = parseScore(r[col]); if (p.bad) res.warnings.push(`${id}: 점수 '${p.bad}'는 0~3의 정수가 아니어서 미응답으로 처리했습니다.`); if (p.v !== null) { if (res[key][id] !== undefined && res[key][id] !== p.v) res.warnings.push(`${id}: ${key === 'self' ? '자체' : '컨설턴트'} 점수가 여러 번 입력되어 나중 값을 썼습니다.`); res[key][id] = p.v; } };
      put(ci.self, 'self'); put(ci.cons, 'consultant');
      if (ci.ev >= 0 && String(r[ci.ev] ?? '').trim()) res.evidence[id] = String(r[ci.ev]).trim();
    }
  }
  return res;
}

/** opts: gap(문서 점검 결과, gap/analyze), finance(finance.run 결과) */
function analyze(bank, resp, opts = {}) {
  const gapBy = new Map(((opts.gap && opts.gap.results) || []).map((r) => [r.req.id, r.status]));
  const ratioBy = new Map(((opts.finance && !opts.finance.blocked && opts.finance.ratios) || []).map((r) => [r.name, r]));
  const rows = bank.items.map((it) => {
    const s = resp.self[it.id] ?? null, c = resp.consultant[it.id] ?? null;
    const have = [s, c].filter((x) => x !== null);
    const basis = have.length ? mean(have) : null; // 두 평가자가 모두 답했으면 평균, 하나면 그 값
    const flags = [];
    if (s !== null && c !== null && Math.abs(s - c) >= 2) flags.push({ type: 'gap', text: `평가자 인식 차이: 자체 ${s} vs 컨설턴트 ${c}${s > c ? ' — 자체평가가 더 후함(근거 확인 필요)' : ' — 자체평가가 더 박함'}` });
    else if (s !== null && c !== null && s - c === 1) flags.push({ type: 'note', text: `자체 ${s} vs 컨설턴트 ${c} (1점 차이)` });
    if (have.length && Math.max(...have) >= 2 && !resp.evidence[it.id]) flags.push({ type: 'evidence', text: '2점 이상인데 근거(문서·기록명)가 없음 — 근거 확인 전에는 점수를 신뢰하기 어려움' });
    const gs = it.requirement ? gapBy.get(it.requirement) : null;
    if (gs && have.length) {
      if (Math.max(...have) >= 2 && gs === '불일치') flags.push({ type: 'doc', text: '응답은 2점 이상이지만 제출 문서 점검 결과는 "불일치"' });
      else if (Math.max(...have) >= 3 && gs === '미확인') flags.push({ type: 'doc', text: '응답은 3점이지만 제출 문서에서는 근거를 찾지 못함(미확인)' });
      else if (Math.max(...have) <= 1 && gs === '충족') flags.push({ type: 'doc', text: '응답은 낮지만 제출 문서에는 요건이 충족되어 있음(응답이 박한지 문서가 실제로 쓰이지 않는지 확인)' });
    }
    const rt = it.ratio ? ratioBy.get(it.ratio) : null;
    if (rt && rt.benchmark && have.length && Math.max(...have) >= 2 && ['미흡', '주의'].includes(rt.status)) flags.push({ type: 'data', text: `응답은 ${Math.max(...have)}점이지만 재무 데이터의 ${rt.name}이(가) 기준 대비 ${rt.status}(${rt.value}${rt.unit} vs ${rt.benchmark.value}${rt.unit}) — 절차가 있어도 성과로 이어지지 않았을 수 있음` });
    return { ...it, self: s, consultant: c, basis, answered: have.length > 0, evidence: resp.evidence[it.id] || '', flags, docStatus: gs || null };
  });

  // 선행 관계(requires): 앞 단계가 사실상 없는데 뒤 단계가 잘 운영된다는 응답은 서로 모순되기 쉽다
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const r of rows) {
    if (!r.answered || r.basis < 2 || !r.requires) continue;
    const weak = r.requires.map((id) => byId.get(id)).filter((p) => p && p.answered && p.basis <= 0.5);
    if (weak.length) r.flags.push({ type: 'chain', text: `선행 항목 ${weak.map((p) => `${p.id}(${p.basis}점)`).join(', ')}이(가) 거의 없는데 이 항목은 ${r.basis}점 — 앞 단계 없이 운영되기 어려우니 응답 근거를 확인` });
  }
  const areas = bank.areas.map((a) => {
    const xs = rows.filter((r) => r.area === a);
    const ans = xs.filter((r) => r.answered);
    const sc = xs.map((r) => r.self).filter((v) => v !== null), cc = xs.map((r) => r.consultant).filter((v) => v !== null);
    const enough = xs.length > 0 && ans.length / xs.length >= 0.6;
    const score = enough ? r1(mean(ans.map((r) => r.basis))) : null;
    const subs = [...new Set(xs.map((r) => r.sub).filter(Boolean))].map((name) => {
      const ys = xs.filter((r) => r.sub === name), ya = ys.filter((r) => r.answered);
      return { name, total: ys.length, answered: ya.length, score: ya.length ? r1(mean(ya.map((r) => r.basis))) : null };
    });
    return { area: a, subs, uncovered: subs.filter((x) => !x.answered).map((x) => x.name), total: xs.length, answered: ans.length, score, band: BAND(score), self: sc.length ? r1(mean(sc)) : null, consultant: cc.length ? r1(mean(cc)) : null,
      selfVsConsultant: sc.length && cc.length ? r1(mean(xs.filter((r) => r.self !== null && r.consultant !== null).map((r) => r.self - r.consultant))) : null };
  });

  const weak = rows.filter((r) => r.answered && r.basis <= 1.5)
    .sort((x, y) => (PW[y.priority] - PW[x.priority]) || (x.basis - y.basis) || (y.flags.length - x.flags.length))
    .map((r) => ({ id: r.id, area: r.area, question: r.question, priority: r.priority, score: r.basis, action: r.action, flags: r.flags }));
  const unanswered = rows.filter((r) => !r.answered).map((r) => r.id);
  const flagged = rows.filter((r) => r.flags.some((f) => f.type !== 'note'));
  const fin = opts.finance && !opts.finance.blocked ? dataScore(opts.finance) : null;
  return { areas, rows, weak, unanswered, flagged: flagged.map((r) => ({ id: r.id, area: r.area, question: r.question, flags: r.flags.filter((f) => f.type !== 'note') })), finance: fin,
    raters: { self: Object.keys(resp.self).length, consultant: Object.keys(resp.consultant).length }, warnings: resp.warnings };
}

/** 재무 데이터 기반 수준: 기준과 비교된 비율만, 유리 3·유사 2·주의 1·미흡 0. 설문 점수와 섞지 않고 따로 보여 준다. */
function dataScore(fin) {
  const W = { 유리: 3, 유사: 2, 주의: 1, 미흡: 0 };
  const cmp = fin.ratios.filter((r) => r.benchmark && r.status in W);
  if (!cmp.length) return null;
  return { compared: cmp.length, score: r1(mean(cmp.map((r) => W[r.status]))), ratios: cmp.map((r) => ({ name: r.name, status: r.status, value: r.value, unit: r.unit, benchmark: r.benchmark.value })) };
}

module.exports = { readResponses, analyze, BAND, parseScore, dataScore };
