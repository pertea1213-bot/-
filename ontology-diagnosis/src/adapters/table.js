'use strict';
const { cleanLabel } = require('../util');
const { mapRelation } = require('./relmap');
const { normKey } = require('../util');

/* ---------- CSV ---------- */
function detectDelimiter(text) {
  const head = text.split(/\r?\n/).slice(0, 5).join('\n');
  const c = { ',': 0, '\t': 0, ';': 0 };
  for (const ch of head) if (ch in c) c[ch]++;
  return Object.entries(c).sort((a, b) => b[1] - a[1])[0][0];
}

function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const d = detectDelimiter(text);
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

/* ---------- 헤더 역할 판별 ---------- */
const ROLES = [
  ['id', /^(id|code|코드|식별자|uri|iri|번호|no|능력단위코드|분류번호|능력단위분류번호)$/],
  ['parent', /^(parent|parentid|parentcode|parentname|상위|상위개념|상위코드|상위id|상위명|부모|상위용어|broader|superclass|subclassof)$/],
  ['definition', /^(definition|def|정의|설명|description|desc|comment|내용|능력단위정의)$/],
  ['type', /^(type|유형|구분|종류|kind)$/],
  ['synonym', /^(동의어|유의어|synonyms?|aliases?|별칭|altlabel)$/],
  ['subject', /^(subject|source|from|주어|출발|시작|주체)$/],
  ['predicate', /^(predicate|relation|rel|관계|관계유형|술어|edge)$/],
  ['object', /^(object|target|to|목적어|대상|도착|관련개념)$/],
  ['label', /^(label|name|이름|명칭|명|개념|개념명|용어|용어명|term|title|제목|직무|직무명|class|클래스|concept)$/],
];
const LEVELS = [
  [/^대분류(명)?$/, 1], [/^중분류(명)?$/, 2], [/^소분류(명)?$/, 3], [/^세분류(명)?$/, 4], [/^세세분류(명)?$/, 5],
  [/^(level|lvl|레벨|l)(\d+)$/, null], [/^(능력단위|능력단위명)$/, 9],
];

function classifyHeaders(header) {
  const roles = header.map(() => null);
  const levels = [];
  header.forEach((h, i) => {
    const k = normKey(h);
    for (const [re, rank] of LEVELS) {
      const m = re.exec(k);
      if (m) { levels.push({ i, rank: rank ?? 10 + Number(m[2]) }); return; }
    }
    for (const [role, re] of ROLES) if (re.test(k) && !roles.includes(role)) { roles[i] = role; return; }
  });
  levels.sort((a, b) => a.rank - b.rank);
  return { roles, levels };
}

const cellStr = (v) => (v === null || v === undefined ? '' : String(v).trim());

