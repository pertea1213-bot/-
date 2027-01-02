#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const { loadBenchmark } = require('../src/finance/benchmark');
const F = require('../src/finance');
const { loadKbFile } = require('../src/diagnosis/kb');
const { fromFinance } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const R = require('../src/diagnosis/report');

const HELP = `재무제표 비율 진단 (기준표 비교)

  node bin/finance.js <재무제표.xlsx|csv> --benchmark <기준표.csv|xlsx> [--industry 업종] [--size 규모] [--stat mean|median] [--method avg|end] [--no-causes] [--kb 파일] [--answers 답변.json] [--out 경로]

원인 가설: 기준 대비 주의·미흡 비율에서 초안 지식베이스(knowledge/finance-causes.draft.json)의 원인 후보와 개선 방향을 <out>-causes.html/.md/.json에 함께 만듭니다.

재무제표: 과목 | 당기 | 전기 형태의 엑셀/CSV (대차대조표·손익계산서가 여러 시트여도 됨). PDF는 지원하지 않습니다.
기준표 열: 업종, 규모, 지표, 평균 (평균 대신 중앙값만 있어도 됨; --stat median으로 중앙값 비교. 선택: 중앙값, 기준연도, 출처, 산식) — 값은 사용자가 공식 자료에서 옮겨 와야 합니다.
출력: <out>.html .json .md  (기본 ontology-report/finance)`;

(async () => {
  const a = process.argv.slice(2);
  const o = { files: [], out: 'ontology-report/finance', method: 'avg' };
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '--benchmark') o.benchmark = a[++i];
    else if (k === '--industry') o.industry = a[++i];
    else if (k === '--size') o.size = a[++i];
    else if (k === '--method') o.method = a[++i];
    else if (k === '--stat') o.stat = a[++i];
    else if (k === '--out') o.out = a[++i];
    else if (k === '--no-causes') o.noCauses = true;
    else if (k === '--kb') o.kb = a[++i];
    else if (k === '--answers') o.answers = a[++i];
    else if (k === '-h' || k === '--help') { console.log(HELP); return; }
    else if (k.startsWith('--')) { console.error(`알 수 없는 옵션: ${k}`); process.exit(2); }
    else o.files.push(k);
  }
  if (!o.files.length || !o.benchmark) { console.log(HELP); process.exit(2); }
  if (o.stat && !['mean', 'median'].includes(o.stat)) { console.error('--stat은 mean 또는 median'); process.exit(2); }
  if (!['avg', 'end'].includes(o.method)) { console.error('--method는 avg 또는 end'); process.exit(2); }
  const { docs, warnings } = await readCorpus(o.files.map((file) => ({ file })));
  if (!docs.length) { console.error('읽을 수 있는 재무제표가 없습니다.\n' + warnings.map((w) => ' - ' + w).join('\n')); process.exit(2); }
  const rep = F.run(docs, await loadBenchmark(o.benchmark), o);
  rep.warnings.push(...warnings);
  if (!o.noCauses && !rep.blocked) {
    const kb = await loadKbFile(o.kb || path.join(__dirname, '..', 'knowledge', 'finance-causes.draft.json'));
    const signals = fromFinance(rep);
    const answers = o.answers ? JSON.parse(fs.readFileSync(o.answers, 'utf8')) : {};
    const ranked = rank(kb, signals, { answers, topN: 5 });
    const notice = ['이 결과는 기준표 대비 "주의·미흡" 비율에서 끌어낸 원인 후보이며 원인이 확정된 것이 아닙니다. "증거 강도"는 상대 표시이며 확률이 아닙니다.', '원인 후보와 개선 방향은 재무비율 일반 해석에 기반한 초안 지식베이스에서 나옵니다. 귀사·업종 사정으로 교체하기 전에는 일반론일 수 있습니다. 공식 평가·회계 자문이 아닙니다.'];
    const warn = rep.warnings.map((w) => w.replace(/^⚠\s*/, ''));
    if (/draft|초안/i.test(`${kb.version} ${kb.name}`)) warn.push('지식베이스가 초안입니다.');
    const drep = R.build({ problem: '재무비율 기준 대비 이탈의 원인 가설', target: null, q: null, flow: null, signals, ranked, kb, gapUsed: false, noGapWarn: true, warnings: warn, notice });
    const base = path.basename(o.out);
    fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
    fs.writeFileSync(o.out + '-causes.html', R.toHtml(drep));
    fs.writeFileSync(o.out + '-causes.json', JSON.stringify(drep, null, 2));
    fs.writeFileSync(o.out + '-causes.md', R.toMarkdown(drep));
    fs.writeFileSync(o.out + '-case.md', require('../src/finance/casereport').toMarkdown(require('../src/finance/casereport').build({ rep, ranked })));
    rep.diagnosis = { file: base + '-causes.md', htmlFile: base + '-causes.html', kbNote: kb.note || '', top: ranked.top };
  }
  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out + '.html', F.toHtml(rep));
  fs.writeFileSync(o.out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(o.out + '.md', F.toMarkdown(rep));
  process.stdout.write(F.toMarkdown(rep));
  console.log(`\n보고서: ${o.out}.html / .json / .md`);
  if (rep.blocked) process.exit(1);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
