'use strict';
const fs = require('fs');
const path = require('path');
const { parseCsv, readXlsxSheets } = require('../adapters/table');

/**
 * 표준(기준) 모델 = 요건(requirement) 목록.
 *  check.type:
 *   - keyword : any[] 중 하나라도 문서에 나오면 "언급됨"
 *   - column  : 표에 any[] 중 하나를 포함한 머리글 열이 있고, 그 열이 채워져 있는지(minFill) 확인
 *   - sumEquals: 표의 any[] 머리글 열 숫자 합이 target과 같은지(±tolerance)
 */
const KEY = {
  id: ['id', '번호', '요건id'], category: ['category', '카테고리', '분류'], domain: ['domain', '영역', '구분'], title: ['title', '요건', '내용', '기준'],
  priority: ['priority', '필수여부', '중요도'], type: ['type', '점검방식', '탐지방식'], any: ['keywords', '키워드', '탐지어'],
  target: ['target', '목표값', '기준합계'], minFill: ['minfill', '최소충족률'], ifMissing: ['ifmissing', '가설', '미비시가설'], verify: ['verify', '검증방법'],
};
const hk = (s) => String(s).toLowerCase().replace(/[\s_]/g, '');

function fromRows(rows, name) {
  const head = rows[0].map(hk);
  const col = Object.fromEntries(Object.entries(KEY).map(([k, al]) => [k, head.findIndex((h) => al.includes(h))]));
  if (col.title < 0) throw new Error(`${name}: 기준 모델 표에 '요건' 열이 없습니다 (열: ${rows[0].join(', ')})`);
  const get = (r, k) => (col[k] >= 0 ? String(r[col[k]] ?? '').trim() : '');
  const domains = new Map();
  const domCat = new Map();
  const requirements = rows.slice(1).filter((r) => get(r, 'title')).map((r, i) => {
    const dom = get(r, 'domain') || '일반';
    domains.set(dom, { id: dom, name: dom });
    if (get(r, 'category')) domCat.set(dom, get(r, 'category'));
    const type = get(r, 'type') || 'keyword';
    return {
      id: get(r, 'id') || `R${String(i + 1).padStart(2, '0')}`, domain: dom, title: get(r, 'title'),
      priority: /권장|optional/i.test(get(r, 'priority')) ? '권장' : '필수',
      check: { type, any: get(r, 'any').split(/[;,|]/).map((x) => x.trim()).filter(Boolean), target: Number(get(r, 'target')) || undefined, minFill: Number(get(r, 'minFill')) || undefined },
      ifMissing: get(r, 'ifMissing'), verify: get(r, 'verify'),
    };
  });
  const cats = new Map();
  for (const d of domains.values()) {
    const c = domCat.get(d.id) || '일반';
    if (!cats.has(c)) cats.set(c, { id: c, name: c, domains: [] });
    cats.get(c).domains.push(d);
  }
  return { name: path.basename(name), version: 'imported', categories: [...cats.values()], requirements };
}

async function loadReference(file) {
  const ext = path.extname(file).toLowerCase();
  const buf = fs.readFileSync(file);
  let ref;
  if (ext === '.json') ref = JSON.parse(buf.toString('utf8'));
  else if (ext === '.csv') ref = fromRows(parseCsv(buf.toString('utf8')), file);
  else if (ext === '.xlsx') { const sh = (await readXlsxSheets(buf))[0]; ref = fromRows(sh.rows, file); }
  else throw new Error(`기준 모델은 .json/.csv/.xlsx만 지원합니다 (${ext})`);
  validate(ref, file);
  return ref;
}

function validate(ref, file) {
  if (!Array.isArray(ref.requirements) || !ref.requirements.length) throw new Error(`${file}: requirements가 비어 있습니다.`);
  // 카테고리 > 영역 계층. categories가 없으면 domains(구형) 또는 요건의 domain으로 '일반' 카테고리를 만든다.
  if (!ref.categories) {
    const doms = ref.domains?.length ? ref.domains : [...new Set(ref.requirements.map((r) => r.domain))].map((d) => ({ id: d, name: d }));
    ref.categories = [{ id: '일반', name: '일반', domains: doms }];
  }
  const known = new Set(ref.categories.flatMap((c) => c.domains.map((d) => d.id)));
  const ids = new Set();
  for (const r of ref.requirements) {
    if (!known.has(r.domain)) throw new Error(`${file}: ${r.id}의 영역 "${r.domain}"이(가) categories에 정의되어 있지 않습니다.`);
    if (!r.id || !r.title || !r.check) throw new Error(`${file}: id/title/check가 없는 요건이 있습니다.`);
    if (ids.has(r.id)) throw new Error(`${file}: 요건 ID 중복 ${r.id}`);
    ids.add(r.id);
    if (!['keyword', 'column', 'sumEquals'].includes(r.check.type)) throw new Error(`${file}: ${r.id}의 점검방식 "${r.check.type}"은 지원하지 않습니다 (keyword|column|sumEquals).`);
    if (r.check.type === 'sumEquals' && !Number.isFinite(r.check.target)) throw new Error(`${file}: ${r.id}에 target(목표 합계)이 필요합니다.`);
    if (!Array.isArray(r.check.any) || !r.check.any.length) throw new Error(`${file}: ${r.id}에 탐지어(any)가 필요합니다.`);
  }
}

module.exports = { loadReference };
