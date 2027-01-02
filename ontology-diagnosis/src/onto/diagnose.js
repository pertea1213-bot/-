'use strict';
/* P3 진단 엔진: 정합성 위반 · 표준 격차 · 패턴 일치 → 가설(위치·근거 사슬·반례·확인 질문·강도 상한).
   강도는 확률이 아니라 근거 사슬 중 가장 약한 증거상태가 정하는 "상한"이다. */
const fs = require('fs');
const path = require('path');
const { validate } = require('./validate');
const { chainCap, STATUS } = require('./evidence');
const loadJson = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'knowledge', 'onto', f), 'utf8'));
const loadPatterns = () => loadJson('patterns.draft.json').patterns;
const loadStandard = (f) => loadJson(f);

function index(g) {
  const nodes = new Map(g.nodes.map((n) => [n.id, n]));
  const out = new Map(), inn = new Map();
  for (const e of g.edges) { (out.get(e.from) || out.set(e.from, []).get(e.from)).push(e); (inn.get(e.to) || inn.set(e.to, []).get(e.to)).push(e); }
  return { nodes, out, inn };
}
const live = (n) => n && n.status !== 'SUPERSEDED';
const fact = (o, label) => ({ id: o.id, label: label || o.name || o.id, status: o.status, source: o.source || (o.evidence || [])[0], confirmedBy: o.confirmedBy, confirmedAt: o.confirmedAt, approver: o.approver, scope: o.scope });

function detectors(ix) {
  return {
    'action-outside-approval-scope'(g) {
      const res = [];
      for (const a of g.nodes.filter((n) => n.type === 'action' && live(n))) {
        const targets = (ix.out.get(a.id) || []).filter((e) => e.rel === 'targets');
        const apps = (ix.inn.get(a.id) || []).filter((e) => e.rel === 'permits_within_scope' && live(ix.nodes.get(e.from)));
        for (const ap of apps) {
          const dec = ix.nodes.get(ap.from);
          const allowed = ap.scopeIds || dec.scopeIds;
          if (!Array.isArray(allowed)) continue; // 범위가 대상 목록으로 표현되지 않으면 판단하지 않음(문장형 범위는 사람이 읽어야 함)
          for (const t of targets) if (!allowed.includes(t.to)) res.push({ at: a, targetEdge: t, chain: [fact(a), fact(t, `조치→대상 ${t.to}`), fact(ap, `승인 범위 ${allowed.join(',')}`), fact(dec)], location: `${a.id} →(대상) ${t.to}  |  승인 ${dec.id} 범위 밖` });
        }
      }
      return res;
    },
    'judgement-uses-superseded-rule'(g) {
      const res = [];
      for (const e of g.edges) {
        if (e.rel !== 'governed_by' || e.status === 'SUPERSEDED') continue;
        const j = ix.nodes.get(e.from), r = ix.nodes.get(e.to);
        if (j && r && r.status === 'SUPERSEDED' && j.type === 'judgement') res.push({ at: j, chain: [fact(j), fact(e, '적용 관계'), fact(r, `기준 ${r.id}(대체됨 → ${r.supersededBy || '?'})`)], location: `${j.id} →(적용) ${r.id}[대체됨]` });
      }
      return res;
    },
    'judgement-attrs'(g, p) {
      const js = g.nodes.filter((n) => n.type === 'judgement' && live(n));
      const ok = (c, n) => {
        if (c.anyOf) return c.anyOf.some((x) => ok(x, n));
        if (n.attrs?.name !== c.name) return false;
        if (c.status) return c.status.includes(n.attrs.status);
        const v = n.attrs[c.attr]; if (!Number.isFinite(v)) return false;
        return { '<': v < c.value, '<=': v <= c.value, '>': v > c.value, '>=': v >= c.value }[c.op];
      };
      const names = (c) => (c.anyOf ? c.anyOf.flatMap(names) : [c.name]);
      const hits = [];
      for (const c of p.when) {
        const m = js.filter((n) => ok(c, n));
        if (!m.length) return [];
        hits.push(...m);
      }
      const uniq = [...new Map(hits.map((n) => [n.id, n])).values()];
      const chain = [];
      for (const n of uniq) {
        chain.push(fact(n, `${n.name}${n.attrs.value !== undefined ? ' ' + n.attrs.value + (n.attrs.unit || '') : ''}${n.attrs.status ? ' [' + n.attrs.status + ']' : ''}`));
        for (const e of (ix.out.get(n.id) || []).filter((x) => x.rel === 'uses_input')) { const r = ix.nodes.get(e.to); if (r) chain.push(fact(r, `입력 ${r.name}`)); }
      }
      const seen = new Set();
      const dedup = chain.filter((c) => !seen.has(c.id) && seen.add(c.id));
      return [{ chain: dedup, location: uniq.map((n) => n.id).join(' + ') }];
    },
    'judgement-unconfirmed-input'(g) {
      const res = [];
      for (const e of g.edges) {
        if (e.rel !== 'uses_input' || e.status === 'SUPERSEDED') continue;
        const j = ix.nodes.get(e.from), i = ix.nodes.get(e.to);
        if (j && i && live(j) && j.status !== 'UNVERIFIED' && ['UNVERIFIED', 'ASSUMED', 'PLANNED', 'SIMULATED'].includes(i.status)) res.push({ at: j, chain: [fact(j), fact(e, '입력 관계'), fact(i, `입력 ${i.id}`)], location: `${j.id} ←(입력) ${i.id}[${STATUS[i.status].ko}]` });
      }
      return res;
    },
  };
}

