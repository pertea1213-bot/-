'use strict';
const { normKey } = require('../util');
const { parseNum } = require('../finance/statements');
const { bh, pTwoSided } = require('../quality/defects');
const { findCol, findHeader, isSummaryRow, isGuideSheet } = require('../tableutil');

const COLS = {
  lot: ['로트', '로트번호', '로트no', '로트명', 'lot', 'lotno', 'lotid', '작업지시', '작업지시번호', '지시번호', '배치', 'batch'],
  proc: ['공정', '공정명', 'process', 'step', 'operation'],
  start: ['시작', '시작시각', '시작일시', '작업시작', '투입시각', '투입일시', 'start', 'starttime'],
  end: ['종료', '종료시각', '종료일시', '작업종료', '완료시각', '완료일시', 'end', 'endtime'],
  qty: ['투입수량', '투입량', '생산수량', '생산량', '처리량', '수량', 'qty', 'input'],
  good: ['양품수량', '양품수', '양품', '합격수량', 'good'],
  def: ['불량수량', '불량수', '불량량', '불량개수', '불량', 'defects', 'ng'],
  seq: ['순서', '공정순서', 'seq', 'stepno'],
};
/** 근무 달력: { days:[0~6, 일=0], start:분, end:분, breaks:[[분,분]], holidays:Set('YYYY-MM-DD') }. 대기시간을 '근무 시간' 기준으로 센다. */
function workMinutes(a, b, cal) {
  if (b <= a) return 0;
  let total = 0;
  const day0 = Math.floor(a / 1440), day1 = Math.floor(b / 1440);
  if (day1 - day0 > 800) return b - a; // 비정상적으로 긴 구간은 계산을 포기하고 원시값 사용
  for (let d = day0; d <= day1; d++) {
    const date = new Date(d * 86400000), dow = date.getUTCDay();
    if (!cal.days.includes(dow) || cal.holidays.has(date.toISOString().slice(0, 10))) continue;
    const base = d * 1440;
    const segs = [[cal.start, cal.end]];
    let cur = segs;
    for (const [bs, be] of cal.breaks) cur = cur.flatMap(([s0, e0]) => (be <= s0 || bs >= e0 ? [[s0, e0]] : [[s0, Math.max(s0, bs)], [Math.min(e0, be), e0]].filter(([x, y]) => y > x)));
    for (const [s0, e0] of cur) total += Math.max(0, Math.min(b, base + e0) - Math.max(a, base + s0));
  }
  return total;
}

const DAYS = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
/** "월-금 08:00-17:00 12:00-13:00" → 첫 시간대=근무시간, 이후=휴게. 요일은 "월-금" 또는 "월,수,금", 휴일은 holidays 인자(YYYY-MM-DD 쉼표 구분) */
function parseCalendar(text, holidays = '') {
  const t = String(text || '').trim();
  const dm = /([월화수목금토일])\s*[-~]\s*([월화수목금토일])|([월화수목금토일](?:\s*,\s*[월화수목금토일])*)/.exec(t);
  if (!dm) throw new Error('근무 달력에 요일이 없습니다. 예: "월-금 08:00-17:00 12:00-13:00"');
  let days = [];
  if (dm[1]) { let d = DAYS[dm[1]]; const e = DAYS[dm[2]]; for (let i = 0; i < 8; i++) { days.push(d); if (d === e) break; d = (d + 1) % 7; } }
  else days = dm[3].split(',').map((x) => DAYS[x.trim()]);
  const tm = (x) => { const [h, m] = x.split(':').map(Number); return h * 60 + m; };
  const ranges = [...t.matchAll(/(\d{1,2}:\d{2})\s*[-~]\s*(\d{1,2}:\d{2})/g)].map((m) => [tm(m[1]), tm(m[2])]);
  if (!ranges.length) throw new Error('근무 달력에 시간대가 없습니다. 예: "월-금 08:00-17:00 12:00-13:00"');
  if (ranges.some(([a, b]) => !(b > a) || b > 1440)) throw new Error('근무 달력의 시간대가 올바르지 않습니다(종료가 시작보다 늦어야 하며 24:00까지).');
  const hol = new Set(String(holidays).split(',').map((x) => x.trim()).filter(Boolean));
  return { days, start: ranges[0][0], end: ranges[0][1], breaks: ranges.slice(1), holidays: hol, text: t };
}

