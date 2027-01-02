#!/usr/bin/env node
'use strict';
/* 브라우저용 엔진 번들 생성: src/의 재무·진단 모듈을 수정 없이 한 파일(engine.js)로 묶는다. 축소하지 않는다.
   사용: node web/build-engine.js   (src/가 바뀌면 다시 실행. test/web.test.js가 최신 여부를 검사한다) */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const MODS = { 'onto/evidence': 'src/onto/evidence.js', 'onto/model': 'src/onto/model.js', 'onto/validate': 'src/onto/validate.js', 'onto/ingest': 'src/onto/ingest.js', 'onto/finance': 'src/onto/finance.js', 'onto/action': 'src/onto/action.js', 'onto/diagnose': 'src/onto/diagnose.js', 'onto/assess': 'src/onto/assess.js', 'onto/recovery': 'src/onto/recovery.js', 'recovery/ctp': 'src/recovery/ctp.js', 'valuation/model': 'src/valuation/model.js', 'valuation/techvalue': 'src/valuation/techvalue.js', 'finance/competitiveness': 'src/finance/competitiveness.js', util: 'src/util.js', 'finance/statements': 'src/finance/statements.js', 'finance/ratios': 'src/finance/ratios.js', 'finance/benchmark': 'src/finance/benchmark.js',
  'finance/decompose': 'src/finance/decompose.js', 'finance/index': 'src/finance/index.js', 'diagnosis/match': 'src/diagnosis/match.js', 'diagnosis/signals': 'src/diagnosis/signals.js', tableutil: 'src/tableutil.js', 'assess/index': 'src/assess/index.js', 'assess/causes': 'src/assess/causes.js', 'assess/csv': 'src/assess/csv.js', 'project/index': 'src/project/index.js', 'project/report': 'src/project/report.js' };
// 표 어댑터는 무겁고 exceljs에 의존하므로 CSV 파서만 떼어 쓴다.
const table = read('src/adapters/table.js');
const csvSrc = table.slice(table.indexOf('function detectDelimiter'), table.indexOf('/* ---------- 헤더 역할 판별'));
const SRC = { ...Object.fromEntries(Object.entries(MODS).map(([k, f]) => [k, read(f)])),
  'adapters/table': `'use strict';\n${csvSrc}\nconst readXlsxSheets = async () => { throw new Error('브라우저에서는 xlsx 기준표를 직접 읽지 않습니다'); };\nmodule.exports = { parseCsv, readXlsxSheets };` };
const STUB = ['fs', 'path', 'crypto', 'jszip']; // 브라우저에서 쓰지 않는 경로(파일 입출력·해시·docx)용 빈 모듈