const ABSENT = { id: 'absence', label: '관계·기록의 부재(실제로 없는지 확인 전)', status: 'UNVERIFIED' };
function hyp(base, extra) {
  const cap = chainCap(extra.chain);
  return { ...base, ...extra, strength: cap.cap, confirmed: cap.confirmed, capReasons: cap.reasons };
}

function diagnose(g, M, { standards = [], patterns } = {}) {
  patterns = patterns || loadPatterns();
  const ix = index(g);
  const v = validate(g, M);
  const findings = [];
  // ① 정합성 위반(제약 위반만 가설 대상, 형식 오류는 입력 오류로 분리)
  const constraintCodes = new Set((M.constraints || []).map((c) => c.id));
  const inputErrors = v.errors.filter((x) => !constraintCodes.has(x.code));
  for (const w of v.all.filter((x) => constraintCodes.has(x.code))) {
    const n = ix.nodes.get(w.id);
    findings.push(hyp({ kind: '정합성 위반', code: w.code, title: w.message.replace(/^[^:]+: /, ''), cause: '필요한 관계가 기록되지 않았습니다. 실제로 없는 것인지, 기록만 안 된 것인지는 현장 확인이 필요합니다.', counter: '관계는 존재하나 자료에 반영되지 않았을 수 있습니다(부재 자체가 미확인).', confirm: ['이 항목과 연결되어야 할 기록이 실제로 있는가?'], directions: ['누락된 관계를 기록하거나, 없다면 업무 절차에 추가'] },
      { location: `${w.id}`, chain: n ? [fact(n), ABSENT] : [ABSENT], rels: [].concat((M.constraints.find((c) => c.id === w.code) || { require: { rel: [] } }).require.rel) }));
  }
  // ② 표준 격차
  for (const std of standards) for (const r of std.requirements) {
    if (r.exists) {
      const all = g.nodes.filter((n) => n.type === r.exists && live(n));
      if (!all.length) findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: r.text, cause: r.cause, counter: r.counter, confirm: r.confirm, directions: r.directions, absent: '자료에 없음(기록이 없는지, 제출되지 않았는지 구분 필요)' }, { location: `${std.name} ${r.id}`, chain: [ABSENT] }));
      else if (all.every((n) => n.status === 'UNVERIFIED')) findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: r.text + ' — 있으나 전부 미확인', cause: '기록은 있으나 확인되지 않았습니다.', counter: r.counter, confirm: r.confirm, directions: r.directions }, { location: `${std.name} ${r.id}`, chain: all.map((n) => fact(n)) }));
      continue;
    }
    for (const n of g.nodes.filter((x) => x.type === r.each && live(x))) {
      if (r.when && !(r.when.in || []).includes((n.attrs || {})[r.when.attr])) continue;
      const list = ((r.dir === 'out' ? ix.out : ix.inn).get(n.id) || []).filter((e) => e.rel === r.rel && e.status !== 'SUPERSEDED');
      if (list.length) continue;
      findings.push(hyp({ kind: '표준 격차', code: `${std.id}:${r.id}`, standard: std.name, title: `${n.id} ${n.name}: ${r.text}`, cause: r.cause, counter: r.counter, confirm: r.confirm, directions: r.directions, absent: '관계 없음(기록 부재인지 확인 불가)' }, { location: `${n.id}`, chain: [fact(n), ABSENT], rels: [r.rel] }));
    }
  }
  // ③ 패턴 일치
  const D = detectors(ix);
  for (const p of patterns) {
    const d = D[p.detector]; if (!d) continue;
    for (const m of d(g, p)) findings.push(hyp({ kind: '패턴 일치', code: p.id, title: p.title, cause: p.cause, counter: p.counter, confirm: p.confirm, directions: p.directions }, { location: m.location, chain: m.chain }));
  }
  // 같은 대상의 같은 관계 부재를 상위 모델 제약과 표준이 함께 잡으면 설명이 더 풍부한 표준 격차만 남긴다.
  const std = findings.filter((f) => f.kind === '표준 격차' && f.rels);
  for (let i = findings.length - 1; i >= 0; i--) { const f = findings[i]; if (f.kind === '정합성 위반' && f.rels && std.some((x) => x.location === f.location && x.rels.some((r) => f.rels.includes(r)))) findings.splice(i, 1); }
  const order = { 강: 0, 중: 1, 약: 2 };
  findings.sort((a, b) => order[a.strength] - order[b.strength]);
  return { inputErrors, findings, validation: { ok: v.ok, errors: v.errors.length, warnings: v.warnings.length } };
}