const CFG = { minLots: 30, alpha: 0.05, waitRatio: 2, cycleRatio: 1.5, reworkRate: 0.05, flowEff: 0.2, minUnits: 100, minPooledDefects: 5, maxProcesses: 14 };

/** 시각 → 분 (UTC 기준이라 서머타임 영향 없음). 날짜만 있으면 dateOnly. */
function parseTs(v) {
  const m = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(v ?? '').trim());
  if (!m) return null;
  return { min: Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0)) / 60000, dateOnly: m[4] === undefined };
}
const col = findCol;
const sorted = (a) => [...a].sort((x, y) => x - y);
const quant = (a, q) => { if (!a.length) return null; const s = sorted(a); const i = (s.length - 1) * q, lo = Math.floor(i); return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo); };
const median = (a) => quant(a, 0.5);

/** Mann–Whitney U (정규근사, 동순위 보정). 두 표본의 분포가 같은지 양측 검정. */
function mwu(x, y) {
  const n1 = x.length, n2 = y.length, N = n1 + n2;
  const all = [...x.map((v) => [v, 0]), ...y.map((v) => [v, 1])].sort((a, b) => a[0] - b[0]);
  const rank = new Array(N);
  let tie = 0;
  for (let i = 0; i < N;) {
    let j = i;
    while (j + 1 < N && all[j + 1][0] === all[i][0]) j++;
    const r = (i + j) / 2 + 1, t = j - i + 1;
    for (let k = i; k <= j; k++) rank[k] = r;
    tie += t ** 3 - t;
    i = j + 1;
  }
  const R1 = all.reduce((a, v, i) => a + (v[1] === 0 ? rank[i] : 0), 0);
  const U = R1 - (n1 * (n1 + 1)) / 2, mu = (n1 * n2) / 2;
  const sd = Math.sqrt(((n1 * n2) / 12) * (N + 1 - tie / (N * (N - 1))));
  if (!(sd > 0)) return { p: 1, z: 0 };
  const z = (U - mu - Math.sign(U - mu) * 0.5) / sd;
  return { p: pTwoSided(z), z };
}

function parseTable(rows) {
  const h = findHeader(rows, [COLS.lot, COLS.proc, COLS.start, COLS.end]);
  if (!h) return null;
  const { head, body } = h;
  const idx = Object.fromEntries(Object.entries(COLS).map(([k, al]) => [k, col(head, al)]));
  return body.filter((r) => !isSummaryRow(r)).map((r, n) => {
    const def = idx.def >= 0 ? parseNum(r[idx.def]) : null;
    let qty = idx.qty >= 0 ? parseNum(r[idx.qty]) : null;
    if (qty === null && idx.good >= 0 && def !== null) { const g = parseNum(r[idx.good]); if (g !== null) qty = g + def; } // 양품 + 불량 = 투입
    return { n, lot: String(r[idx.lot] ?? '').trim(), proc: String(r[idx.proc] ?? '').trim(), s: parseTs(r[idx.start]), e: parseTs(r[idx.end]), qty, def, seq: idx.seq >= 0 ? parseNum(r[idx.seq]) : null };
  });
}

