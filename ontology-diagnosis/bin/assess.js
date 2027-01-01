#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const A = require('../src/assess');
const R = require('../src/assess/report');
const { loadKbFile, validate } = require('../src/diagnosis/kb');
const { rank } = require('../src/diagnosis/match');
const { fromAssess, fromFinance } = require('../src/diagnosis/signals');
const DR = require('../src/diagnosis/report');

const HELP = `자체·공동 진단 (기업이 스스로, 또는 컨설턴트와 함께 운영 수준을 평가)

  1) 양식 만들기   node bin/assess.js template [출력.xlsx] [--self-only] [--area 품질] [--required-only]
  2) 결과 만들기   node bin/assess.js run <응답.xlsx...> [옵션]

옵션 (run):
  --self 파일...         자체평가 응답 파일(점수 열이 하나뿐일 때 평가자를 지정)
  --consultant 파일...   컨설턴트 응답 파일
  --docs 파일...         규정·절차 문서: 응답과 문서 점검 결과(충족/불일치/미확인)를 대조
  --finance 파일...      재무제표: 재무 데이터 기반 수준과 응답·데이터 불일치 점검
    --benchmark 기준표 [--industry 업종] [--size 규모] [--stat mean|median]   (--finance와 함께)
  --bank 파일            문항 은행(기본: knowledge/assessment.draft.json — 초안)
  --kb 파일              점검 결과 → 원인 가설 지식베이스(기본: 품질·생산·재무·인사·마케팅 체계 초안 5종. --finance를 주면 재무 데이터 원인 KB도 합쳐 설문·데이터를 교차 확인)
  --answers 답변.json    확인 질문 답변({"QX-02":{"q1":"yes"}})으로 원인 순위 조정
  --no-causes            원인 가설 단계를 건너뜀
  --company 이름         보고서에 표시할 이름(선택)
  --out 경로             기본 ontology-report/assess  (.html .md .json)

응답 파일은 template로 만든 양식(항목ID + 자체/컨설턴트 점수 열)을 그대로 쓰면 됩니다. 두 평가자는 서로 보지 않고 각자 채운 뒤 비교하는 것을 권합니다.`;