function toMarkdown(r) {
  const L = ['# 온톨로지 진단 결과 (초안)', '', '> 가설은 확정이 아니라 **검토 대상**입니다. 강도는 확률이 아니라 근거 사슬의 가장 약한 증거상태가 정한 상한입니다. 패턴·표준은 초안(미승인)입니다.', ''];
  if (r.inputErrors.length) { L.push('## 입력 오류 (진단 전에 고쳐야 함)'); r.inputErrors.forEach((e) => L.push(`- ${e.code} ${e.message}`)); L.push(''); }
  if (!r.findings.length) L.push('발견 없음(현재 그래프·표준·패턴 기준). 자료가 부족한 것일 수 있어 "문제 없음"으로 읽지 마세요.');
  r.findings.forEach((f, i) => {
    L.push(`## ${i + 1}. [${f.kind}] ${f.title}`, `- 위치: ${f.location}`, `- 강도 상한: **${f.strength}**${f.confirmed ? '' : ' (확정 아님)'}${f.capReasons.length ? ' — ' + f.capReasons.join('; ') : ''}`);
    if (f.absent) L.push(`- 부재의 성격: ${f.absent}`);
    L.push(`- 원인 가설: ${f.cause}`, `- 반례 후보: ${f.counter}`);
    if (f.chain.length) { L.push('- 근거 사슬:'); f.chain.forEach((c) => L.push(`  - [${STATUS[c.status]?.ko || c.status}] ${c.label}`)); }
    L.push('- 확인 질문:'); f.confirm.forEach((q) => L.push(`  - ${q}`));
    L.push('- 개선 방향:'); f.directions.forEach((d) => L.push(`  - ${d}`)); L.push('');
  });
  return L.join('\n');
}
module.exports = { diagnose, toMarkdown, loadStandard, loadPatterns };