let out = `/* 자동 생성 파일 — 직접 고치지 마세요. node web/build-engine.js 로 src/에서 다시 만듭니다. */\n(function (global) {\n'use strict';\nconst defs = {};\nconst cache = {};\n`;
for (const [name, src] of Object.entries(SRC)) out += `defs[${JSON.stringify(name)}] = function (module, exports, require) {\n${src}\n};\n`;
out += `
function norm(from, p) {
  if (!p.startsWith('.')) return p;
  const parts = from.split('/').slice(0, -1).concat(p.split('/'));
  const st = [];
  for (const x of parts) { if (x === '.' || x === '') continue; if (x === '..') st.pop(); else st.push(x); }
  return st.join('/');
}
function load(name) {
  if (cache[name]) return cache[name].exports;
  if (!defs[name]) throw new Error('모듈 없음: ' + name);
  const m = { exports: {} }; cache[name] = m;
  defs[name](m, m.exports, (p) => { const n = norm(name, p); return ${JSON.stringify(STUB)}.includes(n) ? {} : load(n); });
  return m.exports;
}
const F = load('finance/index'), B = load('finance/benchmark'), D = load('finance/decompose'), M = load('diagnosis/match'), S = load('diagnosis/signals'), T = load('adapters/table'), A = load('assess/index'), AC = load('assess/causes'), AV = load('assess/csv'), PJ = load('project/index'), PR = load('project/report');
const OM = load('onto/model'), OV = load('onto/validate'), OI = load('onto/ingest'), OF = load('onto/finance'), OD = load('onto/diagnose'), OE = load('onto/evidence'), OA = load('onto/action'), OS = load('onto/assess');
const ST = load('finance/statements');
const RC = load('recovery/ctp'), ORC = load('onto/recovery'), TV = load('valuation/techvalue'), CP = load('finance/competitiveness');
global.Diag = {
  Onto: {
    model: OM.check, validate: OV.validate, basisClass: OE.basisClass, chainCap: OE.chainCap, STATUS: OE.STATUS,
    /** docs+기준표 → 후보 그래프(전부 미확인). 산출 노드 포함 */
    build: (docs, bench, opts, meta) => { const rep = F.run(docs, bench, opts || {}); if (rep.blocked) return { blocked: true, report: rep }; return { blocked: false, report: rep, graph: OF.attachFinance(OI.fromStatements(ST.readStatements(docs), meta || {}), rep) }; },
    confirm: OI.confirm, reject: OI.reject, judgementInput: OI.judgementInput, traceAll: OI.traceAll,
    /** 설문: 자체·컨설턴트 응답 문서 → 기존 그래프(없으면 빈 그래프)에 주장·영역 점검 노드를 붙인다(전부 미확인) */
    attachSurvey: (g, bank, selfDocs, consDocs, meta) => {
      const resp = { self: {}, consultant: {}, evidence: {}, warnings: [], found: 0 };
      for (const [docs, who] of [[selfDocs, 'self'], [consDocs, 'consultant']]) for (const d of docs) {
        const r = A.readResponses(d.tables, bank.items, who);
        if (!r.found) { resp.warnings.push(d.name + ': 항목ID와 점수 열이 있는 표를 찾지 못했습니다.'); continue; }
        Object.assign(resp.self, r.self); Object.assign(resp.consultant, r.consultant); Object.assign(resp.evidence, r.evidence); resp.warnings.push(...r.warnings); resp.found += r.found;
      }
      if (!resp.found) return { graph: null, warnings: resp.warnings };
      return { graph: OS.attachAssessment(g || { nodes: [], edges: [] }, A.analyze(bank, resp), meta || {}), warnings: resp.warnings };
    },
    /** 기업회생 모델 → 계산 결과와 후보 그래프(전부 미확인) */
    recovery: (model, base, meta) => { const res = RC.analyze(model); return { res, graph: ORC.attachRecovery(base || { nodes: [], edges: [] }, res, model, meta || {}) }; },
    diagnose: OD.diagnose, diagnosisMarkdown: OD.toMarkdown, action: OA,
  },
  parseCsv: T.parseCsv,
  parseBenchmark: (rows) => B.parseBenchmarkRows(rows),
  /** docs: [{tables:[{sheet, rows}]}] */
  runFinance: (docs, bench, opts) => F.run(docs, bench, opts || {}),
  financeMarkdown: F.toMarkdown,
  decomposeMarkdown: D.toMarkdown,
  signalsFromFinance: S.fromFinance,
  rank: M.rank,
  readResponses: A.readResponses,
  analyzeAssess: A.analyze,
  rankAssess: AC.rankAssess,
  mergeKbs: AC.mergeKbs,
  responsesCsv: AV.toCsv,
  TechValue: TV,
  Competitiveness: CP,
  Project: PJ,
  projectMarkdown: PR.toMarkdown,
};
})(typeof window !== 'undefined' ? window : globalThis);
`;
fs.writeFileSync(path.join(__dirname, 'engine.js'), out);
fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
fs.copyFileSync(path.join(root, 'benchmarks/bok-2025.csv'), path.join(__dirname, 'data/bok-2025.csv'));
fs.copyFileSync(path.join(root, 'knowledge/finance-causes.draft.json'), path.join(__dirname, 'data/finance-causes.json'));
const cp = (from, to) => fs.copyFileSync(path.join(root, from), path.join(__dirname, 'data', to));
cp('knowledge/assessment.draft.json', 'assessment.json');
cp('knowledge/onto/upper-model.v0.json', 'onto-model.json');
cp('docs/examples/recovery-model.sample.json', 'recovery-sample.json');
cp('knowledge/onto/patterns.draft.json', 'onto-patterns.json');
for (const k of ['quality', 'production', 'finance', 'hr', 'marketing']) cp(`knowledge/${k}-assess-causes.draft.json`, `kb-${k}-assess.json`);
console.log(`web/engine.js ${(out.length / 1024).toFixed(0)}KB, web/data/*`);
