#!/usr/bin/env node
'use strict';
const fs = require('fs');
const { load } = require('../src/onto/model');
const { validate } = require('../src/onto/validate');
const { loadDomain, coverageMarkdown } = require('../src/onto/seed');
const [cmd, arg, ...rest] = process.argv.slice(2);
const usage = () => { console.error('사용법:\n  onto.js model                  상위 모델 요약\n  onto.js coverage <FDE 폴더>    FDE v6 사례 수용 점검\n  onto.js validate <그래프.json> 사례 그래프 검증\n  onto.js ingest <재무제표...> --out <후보.json> [--company 이름]  결산서를 후보 그래프(전부 미확인)로\n  onto.js finance <재무제표...> --benchmark <기준표> --out <그래프.json> [--industry --size --stat --company]  결산서+기준표 → 후보 그래프(산출 노드 포함)\n  onto.js survey --self <응답표> [--consultant <응답표>] --out <그래프.json> [--graph 기존그래프.json --company 이름]  자체·공동 진단 응답 → 주장·영역 점검(전부 미확인)\n  onto.js recovery <모델.json> --out <그래프.json> [--graph 기존그래프.json --company 이름]  기업회생 모델(청산·계속기업가치·차입금) → 산출·가정(전부 미확인)\n  onto.js job <명세서.job.json>  직무 로직 명세서 검증(패턴·유형·입력 막힘)\n  onto.js confirm <후보.json> <id,id,...> --by 이름 --at YYYY-MM-DD [--source 위치] [--out 파일]\n  onto.js diagnose <그래프.json> [--standard 파일.json]  진단(위반·격차·패턴→가설)\n  onto.js standard-template [--out 파일.csv]   표준 요건 표 양식(예시 3행 포함)\n  onto.js standard <표.csv|xlsx> --out <표준.json> [--name 이름]  요건 표를 표준으로 변환·검증\n  onto.js input <그래프.json>   판단 입력(확정분)과 제외 사유 요약'); process.exit(2); };
try {
  const M = load();
  if (cmd === 'model') {
    console.log(`${M.name} ${M.version} (${M.status})\n유형 ${M.types.length}: ${M.types.map((t) => t.name).join(', ')}\n관계 ${M.relations.length}: ${M.relations.map((r) => r.name).join(', ')}\n제약 ${M.constraints.length}`);
  } else if (cmd === 'coverage') {
    if (!arg) usage();
    const c = loadDomain(arg, M);
    process.stdout.write(coverageMarkdown(c));
    process.exit(c.ok ? 0 : 1);
  } else if (cmd === 'validate') {
    if (!arg) usage();
    const r = validate(JSON.parse(fs.readFileSync(arg, 'utf8')), M);
    for (const v of r.all) console.log(`[${v.severity === 'error' ? '오류' : '경고'}] ${v.code} ${v.message}`);
    console.log(r.ok ? `통과(경고 ${r.warnings.length}건)` : `실패(오류 ${r.errors.length}건, 경고 ${r.warnings.length}건)`);
    process.exit(r.ok ? 0 : 1);
  } else if (cmd === 'ingest') {
    const files = [arg, ...rest].filter((x) => x && !x.startsWith('--'));
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const out = opt('--out'); if (!files.length || !out) usage();
    const drop = new Set([out, opt('--company')]);
    const inputs = files.filter((f) => !drop.has(f));
    (async () => {
      const { readCorpus } = require('../src/loader');
      const { readStatements } = require('../src/finance/statements');
      const { fromStatements, traceAll } = require('../src/onto/ingest');
      const { docs } = await readCorpus(inputs.map((file) => ({ file })));
      const g = fromStatements(readStatements(docs), { company: opt('--company') || '대상 기업', file: inputs.map((f) => require('path').basename(f)).join(', ') });
      fs.writeFileSync(out, JSON.stringify(g, null, 1));
      const t = traceAll(g);
      console.log(`후보 노드 ${g.nodes.length}, 관계 ${g.edges.length} (전부 미확인). 기록 ${t.traced}/${t.total} 원자료 위치 역추적 가능 → ${out}`);
    })().catch((e) => { console.error(e.message); process.exit(2); });
  } else if (cmd === 'finance') {
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const out = opt('--out'), bm = opt('--benchmark');
    const opts = new Set(['--out', '--benchmark', '--industry', '--size', '--stat', '--company']);
    const args = process.argv.slice(3), files = args.filter((a, i) => !a.startsWith('--') && !opts.has(args[i - 1]));
    if (!files.length || !out || !bm) usage();
    (async () => {
      const { readCorpus } = require('../src/loader');
      const { readStatements } = require('../src/finance/statements');
      const { loadBenchmark } = require('../src/finance/benchmark');
      const F = require('../src/finance');
      const { fromStatements } = require('../src/onto/ingest');
      const { attachFinance } = require('../src/onto/finance');
      const { docs } = await readCorpus(files.map((file) => ({ file })));
      const rep = F.run(docs, await loadBenchmark(bm), { industry: opt('--industry'), size: opt('--size'), stat: opt('--stat') || 'mean' });
      if (rep.blocked) throw new Error('입력 검증 오류로 산출을 만들지 않았습니다. 기존 finance 명령으로 오류 내용을 확인하세요.');
      const g = attachFinance(fromStatements(readStatements(docs), { company: opt('--company') || '대상 기업', file: files.map((f) => require('path').basename(f)).join(', ') }), rep);
      fs.writeFileSync(out, JSON.stringify(g, null, 1));
      console.log(`노드 ${g.nodes.length}, 관계 ${g.edges.length}, 산출 ${g.nodes.filter((n) => n.type === 'judgement').length}건 (전부 미확인) → ${out}`);
    })().catch((e) => { console.error(e.message); process.exit(2); });
  } else if (cmd === 'survey') {
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const out = opt('--out'), self = opt('--self'), cons = opt('--consultant');
    if (!out || (!self && !cons)) usage();
    (async () => {
      const path = require('path');
      const { readCorpus } = require('../src/loader');
      const A = require('../src/assess');
      const { attachAssessment } = require('../src/onto/assess');
      const { fromStatements } = require('../src/onto/ingest');
      const bank = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'knowledge', 'assessment.draft.json'), 'utf8'));
      const resp = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
      for (const [f, who] of [[self, 'self'], [cons, 'consultant']]) {
        if (!f) continue;
        const c = await readCorpus([{ file: f }]);
        const r = A.readResponses(c.docs.flatMap((d) => d.tables), bank.items, who);
        if (!r.found) throw new Error(`${path.basename(f)}: 항목ID와 점수 열이 있는 표를 찾지 못했습니다.`);
        Object.assign(resp.self, r.self); Object.assign(resp.consultant, r.consultant); Object.assign(resp.evidence, r.evidence); resp.warnings.push(...r.warnings);
      }
      const base = opt('--graph') ? JSON.parse(fs.readFileSync(opt('--graph'), 'utf8')) : { nodes: [], edges: [] };
      const g = attachAssessment(base, A.analyze(bank, resp), { company: opt('--company') || '대상 기업', file: [self, cons].filter(Boolean).map((f) => path.basename(f)).join(', ') });
      fs.writeFileSync(out, JSON.stringify(g, null, 1));
      for (const w of resp.warnings) console.error('경고: ' + w);
      console.log(`노드 ${g.nodes.length}, 관계 ${g.edges.length}, 영역 점검 ${g.nodes.filter((n) => n.id.startsWith('JDG-A-')).length}건, 응답 주장 ${g.nodes.filter((n) => n.type === 'claim').length}건 (전부 미확인) → ${out}`);
    })().catch((e) => { console.error(e.message); process.exit(2); });
  } else if (cmd === 'recovery') {
    const C = require('../src/recovery/ctp'), { attachRecovery } = require('../src/onto/recovery');
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    if (!arg || !opt('--out')) usage();
    const model = JSON.parse(fs.readFileSync(arg, 'utf8'));
    const res = C.analyze(model);
    const base = opt('--graph') ? JSON.parse(fs.readFileSync(opt('--graph'), 'utf8')) : { nodes: [], edges: [] };
    const g = attachRecovery(base, res, model, { company: opt('--company') || '대상 기업', file: require('path').basename(arg) });
    fs.writeFileSync(opt('--out'), JSON.stringify(g, null, 1));
    const L = res.liquidation, G = res.goingConcern, K = res.compare, n0 = (x) => Math.round(x).toLocaleString('ko-KR');
    console.log(`청산가치 ${n0(L.liquidationValue)} / 부채 ${n0(L.debt)} (자산 조정 ${L.assets.adjRatePct}%)`);
    console.log(`계속기업가치 ${n0(G.ev)} (영구가치 ${G.tvSharePct}%, 할인율 ${G.rate * 100}%) → ${K.gcAhead ? '계속기업가치 우위' : '청산가치 우위'}, 채권자 회수율 계속 ${Math.round(K.recoveryGoingConcern * 10000) / 100}% / 청산 ${Math.round(K.recoveryLiquidation * 10000) / 100}%`);
    if (res.affordableDebt) console.log(`적정차입금 ${n0(res.affordableDebt.affordable)} 대비 기존 ${n0(res.affordableDebt.existing)} (${res.affordableDebt.excessRatio}배, 영업주기 ${res.affordableDebt.cycleDays}일)`);
    for (const d of res.defense || []) console.log(`방어기간 매출 ${d.scenario * 100}%: ${d.survivesHorizon ? '36개월 이상' : d.defenseMonths + '개월'}`);
    for (const a of res.audit) console.log(`검산 [${a.code}] ${a.message}`);
    for (const w of L.warnings) console.log(`경고 ${w}`);
    console.log(`산출 ${g.nodes.filter((x) => x.type === 'judgement').length}건, 가정 ${g.nodes.filter((x) => x.type === 'claim').length}건 (전부 미확인) → ${opt('--out')}`);
  } else if (cmd === 'job') {
    const { checkJob } = require('../src/onto/job');
    const { load } = require('../src/onto/model');
    const { loadPatterns } = require('../src/onto/diagnose');
    const { DEFS } = require('../src/finance/ratios');
    const lp = loadPatterns();
    const job = JSON.parse(fs.readFileSync(arg, 'utf8'));
    const r = checkJob(job, { model: load(), patterns: lp.patterns || lp, judgementNames: new Set([...DEFS.map((d) => d.name), '영업이익 증감 분해', '현금성 자산 변동', ...['인사', '마케팅', '생산', '품질', '재무'].map((a) => '설문 영역 점검: ' + a), ...require('../src/onto/recovery').JUDGEMENT_NAMES]) });
    console.log(`${job.name}(${job.status}): ${r.ok ? '통과' : '오류 ' + r.errors.length + '건'}`);
    for (const e of r.errors) console.log('  오류: ' + e);
    for (const w of r.warnings) console.log('  경고: ' + w);
    for (const b of r.blocked) console.log('  막힘: ' + b);
    if (!r.ok) process.exit(1);
  } else if (cmd === 'confirm') {
    const { confirm } = require('../src/onto/ingest');
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const g = JSON.parse(fs.readFileSync(arg, 'utf8'));
    const ids = String(rest[0] || '').split(',').filter(Boolean);
    const r = confirm(g, ids, { by: opt('--by'), at: opt('--at'), source: opt('--source') });
    fs.writeFileSync(opt('--out') || arg, JSON.stringify(r, null, 1));
    console.log(`${ids.length}건 확정`);
  } else if (cmd === 'standard-template') {
    const St = require('../src/onto/standards');
    const i = process.argv.indexOf('--out');
    if (i > 0) { fs.writeFileSync(process.argv[i + 1], St.templateCsv()); console.log(`양식 저장: ${process.argv[i + 1]}`); } else process.stdout.write(St.templateCsv());
  } else if (cmd === 'standard') {
    const St = require('../src/onto/standards');
    const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
    const out = opt('--out'); if (!arg || !out) usage();
    (async () => {
      const { parseCsv, readXlsxSheets } = require('../src/adapters/table');
      const buf = fs.readFileSync(arg);
      const rows = /\.xlsx$/i.test(arg) ? (await readXlsxSheets(buf))[0].rows : parseCsv(buf.toString('utf8'));
      const r = St.fromRows(rows, M, { name: opt('--name') || require('path').basename(arg).replace(/\.[^.]+$/, '') });
      r.warnings.forEach((w) => console.log(`[경고] ${w}`));
      if (!r.standard) { r.errors.forEach((e) => console.error(`[오류] ${e}`)); console.error(`변환 실패(오류 ${r.errors.length}건)`); process.exit(1); }
      fs.writeFileSync(out, JSON.stringify(r.standard, null, 1));
      console.log(`요건 ${r.standard.requirements.length}개 변환 → ${out} (초안·미승인으로 표시됨)`);
    })().catch((e) => { console.error(e.message); process.exit(2); });
  } else if (cmd === 'diagnose') {
    const D = require('../src/onto/diagnose');
    const i = process.argv.indexOf('--standard');
    const stds = i > 0 ? [JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8'))] : [];
    process.stdout.write(D.toMarkdown(D.diagnose(JSON.parse(fs.readFileSync(arg, 'utf8')), M, { standards: stds })));
  } else if (cmd === 'input') {
    const { judgementInput } = require('../src/onto/ingest');
    const j = judgementInput(JSON.parse(fs.readFileSync(arg, 'utf8')));
    console.log(`판단 입력: 노드 ${j.nodes.length}, 관계 ${j.edges.length} / 제외 ${j.excluded.length}`);
  } else usage();
} catch (e) { console.error(e.message); process.exit(2); }
