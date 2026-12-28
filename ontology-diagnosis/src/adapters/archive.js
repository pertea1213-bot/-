'use strict';
/** docx / pptx / hwpx → 개요 보존 텍스트 (제목=#, 목록 수준=들여쓰기) */
const JSZip = require('jszip');

const decode = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&');
const textRuns = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}(?:\\s[^>]*)?>([^<]*)</${tag}>`, 'g'))].map((m) => decode(m[1])).join('');

async function docxToText(buf) {
  const zip = await JSZip.loadAsync(buf);
  const f = zip.file('word/document.xml');
  if (!f) throw new Error('docx: word/document.xml 없음');
  const xml = await f.async('string');
  const out = [];
  for (const p of xml.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) {
    const text = textRuns(p, 'w:t').trim();
    if (!text) continue;
    const h = /<w:pStyle w:val="(?:Heading|제목)\s*(\d)"/i.exec(p);
    if (h) { out.push(`${'#'.repeat(+h[1])} ${text}`); continue; }
    const lvl = /<w:ilvl w:val="(\d+)"/.exec(p);
    out.push(lvl || /<w:numPr>/.test(p) ? `${'    '.repeat(lvl ? +lvl[1] : 0)}- ${text}` : text);
  }
  return out.join('\n');
}

async function pptxToText(buf) {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)[0]) - parseInt(b.match(/\d+/)[0]));
  const out = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    let first = true;
    for (const p of xml.match(/<a:p>[\s\S]*?<\/a:p>|<a:p [\s\S]*?<\/a:p>/g) || []) {
      const text = textRuns(p, 'a:t').trim();
      if (!text) continue;
      const lvl = /<a:pPr[^>]*\slvl="(\d+)"/.exec(p);
      if (first) { out.push(`# ${text}`); first = false; }
      else out.push(`${'    '.repeat(lvl ? +lvl[1] : 0)}- ${text}`);
    }
  }
  return out.join('\n');
}

async function hwpxToText(buf) {
  const zip = await JSZip.loadAsync(buf);
  const names = Object.keys(zip.files).filter((n) => /^Contents\/section\d+\.xml$/.test(n)).sort();
  if (!names.length) throw new Error('hwpx: Contents/section*.xml 없음');
  const out = [];
  for (const n of names) {
    const xml = await zip.file(n).async('string');
    for (const p of xml.match(/<hp:p[ >][\s\S]*?<\/hp:p>/g) || []) {
      const text = textRuns(p, 'hp:t').trim();
      if (text) out.push(text);
    }
  }
  return out.join('\n');
}

module.exports = { docxToText, pptxToText, hwpxToText };
