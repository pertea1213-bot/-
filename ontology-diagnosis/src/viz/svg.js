'use strict';
/* 외부 라이브러리 없는 서버측 SVG 렌더러. 배치는 결정론적이라 같은 입력은 같은 그림을 만든다. */
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cut = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
const SEV = { error: '#b3261e', warn: '#e0a100', info: '#8a94a6', none: '#cfd6e2' };
const textW = (s) => [...String(s)].reduce((a, c) => a + (/[\u3131-\uD79D]/.test(c) ? 12 : 7), 0);

function wrap(w, h, body, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" font-family="-apple-system,'Malgun Gothic',sans-serif" font-size="12">
<defs>${defs}<marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#5a6475"/></marker></defs>${body}</svg>`;
}

/**
 * 계층 배치 그래프.
 * nodes: [{id,label,color,dashed,title}], edges: [{from,to,rel,title}]  (from=하위, to=상위)
 */
function layered(nodes, edges, { maxLabel = 16 } = {}) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const hier = edges.filter((e) => ['subClassOf', 'partOf', 'instanceOf'].includes(e.rel) && byId.has(e.from) && byId.has(e.to) && e.from !== e.to);
  const parents = new Map(), children = new Map();
  hier.forEach((e) => {
    (parents.get(e.from) || parents.set(e.from, []).get(e.from)).push(e.to);
    (children.get(e.to) || children.set(e.to, []).get(e.to)).push(e.from);
  });
  const memo = new Map();
  const depth = (id, stack = new Set()) => {
    if (memo.has(id)) return memo.get(id);
    if (stack.has(id)) return 0; // 순환은 끊고 그린다
    stack.add(id);
    let d = 0;
    for (const p of parents.get(id) || []) d = Math.max(d, depth(p, stack) + 1);
    stack.delete(id);
    memo.set(id, d);
    return d;
  };
  const connected = new Set(hier.flatMap((e) => [e.from, e.to]));
  const layers = [];
  for (const n of nodes) if (connected.has(n.id)) (layers[depth(n.id)] ||= []).push(n);
  // 계층에는 없지만 동의·배타·기타 관계로 계층 노드와 이어진 노드는 짝 노드와 같은 행에 둔다(긴 선 방지)
  const partner = new Map();
  for (const e of edges) {
    if (['subClassOf', 'partOf', 'instanceOf'].includes(e.rel)) continue;
    if (!connected.has(e.from) && connected.has(e.to) && byId.has(e.from)) partner.set(e.from, e.to);
    else if (!connected.has(e.to) && connected.has(e.from) && byId.has(e.to)) partner.set(e.to, e.from);
  }
  for (const n of nodes) if (!connected.has(n.id) && partner.has(n.id)) (layers[depth(partner.get(n.id))] ||= []).push(n);
  const loose = nodes.filter((n) => !connected.has(n.id) && !partner.has(n.id));
  const rows = layers.filter(Boolean);
  rows.forEach((row, li) => {
    const prev = rows[li - 1];
    const pos = new Map((prev || []).map((n, i) => [n.id, i]));
    const bary = (n) => { const ps = (parents.get(n.id) || []).map((p) => pos.get(p)).filter((x) => x !== undefined); return ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 1e9; };
    row.sort((a, b) => (li ? bary(a) - bary(b) : 0) || String(a.label).localeCompare(String(b.label), 'ko'));
  });
  if (loose.length) { loose.sort((a, b) => String(a.label).localeCompare(String(b.label), 'ko')); rows.push(loose); }

  const H = 28, GAPX = 14, GAPY = 70, PAD = 24;
  const widths = rows.map((row) => row.reduce((a, n) => a + Math.max(60, textW(cut(n.label, maxLabel)) + 20) + GAPX, -GAPX));
  const W = Math.max(400, ...widths) + PAD * 2;
  const pos = new Map();
  rows.forEach((row, ri) => {
    let x = PAD + (W - PAD * 2 - widths[ri]) / 2;
    const y = PAD + ri * (H + GAPY);
    row.forEach((n) => { const w = Math.max(60, textW(cut(n.label, maxLabel)) + 20); pos.set(n.id, { x, y, w, cx: x + w / 2 }); x += w + GAPX; });
  });
  const Hh = PAD * 2 + rows.length * (H + GAPY) - GAPY;
  const STY = { subClassOf: ['#5a6475', ''], partOf: ['#5a6475', '6 3'], instanceOf: ['#5a6475', '2 3'], equivalent: ['#1b7f3b', ''], disjoint: ['#b3261e', '5 3'], related: ['#9aa4b5', '1 3'] };
  let body = '';
  for (const e of edges) {
    const a = pos.get(e.from), b = pos.get(e.to);
    if (!a || !b || e.from === e.to) continue;
    const [col, dash] = STY[e.rel] || STY.related;
    const isH = ['subClassOf', 'partOf', 'instanceOf'].includes(e.rel);
    const up = a.y > b.y;
    let d;
    if (isH && a.y !== b.y) { const y1 = up ? a.y : a.y + H, y2 = up ? b.y + H : b.y, m = (y1 + y2) / 2; d = `M${a.cx} ${y1} C${a.cx} ${m} ${b.cx} ${m} ${b.cx} ${y2}`; }
    else { const y = a.y + H / 2, y2 = b.y + H / 2, mx = (a.cx + b.cx) / 2, lift = Math.min(60, 20 + Math.abs(a.cx - b.cx) / 6); d = `M${a.cx} ${a.y + (a.y <= b.y ? 0 : H)} Q${mx} ${Math.min(a.y, b.y) - lift} ${b.cx} ${b.y}`; void y; void y2; }
    body += `<path d="${d}" fill="none" stroke="${col}" stroke-width="1.4"${dash ? ` stroke-dasharray="${dash}"` : ''}${isH ? ' marker-end="url(#arr)"' : ''}><title>${esc(e.title || e.rel)}</title></path>`;
  }
  for (const n of nodes) {
    const p = pos.get(n.id);
    if (!p) continue;
    body += `<g><title>${esc(n.title || n.label)}</title><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${H}" rx="6" fill="#fff" stroke="${n.color || SEV.none}" stroke-width="${n.color && n.color !== SEV.none ? 2.5 : 1.2}"${n.dashed ? ' stroke-dasharray="4 3"' : ''}/><text x="${p.cx}" y="${p.y + 18}" text-anchor="middle" fill="#1d2330">${esc(cut(n.label, maxLabel))}</text></g>`;
  }
  return wrap(W, Hh, body);
}

