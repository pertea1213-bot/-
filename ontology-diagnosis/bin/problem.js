#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { readCorpus } = require('../src/loader');
const Q = require('../src/quality/defects');
const Flow = require('../src/flow/process');
const { loadReference } = require('../src/gap/reference');
const { analyze: gapAnalyze } = require('../src/gap/analyze');
const { loadKbFile, validate } = require('../src/diagnosis/kb');
const { fromQuality, fromFlow, fromGap, fromTypes, fromAssess } = require('../src/diagnosis/signals');
const { rank } = require('../src/diagnosis/match');
const R = require('../src/diagnosis/report');
const { parseNum } = require('../src/finance/statements');

const HELP = `문제 진단 — 불량률 문제의 원인 가설과 개선 방향 (문제 → 위치 → 원인 → 방향)

  node bin/problem.js <불량데이터.xlsx|csv...> [옵션]                 (불량률 문제)
  node bin/problem.js --type 제도 <규정·평가표 문서...> [옵션]          (제도 문제: 평가·마케팅·생산·품질 체계)

  --type 불량|제도        문제 유형 (기본: 불량)
  --problem "문장"        문제 설명 (보고서에 기록)
  --target 1%             불량률 목표 (없으면 전반적 문제 신호를 만들지 않음)
  --flow 공정이력.xlsx     로트×공정 시각 기록 (재작업·공정 불량 신호 추가)
  --calendar "월-금 08:00-17:00 12:00-13:00"  (--flow와 함께) 대기시간을 근무 시간 기준으로 계산
  --docs 규정.docx ...    회사 규정·절차 문서 (표준 모델 점검으로 경영 영역 연계 표시). --docs 뒤 파일은 모두 문서로 취급
  --answers 답변.json      확인 질문 답변 (순위 조정)
  --answers-template 경로  확인 질문 답변 템플릿 생성
  --kb 지식베이스.json|xlsx 불량 원인·개선 지식베이스 (기본: knowledge/defect-causes.draft.json — 초안)
  --assess 결과.json      자체·공동 진단 결과(assess.js가 만든 .json): 낮은 품질 문항을 약한 신호로 더해 불량 원인 순위에 반영
  --system-kb 파일        제도 원인·개선 지식베이스 (기본: knowledge/system-causes.draft.json — 초안)
  --reference 기준모델     표준 모델 (기본: reference/standard-model.draft.json — 초안)
  --top 6                 상위 가설 개수
  --out 경로              출력 (기본 ontology-report/problem)  →  .html .md .json`;

const pctArg = (s) => { const t = String(s).trim(); const n = parseNum(t.replace('%', '')); if (n === null) return null; return t.includes('%') || n > 1 ? n / 100 : n; };

