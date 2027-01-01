'use strict';
/* 응답을 CSV로 내보낸다. 열 이름은 readResponses가 인식하는 이름이라 그대로 다시 불러올 수 있다(담당자·컨설턴트가 따로 답한 파일을 합칠 때). */
const q = (v) => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
function toCsv(bank, resp, { cons = true } = {}) {
  const head = ['항목ID', '영역', '하위영역', '질문', '자체점수', ...(cons ? ['컨설턴트점수'] : []), '근거'];
  const L = [head.join(',')];
  for (const it of bank.items) {
    const s = resp.self[it.id], c = resp.consultant[it.id];
    L.push([it.id, it.area, it.sub || '', it.question, s ?? '', ...(cons ? [c ?? ''] : []), resp.evidence[it.id] || ''].map(q).join(','));
  }
  return '\uFEFF' + L.join('\r\n') + '\r\n';
}
module.exports = { toCsv };
