'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { Graph } = require('./model');

function decodeText(buf) {
  let s = new TextDecoder('utf-8').decode(buf);
  if (s.includes('\uFFFD')) {
    try { s = new TextDecoder('euc-kr').decode(buf); } catch { /* utf-8 유지 */ }
  }
  return s.replace(/^\uFEFF/, '');
}

function sniff(text) {
  const t = text.trimStart();
  if (t.startsWith('<?xml') || /^<rdf:RDF/i.test(t) || /^<(owl|rdf)/i.test(t)) return 'rdfxml';
  if (/^(@prefix|@base|PREFIX|BASE)\b/i.test(t) || /^<[^>]+>\s+<[^>]+>/.test(t)) return 'turtle';
  if (t.startsWith('{') || t.startsWith('[')) return 'json';
  return 'text';
}

const EXT = {
  '.ttl': 'turtle', '.turtle': 'turtle', '.nt': 'turtle', '.n3': 'turtle',
  '.owl': 'rdfxml', '.rdf': 'rdfxml', '.rdfs': 'rdfxml',
  '.json': 'json', '.jsonld': 'json',
  '.csv': 'csv', '.tsv': 'csv', '.xlsx': 'xlsx', '.xlsm': 'xlsx',
  '.txt': 'text', '.md': 'text', '.markdown': 'text', '.text': 'text',
  '.docx': 'docx', '.pptx': 'pptx', '.hwpx': 'hwpx', '.pdf': 'pdf',
  '.xls': 'xls', '.hwp': 'unsupported', '.doc': 'unsupported', '.ppt': 'unsupported',
};
const UNSUPPORTED_HINT = {
  '.hwp': '.hwp(바이너리)는 .hwpx 또는 .txt/.docx로 저장 후 다시 입력하세요.',
  '.doc': '.doc은 .docx 또는 .txt로 저장 후 다시 입력하세요.',
  '.ppt': '.ppt는 .pptx로 저장 후 다시 입력하세요.',
};