function analyze(tables, cfg = {}) {
  const C = { ...CFG, ...cfg };
  const warnings = [];
  const cal = C.calendar || null;
  const gapMin = (a, b) => (cal ? workMinutes(a, b, cal) : b - a);
  const parsed = tables.filter((t) => !isGuideSheet(t.sheet)).map((t) => parseTable(t.rows)).filter(Boolean);
  if (!parsed.length) return { ok: false, warnings: ['공정 흐름을 읽을 수 없습니다. 필요한 열: 로트번호, 공정, 시작시각, 종료시각 (선택: 투입수량, 불량수량, 순서).'], hypotheses: [] };
  const all = parsed.flat();
  if (!all.length) return { ok: false, warnings: ['데이터 행이 없습니다(머리글만 있는 빈 양식인지 확인하세요).'], hypotheses: [] };
  const rows = all.filter((r) => r.lot && r.proc && r.s && r.e && r.e.min >= r.s.min);
  const dropped = all.length - rows.length;
  if (dropped) warnings.push(`로트·공정·시각이 없거나 종료가 시작보다 빠른 행 ${dropped}개를 제외했습니다.`);
  if (rows.some((r) => r.s.dateOnly || r.e.dateOnly)) warnings.push('시각 없이 날짜만 있는 값이 있어 처리·대기 시간은 하루 단위로만 계산되며 정확도가 낮습니다.');
  const lots = new Map();
  rows.forEach((r) => (lots.get(r.lot) || lots.set(r.lot, []).get(r.lot)).push(r));
  if (lots.size < C.minLots) warnings.push(`로트가 ${lots.size}개뿐입니다. 통계 판단에는 공정당 ${C.minLots}개 이상이 필요해 가설이 거의 나오지 않을 수 있습니다.`);

  const P = new Map(), T = new Map();
  const proc = (n) => P.get(n) || P.set(n, { name: n, cycles: [], waits: [], units: 0, defects: 0, lots: new Set(), visits: 0, positions: [], seqs: [] }).get(n);
  const leadFlow = [];
  let overlaps = 0, reworkLots = 0;
  for (const [lot, ev] of lots) {
    ev.sort((a, b) => a.s.min - b.s.min || (a.seq ?? 0) - (b.seq ?? 0));
    let dup = false;
    const seen = new Set();
    ev.forEach((r, i) => {
      const p = proc(r.proc);
      p.cycles.push(r.e.min - r.s.min); p.lots.add(lot); p.visits++;
      p.positions.push(ev.length > 1 ? i / (ev.length - 1) : 0);
      if (r.seq !== null) p.seqs.push(r.seq);
      if (r.qty !== null) { p.units += r.qty; p.defects += r.def ?? 0; p.hasQty = true; }
      if (seen.has(r.proc)) dup = true;
      seen.add(r.proc);
      if (i > 0) {
        const prev = ev[i - 1];
        if (r.s.min - prev.e.min < 0) { overlaps++; return; }
        const w = gapMin(prev.e.min, r.s.min);
        p.waits.push(w);
        const k = `${prev.proc}\u0000${r.proc}`;
        const t = T.get(k) || T.set(k, { from: prev.proc, to: r.proc, lots: new Set(), waits: [] }).get(k);
        t.lots.add(lot); t.waits.push(w);
      }
    });
    if (dup) reworkLots++;
    const lead = cal ? ev.reduce((a, r) => a + (r.e.min - r.s.min), 0) + ev.slice(1).reduce((a, r, i) => a + gapMin(ev[i].e.min, r.s.min), 0) : ev[ev.length - 1].e.min - ev[0].s.min;
    const busy = ev.reduce((a, r) => a + (r.e.min - r.s.min), 0);
    if (lead > 0 && ev.length > 1) leadFlow.push(Math.min(1, busy / lead));
  }
  if (overlaps) warnings.push(`같은 로트에서 앞 공정이 끝나기 전에 다음 공정이 시작된 구간 ${overlaps}건은 대기시간 계산에서 제외했습니다(병행 작업 또는 기록 오류).`);

  // 공정 순서: 순서 열이 있으면 그 중앙값, 없으면 로트 내 평균 상대 위치
  const procs = [...P.values()].map((p) => ({ ...p, order: p.seqs.length ? median(p.seqs) : p.positions.reduce((a, b) => a + b, 0) / p.positions.length })).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ko'));
  const rank = new Map(procs.map((p, i) => [p.name, i]));
  if (procs.length > C.maxProcesses) warnings.push(`공정이 ${procs.length}개라 관계도에는 로트 수가 많은 ${C.maxProcesses}개만 그립니다.`);

  const stat = procs.map((p) => ({
    name: p.name, lots: p.lots.size, visits: p.visits, cycleMed: median(p.cycles), cycleP90: quant(p.cycles, 0.9), waitMed: median(p.waits), waitP90: quant(p.waits, 0.9), waitN: p.waits.length,
    units: p.hasQty ? p.units : null, defects: p.hasQty ? p.defects : null, defectRate: p.hasQty && p.units ? p.defects / p.units : null,
    perUnitMin: p.hasQty && p.units ? sorted(p.cycles).reduce((a, b) => a + b, 0) / p.units : null, order: p.order,
  }));
  const edges = [...T.values()].map((t) => ({ from: t.from, to: t.to, lots: t.lots.size, waitMed: median(t.waits), backward: rank.get(t.to) < rank.get(t.from), skip: Math.abs(rank.get(t.to) - rank.get(t.from)) })).sort((a, b) => b.lots - a.lots);

  const hypotheses = [];
  const fmtH = (m) => (m < 60 ? `${m.toFixed(0)}분` : `${(m / 60).toFixed(1)}시간`);
  const EPS = 1;
  const ro = (w) => { const c = [...String(w)].pop().charCodeAt(0) - 0xac00; return c >= 0 && c <= 11171 && c % 28 !== 0 && c % 28 !== 8 ? '으로' : '로'; };

  // (a) 대기 병목 후보: 해당 공정 앞 대기 vs 나머지 공정의 대기
  const wt = [];
  for (const p of procs) {
    if (p.waits.length < C.minLots) continue;
    const others = procs.filter((o) => o !== p).flatMap((o) => o.waits);
    if (others.length < C.minLots) continue;
    const m = median(p.waits), mo = median(others), t = mwu(p.waits, others);
    wt.push({ name: p.name, med: m, medOthers: mo, ratio: (m + EPS) / (mo + EPS), p: t.p, n: p.waits.length });
  }
  bh(wt.map((x) => x.p)).forEach((q, i) => { wt[i].q = q; });
  const waitFlag = new Set();
  for (const x of wt.filter((x) => x.q < C.alpha && x.ratio >= C.waitRatio && x.med > x.medOthers).sort((a, b) => b.ratio - a.ratio)) {
    waitFlag.add(x.name);
    hypotheses.push({ kind: '대기병목', process: x.name, hypothesis: `공정 "${x.name}" 앞에서 로트가 쌓여 기다리는 구조적 원인(처리 능력 부족, 투입 순서·배치 방식, 가동시간 제약)이 있을 가능성`,
      evidence: `이 공정 앞 대기 중앙값 ${fmtH(x.med)} vs 다른 공정 ${fmtH(x.medOthers)} (${x.ratio.toFixed(1)}배, ${x.n}건, 다중비교 보정 q=${x.q.toFixed(4)})`,
      verify: `"${x.name}"의 설비·인력 가동률과 가동시간표, 대기 중인 재공품(WIP) 수량 추이를 확인${cal ? '' : '하고, 야간·주말·교대 공백을 뺀 대기시간으로 다시 계산(--calendar)'}. 공정 능력을 일시적으로 늘렸을 때 전체 리드타임이 줄어드는지 시험`,
      caveats: [cal ? '근무 달력 밖의 야간 작업이나 휴일 특근은 반영되지 않음' : '대기시간에는 야간·주말·교대 공백이 포함되어 있어 병목이 아니어도 길게 나올 수 있음', '상관이며 인과가 아님'] });
  }
  // (b) 처리시간 병목 후보: 단위당(또는 로트당) 처리시간이 공정 중앙값들의 중앙값보다 크게 긺
  const basis = stat.every((s) => s.perUnitMin !== null) ? 'unit' : 'lot';
  const cyc = stat.filter((s) => (basis === 'unit' ? s.perUnitMin : s.cycleMed) !== null && s.lots >= C.minLots).map((s) => ({ name: s.name, v: basis === 'unit' ? s.perUnitMin : s.cycleMed }));
  if (cyc.length >= 3) {
    const base = median(cyc.map((x) => x.v));
    for (const x of cyc.filter((x) => base > 0 && x.v / base >= C.cycleRatio).sort((a, b) => b.v - a.v)) {
      const both = waitFlag.has(x.name);
      hypotheses.push({ kind: both ? '병목(대기+처리)' : '처리시간', process: x.name,
        hypothesis: both ? `공정 "${x.name}"이(가) 처리시간도 길고 앞에 대기도 쌓여 전체 흐름을 제한하는 병목일 가능성이 높음` : `공정 "${x.name}"의 처리시간이 길어 전체 흐름의 속도를 제한할 가능성`,
        evidence: `${basis === 'unit' ? '단위당' : '로트당'} 처리시간 중앙값 ${basis === 'unit' ? x.v.toFixed(2) + '분/개' : fmtH(x.v)} vs 공정 평균적 수준 ${basis === 'unit' ? base.toFixed(2) + '분/개' : fmtH(base)} (${(x.v / base).toFixed(1)}배)${both ? ', 대기 병목 후보와 일치' : ''}`,
        verify: `표준 작업시간·설비 사이클타임과 대조하고, 작업 방법·셋업 시간·설비 고장 이력 확인. 공정 간 능력 균형(라인 밸런스) 점검`,
        caveats: ['공정마다 본래 작업량이 달라 처리시간이 길다고 문제는 아님 — 후공정의 대기·부하와 함께 판단', '상관이며 인과가 아님'] });
    }
  }
  // (c) 불량 집중 공정
  const dt = stat.filter((s) => s.units !== null);
  const dtests = [];
  const TU = dt.reduce((a, s) => a + s.units, 0), TD = dt.reduce((a, s) => a + s.defects, 0);
  for (const s of dt) {
    const n2 = TU - s.units, k2 = TD - s.defects, p = TD / TU;
    if (s.units < C.minUnits || n2 < C.minUnits || TD < C.minPooledDefects || !(p > 0 && p < 1)) continue;
    const z = (s.defects / s.units - k2 / n2) / Math.sqrt(p * (1 - p) * (1 / s.units + 1 / n2));
    dtests.push({ s, rest: k2 / n2, p: pTwoSided(z) });
  }
  bh(dtests.map((x) => x.p)).forEach((q, i) => { dtests[i].q = q; });
  for (const x of dtests.filter((x) => x.q < C.alpha && x.s.defectRate > x.rest).sort((a, b) => a.q - b.q)) {
    hypotheses.push({ kind: '불량집중', process: x.s.name, hypothesis: `공정 "${x.s.name}"에서 불량이 집중적으로 발생(또는 이 공정에서 검출)되는 원인이 있을 가능성`,
      evidence: `불량률 ${(x.s.defectRate * 100).toFixed(2)}% (${x.s.units}개 중 ${x.s.defects}개) vs 나머지 공정 ${(x.rest * 100).toFixed(2)}%, q=${x.q.toFixed(4)}`,
      verify: `"${x.s.name}"의 설비·작업자·자재 조건별 불량률 분해(quality.js로 같은 기록 분석)와 최근 조건 변경 이력 대조`,
      caveats: ['불량이 검출된 공정과 발생한 공정이 다를 수 있음(검사·후공정에서 발견되는 경우)', '상관이며 인과가 아님'] });
  }
  // (d) 재작업 루프(역방향 이동)
  for (const e of edges.filter((e) => e.backward && e.lots >= 5 && e.lots / lots.size >= C.reworkRate)) {
    hypotheses.push({ kind: '재작업', process: `${e.from}→${e.to}`, hypothesis: `"${e.from}" 이후 "${e.to}"${ro(e.to)} 되돌아가는 재작업이 반복되어 리드타임과 비용을 늘리고 있을 가능성`,
      evidence: `전체 로트의 ${(100 * e.lots / lots.size).toFixed(1)}% (${e.lots}/${lots.size}개)가 ${e.from}→${e.to}${ro(e.to)} 역행`, verify: `역행한 로트의 사유 코드(불량 유형, 규격 이탈)를 모아 상위 사유를 확인하고, 원공정(${e.to})의 조건과 대조`, caveats: ['역행 판정은 로트 내 평균 공정 순서 기준이라 정상적인 분기 공정도 역행으로 보일 수 있음'] });
  }
  // (e) 흐름 효율
  const fe = median(leadFlow);
  if (fe !== null && leadFlow.length >= C.minLots && fe < C.flowEff) {
    hypotheses.push({ kind: '대기지배', process: '전체', hypothesis: `로트가 공정을 통과하는 시간의 대부분이 대기여서, 개별 공정의 속도를 높여도 전체 리드타임이 크게 줄지 않을 가능성`,
      evidence: `흐름 효율(실제 작업시간 ÷ 전체 리드타임) 중앙값 ${(fe * 100).toFixed(0)}% (${leadFlow.length}개 로트)`, verify: '대기가 큰 구간(관계도의 붉은 선)부터 투입 순서, 배치 크기, 공정 간 이동 방식을 점검', caveats: ['야간·주말 공백이 포함되면 흐름 효율이 실제보다 낮게 나옴'] });
  }
  let outsideShare = null;
  if (cal) {
    const busyAll = rows.reduce((a, r) => a + (r.e.min - r.s.min), 0), busyIn = rows.reduce((a, r) => a + workMinutes(r.s.min, r.e.min, cal), 0);
    outsideShare = busyAll > 0 ? 1 - busyIn / busyAll : 0;
    if (outsideShare > 0.1) warnings.push(`⚠ 기록된 작업 시간의 ${(outsideShare * 100).toFixed(0)}%가 지정한 근무 달력 밖에서 이루어졌습니다. 야간조·특근이 있는 사업장이면 달력이 실제와 달라 대기시간이 과소 계산되고 병목이 누락될 수 있습니다. 달력을 실제 가동 시간에 맞게 수정하거나(예: 24시간 가동이면 "월-일 00:00-24:00") 적용하지 마세요.`);
  }
  if (cal) warnings.push(`근무 달력(${cal.text}${cal.holidays.size ? `, 휴일 ${cal.holidays.size}일` : ''})을 적용해 대기시간을 근무 시간 기준으로 계산했습니다. 처리시간은 실제 경과 시간 그대로입니다.`);
  else warnings.push('근무 달력을 적용하지 않아 대기시간에 야간·주말·휴일이 포함됩니다. --calendar "월-금 08:00-17:00 12:00-13:00"처럼 주면 근무 시간 기준으로 다시 계산합니다.');
  warnings.push(`동시에 여러 공정을 비교하므로 Benjamini–Hochberg로 보정했습니다 (기준 q<${C.alpha}). 결과가 없는 것은 "문제 없음"이 아니라 표본 부족일 수 있습니다.`);
  const shown = new Set([...stat].sort((a, b) => b.lots - a.lots).slice(0, C.maxProcesses).map((s) => s.name));
  const flagged = new Map();
  hypotheses.forEach((h) => { const k = h.process; (flagged.get(k) || flagged.set(k, new Set()).get(k)).add(h.kind); });
  return {
    ok: true, calendar: cal ? cal.text : null, outsideShare, summary: { lots: lots.size, events: rows.length, rework: reworkLots / lots.size, flowEfficiency: fe, basis },
    processes: stat, edges, hypotheses, warnings,
    graph: { nodes: stat.filter((s) => shown.has(s.name)).map((s) => ({ ...s, flags: [...(flagged.get(s.name) || [])] })), edges: edges.filter((e) => shown.has(e.from) && shown.has(e.to)), waitBase: median(stat.map((s) => s.waitMed).filter((x) => x !== null)) },
  };
}