(async () => {
  const a = process.argv.slice(2);
  const o = { files: [], self: [], cons: [], docs: [], fin: [], out: 'ontology-report/assess' };
  if (!a.length || a[0] === '-h' || a[0] === '--help') { console.log(HELP); process.exit(a.length ? 0 : 2); }
  const cmd = a.shift();
  let cur = o.files;
  const opt = { '--self': o.self, '--consultant': o.cons, '--docs': o.docs, '--finance': o.fin };
  const pos = [];
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (opt[k]) cur = opt[k];
    else if (k === '--bank') o.bank = a[++i];
    else if (k === '--company') o.company = a[++i];
    else if (k === '--out') o.out = a[++i];
    else if (k === '--benchmark') o.benchmark = a[++i];
    else if (k === '--industry') o.industry = a[++i];
    else if (k === '--size') o.size = a[++i];
    else if (k === '--stat') o.stat = a[++i];
    else if (k === '--kb') o.kb = a[++i];
    else if (k === '--answers') o.answers = a[++i];
    else if (k === '--no-causes') o.noCauses = true;
    else if (k === '--self-only') o.selfOnly = true;
    else if (k === '--area') o.area = a[++i];
    else if (k === '--required-only') o.requiredOnly = true;
    else if (k.startsWith('--')) { console.error(`알 수 없는 옵션: ${k}`); process.exit(2); }
    else cur.push(k);
  }
  const bankFile = o.bank || path.join(__dirname, '..', 'knowledge', 'assessment.draft.json');
  const bank = JSON.parse(fs.readFileSync(bankFile, 'utf8'));
  if (!Array.isArray(bank.items) || !bank.items.length) { console.error('문항 은행에 items가 없습니다.'); process.exit(2); }

  if (cmd === 'template') {
    const out = o.files[0] || 'ontology-report/진단양식.xlsx';
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    const items = bank.items.filter((i) => (!o.area || i.area === o.area) && (!o.requiredOnly || i.priority === '필수'));
    if (!items.length) { console.error(`조건에 맞는 문항이 없습니다(영역: ${bank.areas.join(', ')}).`); process.exit(2); }
    await R.writeTemplate({ ...bank, items }, out, { withConsultant: !o.selfOnly });
    console.log(`양식: ${out} (${items.length}문항${o.area ? `, ${o.area}` : ''}${o.requiredOnly ? ', 필수만' : ''}). 점수 열을 채워 run에 넣으세요. 양식에 없는 문항은 미응답으로 처리되며, 하위 영역이 비면 "미진단"으로 표시됩니다.`);
    return;
  }
  if (cmd !== 'run') { console.log(HELP); process.exit(2); }

  const resp = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
  const merge = async (files, who) => {
    for (const f of files) {
      const c = await readCorpus([{ file: f }]);
      resp.warnings.push(...c.warnings);
      const r = A.readResponses(c.docs.flatMap((d) => d.tables), bank.items, who);
      if (!r.found) resp.warnings.push(`${path.basename(f)}: 항목ID와 점수 열이 있는 표를 찾지 못했습니다(template으로 만든 양식인지 확인).`);
      Object.assign(resp.self, r.self); Object.assign(resp.consultant, r.consultant); Object.assign(resp.evidence, r.evidence); resp.warnings.push(...r.warnings); resp.found += r.found;
    }
  };
  await merge(o.files, undefined); await merge(o.self, 'self'); await merge(o.cons, 'consultant');
  if (!resp.found) { console.error('읽은 응답이 없습니다.\n' + resp.warnings.map((w) => ' - ' + w).join('\n')); process.exit(1); }

  if (!Object.keys(resp.self).length && !Object.keys(resp.consultant).length) { console.error('점수가 하나도 입력되지 않았습니다. 양식의 점수 열(0~3)을 채운 뒤 다시 실행하세요.'); process.exit(1); }
  const opts = {};
  if (o.docs.length) {
    const { loadReference } = require('../src/gap/reference');
    const { analyze: gapAnalyze } = require('../src/gap/analyze');
    const dc = await readCorpus(o.docs.map((file) => ({ file })));
    resp.warnings.push(...dc.warnings);
    if (dc.docs.length) opts.gap = gapAnalyze(await loadReference(path.join(__dirname, '..', 'reference', 'standard-model.draft.json')), dc.docs);
  }
  if (o.fin.length) {
    if (!o.benchmark) { console.error('--finance에는 --benchmark가 필요합니다.'); process.exit(2); }
    const F = require('../src/finance');
    const { loadBenchmark } = require('../src/finance/benchmark');
    const fc = await readCorpus(o.fin.map((file) => ({ file })));
    resp.warnings.push(...fc.warnings);
    opts.finance = F.run(fc.docs, await loadBenchmark(o.benchmark), { industry: o.industry, size: o.size, stat: o.stat || 'mean' });
    if (opts.finance.blocked) resp.warnings.push('재무제표 입력 검증 오류로 재무 데이터 대조는 하지 않았습니다.');
  }
  const rep = A.analyze(bank, resp, opts);
  if (!o.noCauses) {
    let kb;
    if (o.kb) kb = await loadKbFile(o.kb);
    else {
      const ks = [];
      for (const f of ['quality-assess-causes.draft.json', 'production-assess-causes.draft.json', 'finance-assess-causes.draft.json', 'hr-assess-causes.draft.json', 'marketing-assess-causes.draft.json', ...(opts.finance && !opts.finance.blocked ? ['finance-causes.draft.json'] : [])]) ks.push(await loadKbFile(path.join(__dirname, '..', 'knowledge', f)));
      kb = validate({ name: '품질·생산·재무·인사·마케팅 체계 원인·개선 지식베이스 (초안)', version: ks.map((k) => k.version).join(' + '), note: ks.map((k) => k.note).join(' / '), causes: ks.flatMap((k) => k.causes) });
    }
    const signals = [...fromAssess(rep), ...(opts.finance && !opts.finance.blocked && !o.kb ? fromFinance(opts.finance) : [])];
    const answers = o.answers ? JSON.parse(fs.readFileSync(o.answers, 'utf8')) : {};
    const ranked = rank(kb, signals, { answers, topN: 10 });
    // 설문으로 나온 체계 원인이 재무 데이터 원인과 같은 방향이면 교차 확인으로 표시한다
    const present = new Set(ranked.all.filter((x) => !x.excluded).map((x) => x.causeId));
    for (const x of ranked.top) {
      const both = (x.related || []).filter((id) => present.has(id) && /^FR-/.test(id));
      if (both.length && /^FX-/.test(x.causeId)) x.cross = [`재무 데이터도 같은 방향: ${both.join(', ')} — 설문과 데이터가 일치하므로 우선 확인`, ...x.cross];
    }
    const notice = ['이 결과는 자체·공동 진단의 낮은 점수에서 끌어낸 원인 후보이며 원인이 확정된 것이 아닙니다. 설문(판단)에서 나온 신호라 데이터 신호보다 약하게 다루며, "증거 강도"는 상대 표시입니다.', '원인 후보와 개선 방향은 전 영역(품질·생산·재무·인사·마케팅) 초안 지식베이스에서 나옵니다. 귀사 방법론으로 교체하기 전에는 일반론입니다.'];
    const warn = resp.warnings.slice();
    if (/draft|초안/i.test(`${kb.version} ${kb.name}`)) warn.push('지식베이스가 초안입니다.');
    const drep = DR.build({ problem: '품질 체계 약점의 원인 가설', target: null, q: null, flow: null, signals, ranked, kb, gapUsed: false, noGapWarn: true, warnings: warn, notice });
    fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    fs.writeFileSync(o.out + '-causes.html', DR.toHtml(drep));
    fs.writeFileSync(o.out + '-causes.json', JSON.stringify(drep, null, 2));
    fs.writeFileSync(o.out + '-causes.md', DR.toMarkdown(drep));
    rep.diagnosis = { file: path.basename(o.out) + '-causes.md', htmlFile: path.basename(o.out) + '-causes.html', top: ranked.top.map((x) => ({ causeId: x.causeId, name: x.name, strength: x.strength, items: x.signals.map((s) => s.label), related: x.related })) };
  }
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  const meta = { company: o.company };
  fs.writeFileSync(o.out + '.html', R.toHtml(rep, meta));
  fs.writeFileSync(o.out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(o.out + '.md', R.toMarkdown(rep, meta));
  process.stdout.write(R.toMarkdown(rep, meta));
  console.log(`\n보고서: ${o.out}.html / .json / .md`);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