/** 열(차원) 배치 그래프: 불량 관계도용. */
function columns(cols, links, { title = '' } = {}) {
  const COLW = 190, GAPC = 130, NH = 34, GAPY = 12, PAD = 28, TOP = 62;
  const W = PAD * 2 + cols.length * COLW + (cols.length - 1) * GAPC;
  const maxN = Math.max(1, ...cols.map((c) => c.nodes.length));
  const Hh = TOP + PAD + maxN * (NH + GAPY);
  const pos = new Map();
  let body = `<text x="${PAD}" y="20" font-weight="700" fill="#1d2330">${esc(title)}</text>`;
  cols.forEach((c, ci) => {
    const x = PAD + ci * (COLW + GAPC);
    body += `<text x="${x + COLW / 2}" y="${TOP - 14}" text-anchor="middle" font-weight="700" fill="#475569">${esc(c.name)}</text>`;
    c.nodes.forEach((n, i) => pos.set(`${c.name}\u0000${n.value}`, { x, y: TOP + i * (NH + GAPY), w: COLW }));
  });
  const maxU = Math.max(1, ...links.map((l) => l.units));
  for (const l of links) {
    const a = pos.get(`${l.a.dim}\u0000${l.a.value}`), b = pos.get(`${l.b.dim}\u0000${l.b.value}`);
    if (!a || !b) continue;
    const x1 = a.x + a.w, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, m = (x1 + x2) / 2;
    body += `<path d="M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}" fill="none" stroke="${l.color}" stroke-opacity="0.75" stroke-width="${(1 + (9 * l.units) / maxU).toFixed(1)}"><title>${esc(l.title)}</title></path>`;
  }
  for (const c of cols) for (const n of c.nodes) {
    const p = pos.get(`${c.name}\u0000${n.value}`);
    body += `<g><title>${esc(n.title)}</title><rect x="${p.x}" y="${p.y}" width="${p.w}" height="${NH}" rx="7" fill="${n.fill}" stroke="${n.stroke}" stroke-width="${n.bold ? 3 : 1.2}"${n.dashed ? ' stroke-dasharray="4 3"' : ''}/><text x="${p.x + p.w / 2}" y="${p.y + 21}" text-anchor="middle" fill="#1d2330">${esc(cut(n.label, 18))}</text></g>`;
  }
  return wrap(W, Hh, body);
}

const CSS = `.graph{margin:8px 0 16px}.scroll{overflow:auto;background:#fff;border:1px solid #e3e6eb;border-radius:8px;padding:6px;max-height:760px}
.legend{font-size:12px;color:#5a6475;margin:6px 0;line-height:2}.legend span{display:inline-block;border:2.5px solid;border-radius:6px;padding:0 8px;margin-right:6px;background:#fff;color:#1d2330}`;

module.exports = { layered, columns, SEV, esc, CSS };