const fmtMin = (m) => (m === null || m === undefined ? '-' : m < 60 ? `${m.toFixed(0)}분` : `${(m / 60).toFixed(1)}시간`);
function toMarkdown(r) {
  const L = ['# 공정 흐름 분석 (병목 후보 가설)', '', `> ${r.calendar ? '대기시간은 지정한 근무 달력 기준입니다.' : '대기시간에는 야간·주말·교대 공백이 포함됩니다.'} 아래 항목은 원인이 확정된 것이 아니라 확인할 가설입니다.`];
  r.warnings.forEach((w) => L.push(`> ${w}`));
  if (!r.ok) return L.join('\n') + '\n';
  L.push('', `- 로트 ${r.summary.lots}개, 이벤트 ${r.summary.events}건, 재작업 로트 ${(r.summary.rework * 100).toFixed(1)}%${r.summary.flowEfficiency !== null ? `, 흐름 효율 중앙값 ${(r.summary.flowEfficiency * 100).toFixed(0)}%` : ''}`, '', '## 공정별 요약', '| 공정 | 로트 | 처리(중앙) | 앞 대기(중앙/p90) | 불량률 |', '|---|---|---|---|---|');
  r.processes.forEach((p) => L.push(`| ${p.name} | ${p.lots} | ${fmtMin(p.cycleMed)} | ${fmtMin(p.waitMed)} / ${fmtMin(p.waitP90)} | ${p.defectRate === null ? '-' : (p.defectRate * 100).toFixed(2) + '%'} |`));
  L.push('', '## 검증할 가설');
  if (!r.hypotheses.length) L.push('- 통계적으로 유의한 병목·불량 집중이 없습니다 (표본 부족 가능성 포함).');
  r.hypotheses.forEach((h) => { L.push(`- [${h.kind}] ${h.hypothesis}`, `  - 근거: ${h.evidence}`, `  - 검증: ${h.verify}`); (h.caveats || []).forEach((c) => L.push(`  - ⚠ ${c}`)); });
  return L.join('\n') + '\n';
}

