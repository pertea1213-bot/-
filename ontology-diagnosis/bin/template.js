#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const HELP = `입력 양식(엑셀) 생성

  node bin/template.js <종류> [출력.xlsx]

종류:
  defects   불량 데이터 (quality.js / problem.js 입력)
  flow      공정 이력 (flow.js 입력)
  all       위 두 가지를 out 폴더에 한꺼번에

데이터 시트는 머리글만 들어 있습니다. 예시는 "작성법" 시트에 문장으로만 있고, 표 형태가 아니라 분석에 섞이지 않습니다.`;

const T = {
  defects: {
    name: '불량데이터', head: ['일자', '공정', '설비', '작업자', '협력사', '불량유형', '생산수량', '불량수량'],
    widths: [12, 10, 10, 10, 12, 12, 10, 10],
    guide: [
      ['필수 열: 생산수량(또는 검사수량), 불량수량. 나머지는 있는 것만 채우세요.'],
      ['공정/설비/작업자/협력사/라인/교대조/제품 열 중 있는 것으로 "어디에 불량이 몰리는지" 비교합니다.'],
      ['불량유형 열을 넣으면 파레토와 "어느 요인에 어느 유형이 몰리는가"를 분석합니다. 유형별로 행을 나눌 때 같은 날짜·구분의 생산수량은 반복해서 적어도 한 번만 계산됩니다.'],
      ['작업자 이름은 코드(W1, W2…)로 바꿔서 주세요. 개인 식별 정보는 넣지 마세요.'],
      ['합계·소계 행은 자동 제외됩니다. 머리글은 첫 행이 아니어도 됩니다.'],
      ['표본이 작으면 결과가 나오지 않습니다: 비교 대상(설비 등)별 생산 100개 이상, 전체 불량 5건 이상이 최소 조건입니다.'],
      [''],
      ['작성 예: 2024년 3월 5일 도장 공정의 E2 설비에서 작업자 W3이 협력사 V1 자재로 1200개를 생산했고 외관불량이 18개 나왔다면, 한 행에 일자·공정·설비·작업자·협력사·불량유형·생산수량·불량수량 순서로 적습니다.'],
    ],
  },
  flow: {
    name: '공정이력', head: ['로트번호', '공정', '시작시각', '종료시각', '투입수량', '불량수량', '순서'],
    widths: [12, 10, 18, 18, 10, 10, 8],
    guide: [
      ['필수 열: 로트번호, 공정, 시작시각, 종료시각. 투입수량·불량수량·순서는 선택입니다.'],
      ['한 행 = 한 로트가 한 공정을 거친 기록 1건입니다(로트당 공정 수만큼 행).'],
      ['시각은 엑셀의 날짜-시간 셀이나 "2024-03-05 14:30" 문자열로 넣으세요. 날짜만 있으면 대기시간 정확도가 크게 떨어집니다.'],
      ['"순서"는 공정의 정상 순서(1,2,3…)입니다. 있으면 재작업(역행) 판정이 정확해지고, 없으면 로트 내 평균 위치로 추정합니다.'],
      ['병목 판정은 대기시간 비교가 핵심이므로 로트 30개 이상이 필요합니다.'],
      ['야간·주말이 낀 대기는 병목으로 오인될 수 있습니다. 실행할 때 --calendar "월-금 08:00-17:00 12:00-13:00"를 같이 주세요.'],
      [''],
      ['작성 예: 로트 L0001이 절단 공정을 2024-03-05 08:10에 시작해 08:35에 끝냈고(투입 100개, 불량 1개, 순서 1), 이어 도장 공정을 10:20에 시작해 11:30에 끝냈다면 두 줄(공정마다 한 행)로 적습니다.'],
    ],
  },
};

async function make(kind, file) {
  const t = T[kind];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(t.name);
  ws.addRow(t.head).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF0F4' } };
  ws.columns.forEach((c, i) => { c.width = t.widths[i]; });
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const g = wb.addWorksheet('작성법');
  t.guide.forEach((r) => g.addRow(r));
  g.getColumn(1).width = 110;
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  await wb.xlsx.writeFile(file);
  return file;
}

(async () => {
  const [kind, out] = process.argv.slice(2);
  if (!kind || kind === '-h' || kind === '--help') { console.log(HELP); return; }
  if (kind === 'all') { for (const k of Object.keys(T)) console.log('저장:', await make(k, path.join(out || 'out', `${T[k].name}-양식.xlsx`))); return; }
  if (!T[kind]) { console.error(`알 수 없는 종류: ${kind} (defects, flow, all)`); process.exit(2); }
  console.log('저장:', await make(kind, out || `${T[kind].name}-양식.xlsx`));
})().catch((e) => { console.error('실패:', e.message); process.exit(2); });