/** 구형 .xls → .xlsx 바이트. LibreOffice(soffice)가 있을 때만 변환한다(없으면 저장 방법을 안내). 임시 폴더에서만 작업한다. */
function xlsToXlsx(name, buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xls-'));
  try {
    fs.writeFileSync(path.join(dir, 'in.xls'), buf);
    const r = spawnSync('soffice', ['--headless', '--convert-to', 'xlsx', '--outdir', dir, path.join(dir, 'in.xls')], { encoding: 'utf8', timeout: 120000 });
    const out = path.join(dir, 'in.xlsx');
    if (r.error || !fs.existsSync(out)) throw new Error(`${name}: 구형 .xls 변환에 LibreOffice(soffice)가 필요합니다. 설치하거나 엑셀에서 .xlsx로 저장 후 다시 입력하세요.`);
    return fs.readFileSync(out);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function loadInto(g, name, buf, forcedKind) {
  const ext = path.extname(name).toLowerCase();
  let kind = forcedKind || EXT[ext];
  if (kind === 'unsupported') throw new Error(UNSUPPORTED_HINT[ext]);
  if (kind === 'xls') { buf = xlsToXlsx(name, buf); kind = 'xlsx'; }
  if (!kind) {
    if (buf.includes(0)) throw new Error(`알 수 없는 바이너리 형식입니다 (${ext || '확장자 없음'}).`);
    kind = sniff(decodeText(buf));
  }
  g.sources.push({ name, kind });
  switch (kind) {
    case 'turtle': return require('./adapters/turtle').load(g, decodeText(buf), name);
    case 'rdfxml': return require('./adapters/rdfxml').load(g, decodeText(buf), name);
    case 'json': return require('./adapters/json').load(g, decodeText(buf), name);
    case 'csv': return require('./adapters/table').loadCsv(g, decodeText(buf), name);
    case 'xlsx': return require('./adapters/table').loadXlsx(g, buf, name);
    case 'text': return require('./adapters/text').load(g, decodeText(buf), name);
    case 'docx': return require('./adapters/text').load(g, await require('./adapters/archive').docxToText(buf), name);
    case 'pptx': return require('./adapters/text').load(g, await require('./adapters/archive').pptxToText(buf), name);
    case 'hwpx': return require('./adapters/text').load(g, await require('./adapters/archive').hwpxToText(buf), name);
    case 'pdf': {
      const r = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', '-', '-'], { input: buf, maxBuffer: 64 * 1024 * 1024 });
      if (r.error || r.status !== 0) throw new Error('PDF 변환에 pdftotext가 필요합니다. 설치하거나 PDF를 텍스트로 변환해 입력하세요.');
      return require('./adapters/text').load(g, r.stdout.toString('utf8'), name);
    }
    default: throw new Error(`지원하지 않는 형식: ${kind}`);
  }
}

/** inputs: [{file}|{name,text}] — 파일 하나가 실패해도 나머지는 계속 진행하고 경고로 남긴다. */
async function loadAll(inputs) {
  const g = new Graph();
  for (const inp of inputs) {
    const name = inp.file ? path.basename(inp.file) : inp.name;
    try {
      const buf = inp.file ? fs.readFileSync(inp.file) : Buffer.from(inp.text, 'utf8');
      await loadInto(g, name, buf, inp.kind);
    } catch (e) {
      g.warn(`${name}: 읽기 실패 — ${e.message}`);
      g.failed = (g.failed || 0) + 1;
    }
  }
  return g;
}

/**
 * 격차 분석용 원문 추출: 형식에 상관없이 {text, tables}를 돌려준다.
 * tables = [{sheet, rows}] (표 형식 입력만). 그래프로 변환하지 않는다.
 */
async function readRaw(name, buf, forcedKind) {
  const ext = path.extname(name).toLowerCase();
  let kind = forcedKind || EXT[ext];
  if (kind === 'unsupported') throw new Error(UNSUPPORTED_HINT[ext]);
  if (kind === 'xls') { buf = xlsToXlsx(name, buf); kind = 'xlsx'; }
  if (!kind) {
    if (buf.includes(0)) throw new Error(`알 수 없는 바이너리 형식입니다 (${ext || '확장자 없음'}).`);
    kind = 'text';
  }
  const arc = () => require('./adapters/archive');
  const tbl = () => require('./adapters/table');
  const rowsText = (rows) => rows.map((r) => r.filter((c) => String(c).trim() !== '').join(' | ')).filter(Boolean).join('\n');
  switch (kind) {
    case 'csv': { const rows = tbl().parseCsv(decodeText(buf)); return { text: rowsText(rows), tables: [{ sheet: name, rows }] }; }
    case 'xlsx': { const sheets = await tbl().readXlsxSheets(buf); return { text: sheets.map((s) => rowsText(s.rows)).join('\n'), tables: sheets.map((s) => ({ sheet: `${name}#${s.name}`, rows: s.rows })) }; }
    case 'docx': return { text: await arc().docxToText(buf), tables: [] };
    case 'pptx': return { text: await arc().pptxToText(buf), tables: [] };
    case 'hwpx': return { text: await arc().hwpxToText(buf), tables: [] };
    case 'pdf': {
      const r = spawnSync('pdftotext', ['-layout', '-enc', 'UTF-8', '-', '-'], { input: buf, maxBuffer: 64 * 1024 * 1024 });
      if (r.error || r.status !== 0) throw new Error('PDF 변환에 pdftotext가 필요합니다.');
      return { text: r.stdout.toString('utf8'), tables: [] };
    }
    default: return { text: decodeText(buf), tables: [] };
  }
}

async function readCorpus(inputs) {
  const docs = [], warnings = [];
  for (const inp of inputs) {
    const name = inp.file ? path.basename(inp.file) : inp.name;
    try {
      const buf = inp.file ? fs.readFileSync(inp.file) : Buffer.from(inp.text, 'utf8');
      docs.push({ name, ...(await readRaw(name, buf, inp.kind)) });
    } catch (e) { warnings.push(`${name}: 읽기 실패 — ${e.message}`); }
  }
  return { docs, warnings };
}

module.exports = { loadAll, loadInto, readCorpus };