(async () => {
  const a = process.argv.slice(2);
  const o = { type: '불량', files: [], flow: [], docs: [], out: 'ontology-report/problem', kb: path.join(__dirname, '..', 'knowledge', 'defect-causes.draft.json'), top: 6 };
  let mode = 'files';
  for (let i = 0; i < a.length; i++) {
    const k = a[i];
    if (k === '-h' || k === '--help') { console.log(HELP); return; }
    if (k === '--problem') o.problem = a[++i];
    else if (k === '--target') { o.target = pctArg(a[++i]); if (o.target === null || !(o.target > 0 && o.target < 1)) { console.error('--target은 0~100% 사이 값이어야 합니다 (예: 1% 또는 0.01).'); process.exit(2); } }
    else if (k === '--flow') o.flow.push(a[++i]);
    else if (k === '--calendar') o.cal = a[++i];
    else if (k === '--docs') mode = 'docs';
    else if (k === '--answers') o.answers = a[++i];
    else if (k === '--answers-template') o.tpl = a[++i];
    else if (k === '--kb') o.kb = a[++i];
    else if (k === '--system-kb') o.skb = a[++i];
    else if (k === '--assess') o.assess = a[++i];
    else if (k === '--reference') o.ref = a[++i];
    else if (k === '--type') { o.type = a[++i]; if (!['불량', '제도'].includes(o.type)) { console.error('--type은 불량 또는 제도여야 합니다.'); process.exit(2); } }
    else if (k === '--top') o.top = Number(a[++i]);
    else if (k === '--out') o.out = a[++i];
    else if (k.startsWith('--')) { console.error(`알 수 없는 옵션: ${k}`); process.exit(2); }
    else (mode === 'docs' ? o.docs : o.files).push(k);
  }
  if (!o.files.length) { console.log(HELP); process.exit(2); }
  if (o.type === '제도' && o.docs.length) { console.error('--type 제도에서는 문서를 앞쪽 파일 인자로 주세요(--docs 불필요).'); process.exit(2); }

  const warnings = [];
  const sysKbFile = o.skb || path.join(__dirname, '..', 'knowledge', 'system-causes.draft.json');
  const refFile = o.ref || path.join(__dirname, '..', 'reference', 'standard-model.draft.json');
  const isSystem = o.type === '제도';
  const kbs = [];
  if (!isSystem) kbs.push(await loadKbFile(o.kb));
  if (isSystem || o.docs.length) {
    const sk = await loadKbFile(sysKbFile);
    // 불량 문제에는 불량과 관련 있다고 표시된 제도 원인만 합친다(무관한 제도 가설이 불량 가설을 밀어내지 않도록)
    kbs.push(isSystem ? sk : { ...sk, causes: sk.causes.filter((c) => (c.problemTypes || ['불량', '제도']).includes('불량')) });
  }
  const kb = kbs.length === 1 ? kbs[0] : validate({ name: kbs.map((k) => k.name).join(' + '), version: kbs.map((k) => k.version).join(' + '), note: kbs.map((k) => k.note).join(' / '), causes: kbs.flatMap((k) => k.causes) });
  if (kbs.some((k) => /draft|초안/i.test(`${k.version} ${k.name}`))) warnings.push('지식베이스가 초안입니다. 귀사 방법론으로 교체하기 전의 원인 후보는 일반론일 수 있습니다.');

  let q = null, flow = null, gap = null;
  const docFiles = isSystem ? o.files : o.docs;
  if (!isSystem) {
    const defects = await readCorpus(o.files.map((file) => ({ file })));
    warnings.push(...defects.warnings);
    q = Q.analyze(defects.docs.flatMap((d) => d.tables));
    if (!q.ok) { console.error('불량 데이터를 분석하지 못했습니다:\n - ' + q.warnings.join('\n - ')); process.exit(1); }
    warnings.push(...q.warnings.filter((w) => !w.startsWith('동시에')));
    if (o.target !== undefined && q.overall.rate <= o.target) warnings.push(`전체 불량률(${(q.overall.rate * 100).toFixed(2)}%)이 목표(${(o.target * 100).toFixed(2)}%) 이내입니다. 문제가 없을 수 있으며, 아래 결과는 개선 여지 탐색으로만 보세요.`);
    if (o.flow.length) {
      const fc = await readCorpus(o.flow.map((file) => ({ file })));
      warnings.push(...fc.warnings);
      let cfg = {};
      if (o.cal) { try { cfg.calendar = Flow.parseCalendar(o.cal); } catch (e) { console.error(e.message); process.exit(2); } }
      flow = Flow.analyze(fc.docs.flatMap((d) => d.tables), cfg);
      if (!flow.ok) warnings.push('공정 이력을 분석하지 못해 공정 신호는 제외했습니다: ' + flow.warnings.join(' '));
    }
  }
  if (docFiles.length) {
    const dc = await readCorpus(docFiles.map((file) => ({ file })));
    warnings.push(...dc.warnings);
    if (!dc.docs.length) { console.error('읽을 수 있는 문서가 없습니다.\n' + dc.warnings.map((w) => ' - ' + w).join('\n')); process.exit(isSystem ? 1 : 0); }
    gap = gapAnalyze(await loadReference(refFile), dc.docs);
    warnings.push('기준 모델이 초안입니다. 귀사 표준 모델로 교체하기 전의 미비 항목은 참고용입니다.');
  }
  const signals = [...(q ? [...fromQuality(q, { target: o.target ?? null }), ...fromTypes(q)] : []), ...(flow ? fromFlow(flow) : []), ...fromGap(gap)];
  if (o.assess) {
    const ar = JSON.parse(fs.readFileSync(o.assess, 'utf8'));
    const as = fromAssess(ar);
    signals.push(...as);
    warnings.push(as.length ? `자체·공동 진단 결과에서 낮은 문항 ${as.length}개를 약한 신호로 반영했습니다(설문은 판단이므로 데이터 신호보다 약하게 다룸).` : '자체·공동 진단 결과에 낮은 점수(1.5점 이하) 문항이 없어 반영할 신호가 없습니다.');
  }
  const answers = o.answers ? JSON.parse(fs.readFileSync(o.answers, 'utf8')) : {};
  const ranked = rank(kb, signals, { answers, gap, topN: o.top });
  const rep = R.build({ problem: o.problem || (isSystem ? '제도 문제' : '불량률 문제'), target: o.target ?? null, q, flow, signals, ranked, kb, gapUsed: !!gap, warnings });

  fs.mkdirSync(path.dirname(path.resolve(o.out)), { recursive: true });
  fs.writeFileSync(o.out + '.html', R.toHtml(rep));
  fs.writeFileSync(o.out + '.json', JSON.stringify(rep, null, 2));
  fs.writeFileSync(o.out + '.md', R.toMarkdown(rep));
  if (o.tpl) fs.writeFileSync(o.tpl, JSON.stringify(R.answersTemplate(ranked), null, 2));
  process.stdout.write(R.toMarkdown(rep));
  console.log(`\n보고서: ${o.out}.html / .json / .md${o.tpl ? `\n답변 템플릿: ${o.tpl}` : ''}`);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
