#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { loadKbFile } = require('../src/diagnosis/kb');
const { exportKb } = require('../src/diagnosis/kbxlsx');

const HELP = `원인·개선 지식베이스 도구

  node bin/kb.js export <지식베이스.json|xlsx> <출력.xlsx>   엑셀로 내보내기(편집용)
  node bin/kb.js to-json <지식베이스.xlsx> <출력.json>        엑셀 → JSON
  node bin/kb.js check <지식베이스.json|xlsx>                 검증만 (출처 누락, 잘못된 신호, id 중복 등)

편집한 엑셀은 bin/problem.js --kb 편집본.xlsx 로 바로 사용할 수 있습니다.`;

(async () => {
  const [cmd, a, b] = process.argv.slice(2);
  if (!cmd || cmd === '-h' || cmd === '--help') { console.log(HELP); return; }
  if (!a) { console.error('입력 파일이 필요합니다.'); process.exit(2); }
  const kb = await loadKbFile(a);
  if (cmd === 'check') {
    const n = kb.causes.length, draft = kb.causes.filter((c) => c.status === '초안').length;
    console.log(`통과: 원인 ${n}개 (초안 ${draft}개), 확인 질문 ${kb.causes.reduce((s, c) => s + (c.confirm || []).length, 0)}개, 개선 방향 ${kb.causes.reduce((s, c) => s + c.directions.length, 0)}개`);
    return;
  }
  if (!b) { console.error('출력 파일이 필요합니다.'); process.exit(2); }
  fs.mkdirSync(path.dirname(path.resolve(b)), { recursive: true });
  if (cmd === 'export') await exportKb(kb, b);
  else if (cmd === 'to-json') fs.writeFileSync(b, JSON.stringify(kb, null, 1));
  else { console.error(`알 수 없는 명령: ${cmd}`); process.exit(2); }
  console.log(`${b} 저장 (원인 ${kb.causes.length}개)`);
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
