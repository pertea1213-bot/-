#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { loadAll } = require('../src/loader');
const { diagnose, RULES } = require('../src/rules');
const { assess, SURVEY_TEMPLATE } = require('../src/readiness');
const { summarize, toHtml, toMarkdown } = require('../src/report');
const { ontologyGraph } = require('../src/viz/ontology');
const base = require('../src/config');

const HELP = `온톨로지 진단 프로그램

사용법:
  node bin/diagnose.js <파일...> [옵션]
  node bin/diagnose.js --text "고양이는 동물의 일종이다. 개는 동물의 일종이다."

입력: .ttl .nt .owl .rdf .json .jsonld .csv .tsv .xlsx .txt .md .docx .pptx .hwpx .pdf, 자연어(--text / --stdin)
옵션:
  --text <문장>        자연어를 직접 입력 (여러 번 지정 가능)
  --stdin              표준입력을 자연어로 읽음
  --survey <json>      조직 준비도 설문 응답 (양식: --survey-template)
  --survey-template    설문 양식을 출력하고 종료
  --config <json>      임계값/가중치/비활성 규칙 재정의 (예: {"disabled":["R14"]})
  --out <경로>         출력 접두사 (기본: ./ontology-report/report) → .html .json .md
  --fail-on <등급>     error|warn 이상이 있으면 종료코드 1 (CI용)
  --list-rules         규칙 목록 출력`;

function parseArgs(argv) {
  const a = { files: [], texts: [], out: 'ontology-report/report' };
  for (let i = 0; i < argv.length; i++) {
    const x = argv[i];
    const val = () => { if (i + 1 >= argv.length) throw new Error(`${x} 값이 필요합니다`); return argv[++i]; };
    if (x === '--text') a.texts.push(val());
    else if (x === '--stdin') a.stdin = true;
    else if (x === '--survey') a.survey = val();
    else if (x === '--survey-template') a.template = true;
    else if (x === '--config') a.config = val();
    else if (x === '--out') a.out = val();
    else if (x === '--fail-on') a.failOn = val();
    else if (x === '--list-rules') a.listRules = true;
    else if (x === '-h' || x === '--help') a.help = true;
    else if (x.startsWith('--')) throw new Error(`알 수 없는 옵션: ${x}`);
    else a.files.push(x);
  }
  return a;
}

(async () => {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { console.error(e.message); process.exit(2); }
  if (args.help || (!args.files.length && !args.texts.length && !args.stdin && !args.template && !args.listRules)) { console.log(HELP); process.exit(args.help ? 0 : 2); }
  if (args.template) { console.log(JSON.stringify(SURVEY_TEMPLATE, null, 2)); return; }
  if (args.listRules) { for (const [id, [t, s, c]] of Object.entries(RULES)) console.log(`${id}\t${s}\t${c}\t${t}`); return; }

  const cfg = JSON.parse(JSON.stringify(base));
  if (args.config) {
    const o = JSON.parse(fs.readFileSync(args.config, 'utf8'));
    Object.assign(cfg.thresholds, o.thresholds); Object.assign(cfg.weights, o.weights);
    if (o.disabled) cfg.disabled = o.disabled;
    if (o.dataShare !== undefined) cfg.dataShare = o.dataShare;
  }
  const inputs = args.files.map((f) => ({ file: f }));
  args.texts.forEach((t, i) => inputs.push({ name: `입력문장${i + 1}.txt`, text: t, kind: 'text' }));
  if (args.stdin) inputs.push({ name: 'stdin.txt', text: fs.readFileSync(0, 'utf8'), kind: 'text' });

  const g = await loadAll(inputs);
  if (!g.nodes.size) {
    console.error('진단할 노드를 하나도 읽지 못했습니다.\n' + g.warnings.map((w) => ' - ' + w).join('\n'));
    process.exit(2);
  }
  let survey = null;
  if (args.survey) survey = JSON.parse(fs.readFileSync(args.survey, 'utf8'));
  const diag = diagnose(g, cfg);
  const ready = assess(g, diag, cfg, survey);
  const rep = summarize(g, diag, ready);

  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  fs.writeFileSync(args.out + '.html', toHtml(rep, ontologyGraph(g, diag.issues).html));
  fs.writeFileSync(args.out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(args.out + '.md', toMarkdown(rep));
  process.stdout.write(toMarkdown(rep));
  console.log(`\n보고서: ${args.out}.html / .json / .md`);

  if (args.failOn) {
    const bad = args.failOn === 'warn' ? rep.counts.error + rep.counts.warn : rep.counts.error;
    if (bad > 0) process.exit(1);
  }
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