function toHtml(r) {
  const { flowGraph } = require('../viz/flow');
  const { CSS } = require('../viz/svg');
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const hyp = r.hypotheses.map((h) => `<tr><td>${esc(h.kind)}</td><td>${esc(h.hypothesis)}<div class="ev">${esc(h.evidence)}</div>${(h.caveats || []).map((c) => `<div class="ev">⚠ ${esc(c)}</div>`).join('')}</td><td>${esc(h.verify)}</td></tr>`).join('');
  const rowsP = r.ok ? r.processes.map((p) => `<tr><td>${esc(p.name)}</td><td>${p.lots}</td><td>${fmtMin(p.cycleMed)}</td><td>${fmtMin(p.waitMed)} / ${fmtMin(p.waitP90)}</td><td>${p.defectRate === null ? '-' : (p.defectRate * 100).toFixed(2) + '%'}</td></tr>`).join('') : '';
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>공정 흐름 관계도</title><style>
body{font:14px/1.55 -apple-system,"Malgun Gothic",sans-serif;margin:0;background:#f6f7f9;color:#1d2330}main{max-width:1300px;margin:0 auto;padding:24px}
table{width:100%;border-collapse:collapse;background:#fff;margin-bottom:12px}th,td{padding:7px 9px;border-bottom:1px solid #e3e6eb;text-align:left;vertical-align:top}th{background:#eef0f4;font-size:12px}
.note{background:#fff8e1;border-left:4px solid #9a6700;padding:8px 12px;margin:6px 0}.ev{color:#5a6475;font-size:12px;margin-top:4px}${CSS}</style></head><body><main>
<h1>공정 흐름 관계도와 병목 가설</h1><div class="note">${r.calendar ? '대기시간은 지정한 근무 달력 기준입니다.' : '대기시간에는 야간·주말·교대 공백이 포함됩니다.'} 병목 후보와 불량 집중은 통계적 신호일 뿐 원인이 확정된 것이 아니며, 현장 확인이 필요합니다.</div>
${r.warnings.map((w) => `<div class="note">${esc(w)}</div>`).join('')}${r.ok ? flowGraph(r).html : ''}
${r.ok ? `<h2>공정별 요약</h2><table><tr><th>공정</th><th>로트</th><th>처리(중앙)</th><th>앞 대기(중앙/p90)</th><th>불량률</th></tr>${rowsP}</table><h2>검증할 가설 (${r.hypotheses.length}건)</h2>${r.hypotheses.length ? `<table><tr><th>구분</th><th>가설과 근거</th><th>검증 방법</th></tr>${hyp}</table>` : '<p>통계적으로 유의한 병목·불량 집중이 없습니다 (표본 부족 가능성 포함).</p>'}` : ''}</main></body></html>`;
}

module.exports = { analyze, toMarkdown, toHtml, mwu, parseTs, workMinutes, parseCalendar };