/** rows: 2차원 문자열 배열. 첫 비어있지 않은 행을 헤더로 본다. */
function rowsToGraph(g, rows, src) {
  rows = rows.map((r) => r.map(cellStr)).filter((r) => r.some((c) => c !== ''));
  if (rows.length < 2) { g.warn(`${src}: 데이터 행이 없어 건너뜀`); return; }
  const header = rows[0];
  const data = rows.slice(1);
  const { roles, levels } = classifyHeaders(header);
  const col = (role) => roles.indexOf(role);
  const has = (role) => col(role) >= 0;

  // 경로형(대분류>중분류>…): 레벨 열이 2개 이상
  if (levels.length >= 2) {
    const prev = levels.map(() => '');
    const defCol = col('definition');
    for (const r of data) {
      const vals = levels.map((l) => r[l.i] || '');
      const lastFilled = vals.map((v, i) => (v ? i : -1)).reduce((a, b) => Math.max(a, b), -1);
      if (lastFilled < 0) continue;
      let parentId = null;
      for (let i = 0; i <= lastFilled; i++) {
        let v = vals[i];
        if (!v) v = prev[i]; // 병합 셀: 위 행 값을 이어받음
        else { prev[i] = v; for (let j = i + 1; j < prev.length; j++) prev[j] = ''; }
        if (!v) continue;
        const isLeaf = i === lastFilled;
        g.addNode(v, { label: v, src, declared: true, definition: isLeaf && defCol >= 0 ? r[defCol] : '' });
        if (parentId !== null && parentId !== v) g.addEdge(v, parentId, 'subClassOf', { src });
        else if (parentId === v) g.warn(`${src}: 같은 값 "${v}"이(가) 상·하위 레벨에 반복됨`);
        parentId = v;
      }
    }
    return;
  }

  // 삼중항(주어-관계-목적어)
  if (has('subject') && has('object')) {
    for (const r of data) {
      const s = r[col('subject')], o = r[col('object')];
      if (!s || !o) { g.warn(`${src}: 주어/목적어가 빈 행을 건너뜀`); continue; }
      g.addNode(s, { label: s, src, declared: true });
      g.addNode(o, { label: o, src, declared: true });
      const m = mapRelation(has('predicate') ? r[col('predicate')] : 'related');
      if (m.inv) g.addEdge(o, s, m.rel, { src, name: m.name });
      else g.addEdge(s, o, m.rel, { src, name: m.name });
    }
    return;
  }

  // 목록형: id/label/parent/definition/type/synonym
  let labelCol = col('label');
  if (labelCol < 0) labelCol = col('id') >= 0 && roles.filter(Boolean).length === 1 ? col('id') : header.findIndex((_, i) => roles[i] === null);
  if (labelCol < 0) { g.warn(`${src}: 라벨(명칭) 열을 찾지 못해 건너뜀 — 헤더: ${header.join(', ')}`); return; }
  const idCol = col('id');
  const labelToId = new Map();
  const idSet = new Set();
  for (const r of data) {
    const label = r[labelCol];
    if (!label && !(idCol >= 0 && r[idCol])) continue;
    const id = idCol >= 0 && r[idCol] ? r[idCol] : label;
    idSet.add(id);
    if (label && !labelToId.has(label)) labelToId.set(label, id);
  }
  const resolve = (v) => (idSet.has(v) ? v : labelToId.get(v) ?? v);
  for (const r of data) {
    const label = r[labelCol];
    if (!label && !(idCol >= 0 && r[idCol])) continue;
    const id = idCol >= 0 && r[idCol] ? r[idCol] : label;
    const typeRaw = has('type') ? r[col('type')] : '';
    const type = /instance|individual|개체|인스턴스/i.test(typeRaw) ? 'instance' : /property|속성/i.test(typeRaw) ? 'property' : 'class';
    g.addNode(id, { label: label || id, type, definition: has('definition') ? r[col('definition')] : '', src, declared: true, unique: true });
    if (has('parent') && r[col('parent')]) {
      for (const p of r[col('parent')].split(/[;|]/).map((x) => x.trim()).filter(Boolean)) {
        g.addEdge(id, resolve(p), type === 'instance' ? 'instanceOf' : 'subClassOf', { src });
      }
    }
    if (has('synonym') && r[col('synonym')]) {
      for (const s of r[col('synonym')].split(/[;|,/]/).map((x) => x.trim()).filter(Boolean)) g.addEdge(id, resolve(s), 'equivalent', { src });
    }
  }
}

function loadCsv(g, text, src) {
  rowsToGraph(g, parseCsv(text), src);
}

const flatCell = (v) => {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) {
      const iso = v.toISOString();
      return iso.slice(11, 19) === '00:00:00' ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 19)}`;
    }
    if (v.richText) return v.richText.map((t) => t.text).join('');
    if (v.result !== undefined) return flatCell(v.result);
    if (v.text !== undefined) return flatCell(v.text);
    return '';
  }
  return String(v);
};

/** xlsx → [{name, rows}] (병합 셀은 ExcelJS가 마스터 값을 채워 준다) */
async function readXlsxSheets(buffer) {
  const ExcelJS = require('exceljs');
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const out = [];
  wb.eachSheet((ws) => {
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells = [];
      for (let c = 1; c <= row.cellCount; c++) cells.push(flatCell(row.getCell(c).value));
      rows.push(cells);
    });
    out.push({ name: ws.name, rows });
  });
  return out;
}

async function loadXlsx(g, buffer, src) {
  let used = 0;
  for (const sh of await readXlsxSheets(buffer)) {
    if (sh.rows.length < 2) continue;
    used++;
    rowsToGraph(g, sh.rows, `${src}#${sh.name}`);
  }
  if (!used) g.warn(`${src}: 데이터가 있는 시트가 없습니다.`);
}

module.exports = { loadCsv, loadXlsx, parseCsv, rowsToGraph, readXlsxSheets };
