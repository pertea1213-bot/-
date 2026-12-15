const pptxgen = require("pptxgenjs");
const { applyTheme } = require("/root/.claude/skills/synced/8453e766-d0e8-4d7d-a590-958fc52e15da_263452c2-71a9-47b6-b7c9-4b7484cec769/pptx/scripts/apply_theme.js");
const F = "Malgun Gothic";
const THEME = { name: "Dobong Calm", headFontFace: F, bodyFontFace: F, colors: {
  dk1:"1F2A44", lt1:"FFFFFF", dk2:"5B6477", lt2:"F2F4F7",
  accent1:"0F4C54", accent2:"9A5F0A", accent3:"2E7D7A", accent4:"4A5A78", accent5:"DDE8E9", accent6:"8A93A5",
  hlink:"2E7D7A", folHlink:"5B6477" } };
const pres = new pptxgen();
pres.layout = "LAYOUT_16x9";
pres.theme = { headFontFace: F, bodyFontFace: F };
pres.title = "서울아레나 시대, 도봉 지역상생 AI 융복합 포럼";
pres.author = "이호정";
const C = pres.SchemeColor;

pres.defineSlideMaster({ title:"CONTENT", background:{ color:C.background1 },
  objects:[
    { text:{ text:"공연, 그리고 하루 더 도봉에서", options:{ x:0.5,y:5.28,w:5,h:0.25, fontSize:10, color:C.accent6, margin:0, fontFace:F } } },
  ],
  slideNumber:{ x:9.0,y:5.28,w:0.5,h:0.25, fontSize:10, color:C.accent6, align:"right", fontFace:F },
});
pres.defineSlideMaster({ title:"DARK", background:{ color:C.background1 } });

let n = 0;
function content(eyebrow, title, notes){
  const s = pres.addSlide({ masterName:"CONTENT" });
  s.addText(eyebrow, { x:0.5,y:0.28,w:7,h:0.25, fontSize:11, bold:true, color:C.accent1, charSpacing:3, margin:0, isTextBox:true, fontFace:F, objectName:"eyebrow" });
  s.addText(title, { x:0.5,y:0.55,w:9,h:0.7,fontSize:28,bold:true,color:C.text1,fontFace:F,valign:"top",margin:0,isTextBox:true,objectName:"title" });
  if (notes) s.addNotes(notes);
  return s;
}
function box(s, x,y,w,h, fill, o={}){
  s.addShape(pres.ShapeType.roundRect, Object.assign({ x,y,w,h, rectRadius:0.12, fill:{ color:fill, transparency:o.tr||0 }, line: o.line ? { color:o.line, width:1.5 } : { type:"none" } }, {}));
}
function txt(s, t, x,y,w,h, o={}){
  s.addText(t, Object.assign({ x,y,w,h, fontFace:F, fontSize:14, color:C.text1, margin:0, valign:"middle", isTextBox:true }, o));
}
function line(s, x1,y1,x2,y2, color, w, tr){
  s.addShape(pres.ShapeType.line, { x:Math.min(x1,x2), y:Math.min(y1,y2), w:Math.abs(x2-x1), h:Math.abs(y2-y1),
    flipH: x2<x1, flipV: y2<y1, line:{ color, width:w, transparency:tr||0 } });
}


function tbl(s, head, rows, o){
  const hd=t=>({text:t,options:{bold:true,color:C.accent2,fill:{color:C.accent5},fontSize:o.fs}});
  const bc=o.boldCol==null?0:o.boldCol;
  const body=rows.map((r,i)=>r.map((t,j)=>({text:t,options:{fontSize:o.fs,bold:j==bc,color:j==bc?C.accent1:C.text1,fill:{color:i%2?C.background2:C.background1}}})));
  s.addTable([head.map(hd),...body],{ x:0.5,y:o.y,w:9,colW:o.colW,rowH:o.rowH,fontFace:F,border:{type:"none"},valign:"middle",margin:[0,0.12,0,0.12] });
}

// ---------- 1 TITLE
{
  const s = pres.addSlide({ masterName:"DARK" });
  s.background = { color:C.accent1 };
  s.addShape(pres.ShapeType.ellipse,{ x:6.3,y:0.8,w:4.6,h:4.6, fill:{ color:C.background1, transparency:94 }, line:{type:"none"} });
  txt(s,"서울아레나 시대 · 도봉 지역상생 AI 융복합 포럼",0.6,0.8,7,0.35,{ fontSize:14, bold:true, color:C.background1 });
  txt(s,[{text:"공연,",options:{breakLine:true}},{text:"그리고 하루 더 도봉에서"}],0.6,1.5,8.6,1.9,{ fontSize:40, bold:true, valign:"top", color:C.background1 });
  txt(s,"소상공인 통합 AI 플랫폼 구축과 도봉 지역상생 전략\n골목의 특성화에서 거미줄형 상권 네트워크까지",0.6,3.55,8,0.8,{ fontSize:15, valign:"top", color:C.background1 });
  txt(s,"발제  경영지도사 이호정",0.6,4.75,5,0.3,{ fontSize:14, bold:true, color:C.background1 });
  s.addNotes("[약 0.5분] 오늘의 질문은 하나입니다. 서울아레나에 오는 사람이 왜 도봉의 손님이 되어야 하는가. 슬로건은 숙박이 아니라 '하루 더, 다시 한 번'입니다.");
}

// ---------- AGENDA
{
  const s = content("AGENDA","오늘의 발제 흐름","[약 0.5분] 8개 파트를 30분에 걸쳐 설명합니다. 앞 4개는 진단과 조사, 뒤 4개는 실행과 제안입니다.");
  const a=["배경과 문제제기","정책환경 분석","학술연구용역","역사문화·거미줄 네트워크","공연 연계 소비 창출","스탬프·상생 거버넌스","통합 AI 플랫폼","파급효과·정책 제언"];
  const rn=["Ⅰ","Ⅱ","Ⅲ","Ⅳ","Ⅴ","Ⅵ","Ⅶ","Ⅷ"];
  a.forEach((x,i)=>{ const c=i%4,r=Math.floor(i/4); const xx=0.5+c*2.3,y=1.5+r*1.75; const hot=i==2||i==6;
    box(s,xx,y,2.15,1.55,hot?C.accent5:C.background2,hot?{line:C.accent1}:{});
    txt(s,rn[i],xx+0.2,y+0.15,1.0,0.6,{ fontSize:28,bold:true,color:C.accent1 });
    txt(s,x,xx+0.2,y+0.8,1.8,0.65,{ fontSize:14,bold:true,valign:"top" }); });
  txt(s,"진한 테두리: 이번 발제의 두 축(연구용역 · AI 플랫폼)",0.5,5.0,9,0.25,{ fontSize:10,color:C.accent6 });
}

// ---------- 2 PROBLEM
{
  const s = content("PROBLEM","서울아레나 개관 ≠ 도봉 성장",
   "[약 1.5분] 공연장만 오가면 지역소비는 0입니다. 세 가지 질문에 답이 없으면 아레나는 통과 지점입니다.");
  const row=(y,label,items,hot)=>{
    txt(s,label,0.5,y,0.95,0.8,{ fontSize:15, bold:true, color: hot?C.accent1:C.accent6 });
    items.forEach((t,i)=>{
      const x=1.55+i*1.62;
      box(s,x,y,1.4,0.8, hot?C.accent5:C.background2, hot?{line:C.accent1}:{});
      txt(s,t,x+0.05,y,1.3,0.8,{ fontSize:13, bold:hot, align:"center", color: hot?C.text1:C.text2 });
      if(i<4) txt(s,"›",x+1.4,y,0.22,0.8,{ fontSize:18, color: hot?C.accent1:C.accent6, align:"center" });
    });
  };
  row(1.4,"기존",["도봉 도착","공연장 방문","공연 관람","타 지역 이동·귀가","지역소비 기회 상실"],false);
  row(2.45,"제안",["도봉 조기 방문","관광·골목축제·맛집","공연 관람","추가 소비·재방문","지역경제 활성화"],true);
  txt(s,"사람은 아레나가 데려온다. 머물게 하고 소비하게 하는 일은 골목의 몫이다.",0.5,3.5,9,0.5,{ fontSize:18, bold:true, color:C.accent2 });
  const q=[["일찍 와야 할 이유","조기 방문의 동기가 있는가"],["공연 전후 갈 골목","머물 만한 골목이 있는가"],["도봉만의 경험","먹거리·볼거리가 있는가"]];
  q.forEach((a,i)=>{ const x=0.5+i*3.07; box(s,x,4.15,2.86,0.95,C.background2);
    txt(s,[{text:a[0],options:{bold:true,breakLine:true,fontSize:15}},{text:a[1],options:{fontSize:13,color:C.text2}}],x+0.2,4.15,2.5,0.95,{}); });
}

// ---------- QUESTIONS
{
  const s = content("READINESS","서울아레나 시대, 도봉은 준비됐는가",
   "[약 1.5분] 7개 질문에 모두 예라고 답할 수 있어야 합니다. 하나라도 아니오라면 그 지점이 도봉의 과제입니다.");
  const q=["공연 관람객이 도봉에 일찍 도착할 이유가 있는가","공연 전후에 방문할 만한 골목이 있는가","도봉에서만 경험할 먹거리·볼거리가 있는가","골목마다 고유한 역사·문화 정체성이 있는가","골목상권을 연결하는 공동 운영조직이 있는가","공연 프로그램에 대응할 상권 운영체계가 있는가","이 모두를 연결하는 통합 AI 플랫폼이 있는가"];
  q.forEach((x,i)=>{ const c=i<4?0:1, r=i<4?i:i-4; const xx=0.5+c*4.6, y=1.4+r*0.9;
    box(s,xx,y,4.4,0.78,C.background2);
    s.addShape(pres.ShapeType.ellipse,{x:xx+0.15,y:y+0.17,w:0.44,h:0.44,fill:{color:C.accent1},line:{type:"none"}});
    txt(s,String(i+1),xx+0.15,y+0.17,0.44,0.44,{ fontSize:15,bold:true,align:"center",color:C.background1 });
    txt(s,x,xx+0.72,y,3.58,0.78,{ fontSize:14 }); });
  box(s,5.1,4.1,4.4,0.78,C.accent1);
  txt(s,"답을 마련하는 것이 도봉의 핵심 과제",5.1,4.1,4.4,0.78,{ fontSize:15,bold:true,align:"center",color:C.background1 });
}

// ---------- CENTRAL
{
  const s = content("POLICY 1","중앙정부 정책을 골목 단위로 번역한다",
   "[약 1분] 중기부 정책은 시설 개선에서 역사·문화·관광을 활용한 상권 경쟁력으로 옮겨가고 있습니다. 도봉은 지정 확대에 그치지 않고 자생력을 만드는 공동사업이 필요합니다.");
  tbl(s,["정책 분야","도봉구 적용방안"],[["골목형상점가 활성화","신규 상점가 발굴, 기존 상점가 특성화"],["문화관광형 상권","골목의 역사·문화·관광자원 활용"],["소상공인 디지털 전환","통합 AI 플랫폼 구축"],["공동마케팅","공연 연계 공동홍보 및 축제"],["공동물류·배송","도봉 대표음식 공동주문 및 배달"],["상인 역량 강화","행사 기획·AI 활용·공동사업 교육"]],{fs:14,y:1.4,colW:[3.0,6.0],rowH:0.5});
  txt(s,"※ 2027년 지원사업 신청 자격과 제도 개편은 확정 공고·법령 기준으로 검토",0.5,5.0,9,0.25,{ fontSize:10,color:C.accent6 });
}

// ---------- SEOUL
{
  const s = content("POLICY 2","서울시 문화 거점, 따로 놀면 한계가 있다",
   "[약 1분] 서울시는 창동 일대를 K-엔터테인먼트 거점으로 키웁니다. 시설이 각자 운영되면 방문객이 도봉 전체로 퍼지지 않습니다.");
  txt(s,"창동 일대를 공연·문화·관광이 융합된 K-엔터테인먼트 거점으로 조성 중",0.5,1.35,9,0.4,{ fontSize:15,bold:true,color:C.accent2 });
  const f=[["서울아레나","대중음악·공연문화 거점"],["서울로봇인공지능과학관","AI·과학기술 체험"],["서울시립 사진미술관","사진·시각예술 콘텐츠"],["평화문화진지","역사·문화예술 공간"]];
  f.forEach((a,i)=>{ const x=0.5+i*2.3; box(s,x,1.95,2.15,1.45,C.background2);
    txt(s,[{text:a[0],options:{bold:true,fontSize:14,breakLine:true,color:C.accent1}},{text:a[1],options:{fontSize:13,color:C.text2}}],x+0.18,1.95,1.85,1.45,{}); });
  txt(s,"▾  각자 독립 운영하면 도봉 전체로 확산되지 않는다",0.5,3.55,9,0.35,{ fontSize:14,bold:true,color:C.accent2 });
  box(s,0.5,4.0,9,0.95,C.accent1);
  txt(s,"문화시설 + 공연장 + 골목형상점가 = 하나의 지역경제 네트워크",0.5,4.0,9,0.95,{ fontSize:18,bold:true,align:"center",color:C.background1 });
}

// ---------- 3 POLICY
{
  const s = content("STAY","숙박이 아니라 ‘체류’를 설계한다",
   "[약 1분] 중앙·서울시 정책은 방향이 맞습니다. 다만 도봉의 숙박 수용력은 제한적이라 숙박 대신 체류시간을 설계해야 합니다. 2027년 지원사업 자격은 확정 공고로 확인.");
  const cols=[
   ["수용능력",C.accent1,["도봉 숙박 수용능력 제한","대규모 숙박 전제 사업은 신중"]],
   ["계획과 현실",C.accent4,["향후 호텔 확충 계획","현재 이용 가능 시설과 구분"]],
   ["우선순위",C.accent2,["확충만 기다리지 않는다","체류시간 확대가 먼저"]]];
  cols.forEach((c,i)=>{ const x=0.5+i*3.07; box(s,x,1.4,2.86,2.2,C.background2);
    s.addShape(pres.ShapeType.ellipse,{x:x+0.22,y:1.6,w:0.3,h:0.3,fill:{color:c[1]},line:{type:"none"}});
    txt(s,c[0],x+0.62,1.55,2.1,0.4,{ fontSize:17, bold:true });
    txt(s,c[2].map((t,j)=>({text:t,options:{bullet:true,breakLine:j<c[2].length-1,paraSpaceAfter:5}})),x+0.22,2.1,2.5,1.4,{ fontSize:14, valign:"top" }); });
  txt(s,"‘하루 더’는 1박 2일이 아니라, 하루를 충분히 즐기고 다시 오는 것",0.5,3.8,9,0.4,{ fontSize:16, bold:true, color:C.accent2 });
  const st=["조기 방문","체류시간 확대","골목 순환소비","공연 후 소비","다른 날 재방문"];
  st.forEach((t,i)=>{ const x=0.5+i*1.84; box(s,x,4.3,1.62,0.65, i==4?C.accent1:C.accent5);
    txt(s,t,x,4.3,1.62,0.65,{ fontSize:14, bold:true, align:"center", color: i==4?C.background1:C.text1 });
    if(i<4) txt(s,"›",x+1.62,4.3,0.22,0.65,{ fontSize:18, color:C.accent2, align:"center" }); });
}

// ---------- 4 RESEARCH
{
  const s = content("RESEARCH","먼저 조사한다: 골목상권 학술연구용역",
   "[약 1.5분] 일률적 할인행사로는 차별화되지 않습니다. 4~6개월 연구로 골목별 사업을 도출하고 예산·공모의 근거를 만듭니다.");
  const steps=["실태조사","특성화 전략","네트워크 구축","시범사업 설계","마스터플랜"];
  steps.forEach((t,i)=>{ const x=0.5+i*1.84;
    s.addShape(pres.ShapeType.ellipse,{x:x,y:1.42,w:0.5,h:0.5,fill:{color:C.accent1},line:{type:"none"}});
    txt(s,String(i+1),x,1.42,0.5,0.5,{ fontSize:16,bold:true,align:"center",color:C.background1 });
    txt(s,t,x+0.58,1.42,1.2,0.5,{ fontSize:14,bold:true });
    if(i<4) line(s,x+1.72,1.67,x+1.84,1.67,C.accent6,1.5); });
  const tasks=["골목상권 실태조사","역사문화 조사","골목 DNA 발굴","관광자원 조사","먹거리 조사","공연 프로그램 분석","소비동선 분석","수용능력 분석","행사 개발","조직·거버넌스","경제적 타당성","AI 플랫폼 기본계획"];
  tasks.forEach((t,i)=>{ const c=i%4, r=Math.floor(i/4); const x=0.5+c*2.3, y=2.3+r*0.68;
    box(s,x,y,2.15,0.55, i==2||i==11?C.accent5:C.background2, i==2||i==11?{line:C.accent3}:{});
    txt(s,t,x,y,2.15,0.55,{ fontSize:14, align:"center" }); });
  box(s,0.5,4.45,9,0.65,C.accent5);
  txt(s,[{text:"4~6개월",options:{bold:true,color:C.accent2}},{text:"  결과물 → 중앙·서울시 지원사업 신청, 구 예산 편성, AI 플랫폼 구축의 근거"}],0.75,4.45,8.6,0.65,{ fontSize:14 });
}

// ---------- HERITAGE
{
  const s = content("HERITAGE","방문할 이유는 도봉에 이미 있다",
   "[약 1분] 자원은 충분합니다. 문제는 방문 장소에서 끝나고 인근 골목 소비로 이어지지 않는다는 점입니다.");
  const h=[["도봉산","자연·등반·건강·생태관광"],["방학동 은행나무","지역 역사와 전통문화"],["간송 옛집","문화유산과 전통예술"],["김수영문학관","문학·인문학 콘텐츠"],["둘리뮤지엄","가족·만화·대중문화"],["연산군묘","역사해설·문화탐방"]];
  h.forEach((a,i)=>{ const c=i%3,r=Math.floor(i/3); const x=0.5+c*3.07,y=1.4+r*1.6; box(s,x,y,2.86,1.45,C.background2);
    s.addShape(pres.ShapeType.ellipse,{x:x+0.2,y:y+0.2,w:0.22,h:0.22,fill:{color:C.accent1},line:{type:"none"}});
    txt(s,[{text:a[0],options:{bold:true,fontSize:16,breakLine:true}},{text:a[1],options:{fontSize:13,color:C.text2}}],x+0.2,y+0.5,2.5,0.85,{ valign:"top" }); });
  txt(s,"방문 장소에 머물지 않고, 인근 골목 소비로 이어지게 설계한다",0.5,4.7,9,0.4,{ fontSize:16,bold:true,color:C.accent2 });
}

// ---------- 5 ALLEYS
{
  const s = content("IDENTITY","골목마다 다른 얼굴: 8개 상점가 특성화(안)",
   "[약 1.5분] 쌍문동 1987처럼 주민의 옛 사진과 생활사를 계속 발굴해야 일회성 포토존이 되지 않습니다. 모두 가설이며 연구용역에서 검증합니다.");
  const d=[["도봉산옛길","등산·자연·건강","등반축제·산행 후 미식투어"],["성황당길","역사·전통·이야기","전통문화·골목 이야기 축제"],["방학단길","청년·문화·음식","버스킹·미식축제"],["방예리","문화예술·야간관광","방학천 연계 예술축제"],
   ["학마을","역사·생활문화","역사 산책·주민참여"],["노해랑길","지역생활·문화","골목음식·문화행사"],["쌍문2동","추억·대중문화","쌍문동 1987 레트로 축제"],["신원에벤에셀프라자","가족·생활밀착","가족체험·공동먹거리"]];
  const cl=[C.accent1,C.accent1,C.accent1,C.accent1];
  d.forEach((a,i)=>{ const c=i%4,r=Math.floor(i/4); const x=0.5+c*2.3,y=1.4+r*1.8; const hot=i==6;
    box(s,x,y,2.15,1.65,hot?C.accent5:C.background2, hot?{line:C.accent2}:{});
    s.addShape(pres.ShapeType.ellipse,{x:x+0.18,y:y+0.18,w:0.22,h:0.22,fill:{color:cl[(i+r)%4]},line:{type:"none"}});
    txt(s,a[0],x+0.18,y+0.45,1.85,0.4,{ fontSize:a[0].length>7?13:15,bold:true });
    txt(s,[{text:a[1],options:{breakLine:true,fontSize:13}},{text:a[2],options:{fontSize:12,color:C.text2}}],x+0.18,y+0.85,1.85,0.7,{ valign:"top" }); });
  txt(s,"※ 특성화 가설. 지정 현황·역사 연계성은 연구용역으로 검증",0.5,5.0,9,0.25,{ fontSize:10,color:C.accent6 });
}

// ---------- Y1987
{
  const s = content("STORY","쌍문동 1987 프로젝트(가칭)",
   "[약 1분] 복고 시설을 한 번 설치하는 것이 아니라 주민과 상인의 옛 사진과 이야기를 계속 발굴하는 것이 핵심입니다.");
  const c=["추억의 음악다방","교복체험","옛날 문방구","골목놀이","추억의 도시락","레트로 포토존"];
  c.forEach((x,i)=>{ const cc=i%3,r=Math.floor(i/3); const xx=0.5+cc*1.85,y=1.4+r*1.25; box(s,xx,y,1.7,1.1,C.background2);
    txt(s,x,xx,y,1.7,1.1,{ fontSize:14,bold:true,align:"center" }); });
  box(s,6.2,1.4,3.3,2.35,C.accent5,{line:C.accent2});
  txt(s,[{text:"핵심은 지속성",options:{bold:true,fontSize:16,color:C.accent2,breakLine:true}},{text:"일회성 설치가 아니라, 주민·상인의 옛 사진·이야기·생활사를 계속 발굴해 골목의 정체성을 만든다",options:{fontSize:14}}],6.4,1.4,2.9,2.35,{ valign:"middle" });
  ["콘텐츠 개발","음식점·상점 연계","정기 행사화"].forEach((x,i)=>{ const xx=0.5+i*3.07; box(s,xx,4.15,2.86,0.7,i==2?C.accent1:C.accent5);
    txt(s,x,xx,4.15,2.86,0.7,{ fontSize:15,bold:true,align:"center",color:i==2?C.background1:C.text1 });
    if(i<2) txt(s,"›",xx+2.86,4.15,0.21,0.7,{ fontSize:18,color:C.accent2,align:"center" }); });
}

// ---------- 6 WEB
{
  const s = content("NETWORK","방사형이 아니라 거미줄이다",
   "[약 1분] 아레나→골목 한 방향 연결만으론 골목 간 순환소비가 안 생깁니다. 골목-골목-문화시설을 엮는 교차 방문율이 핵심 KPI입니다.");
  const cx=3.15, cy=3.2, rx=2.0, ry=1.45;
  const names=["도봉산옛길","성황당길","방학단길","방예리","학마을","노해랑길","쌍문2동","신원에벤에셀"];
  const P=names.map((_,i)=>{ const a=(-90+45*i)*Math.PI/180; return [cx+rx*Math.cos(a), cy+ry*Math.sin(a)]; });
  P.forEach(p=>line(s,cx,cy,p[0],p[1],C.accent6,1,50));
  P.forEach((p,i)=>{ const q=P[(i+1)%8]; line(s,p[0],p[1],q[0],q[1],C.accent1,1.75); });
  [[0,3],[1,5],[2,6],[4,7],[0,5],[2,4]].forEach(([a,b])=>line(s,P[a][0],P[a][1],P[b][0],P[b][1],C.accent3,1,45));
  P.forEach((p,i)=>{ box(s,p[0]-0.52,p[1]-0.21,1.04,0.42,C.accent5,{line:C.accent1});
    txt(s,names[i],p[0]-0.52,p[1]-0.21,1.04,0.42,{ fontSize:10, bold:true, align:"center" }); });
  s.addShape(pres.ShapeType.ellipse,{x:cx-0.6,y:cy-0.6,w:1.2,h:1.2,fill:{color:C.accent1},line:{type:"none"}});
  txt(s,"서울\n아레나",cx-0.6,cy-0.6,1.2,1.2,{ fontSize:14,bold:true,align:"center",color:C.background1 });
  txt(s,"개념도 · 실제 지리와 다름",0.5,4.95,3.5,0.25,{ fontSize:10,color:C.accent6 });
  const pts=[["골목 → 골목","한 골목 손님이 다른 골목으로"],["골목 → 문화시설","도봉산·둘리뮤지엄·김수영문학관"],["연합체가 운영","공동행사·공동홍보·정산"]];
  pts.forEach((a,i)=>{ const y=1.5+i*1.15; box(s,6.2,y,3.3,1.0,C.background2);
    txt(s,[{text:a[0],options:{bold:true,color:C.accent2,breakLine:true,fontSize:16}},{text:a[1],options:{fontSize:13,color:C.text2}}],6.4,y,2.95,1.0,{}); });
  txt(s,"KPI: 골목 간 교차 방문율",6.2,4.95,3.3,0.3,{ fontSize:13,bold:true,color:C.accent3 });
}

// ---------- 8 PROGRAM
{
  const s = content("DEMAND","공연이 바뀌면 소비도 바뀐다",
   "[약 1.5분] 장르별 관람객 특성은 가설입니다. KOPIS와 예매 자료로 검증하고, 공연 90일 전부터 상인이 준비하는 운영 캘린더가 필요합니다.");
  const rows=[["K-POP","청년·외국인·팬덤","팬카페·포토존·굿즈·핑거푸드"],["트로트","중장년층","전통시장·한식·관광투어"],["복고음악","추억문화 선호","쌍문동 1987·레트로 음식"],["록·힙합","음악 취향 중심","버스킹·스트리트푸드"],["해외 아티스트","국내외 음악 팬","다국어 관광·음식 안내"],["가족 공연","가족 단위","둘리뮤지엄·로봇과학관"],["기업·문화 행사","직장인·단체","단체식사·지역상품"]];
  const hd=(t)=>({text:t,options:{bold:true,color:C.accent2,fill:{color:C.accent5},fontSize:13}});
  const body=rows.map((r,i)=>r.map((t,j)=>({text:t,options:{fontSize:13,bold:j==0,color:j==0?C.accent1:C.text1,fill:{color:i%2?C.background2:C.background1}}})));
  s.addTable([[hd("공연"),hd("예상 관람객"),hd("연계 프로그램")],...body],{ x:0.5,y:1.35,w:9,colW:[1.9,2.5,4.6],rowH:0.36,fontFace:F,border:{type:"none"},valign:"middle",margin:[0,0.12,0,0.12] });
  const t=[["D-90","관람객 분석"],["D-60","골목별 기획"],["D-30","공동홍보·예약"],["D-7","공급량·안전 점검"],["D-DAY","행사·공동배송"],["D+","매출·동선 분석"]];
  t.forEach((a,i)=>{ const x=0.5+i*1.52; box(s,x,4.35,1.4,0.8,i==4?C.accent1:C.accent5);
    txt(s,[{text:a[0],options:{bold:true,fontSize:14,breakLine:true,color:i==4?C.background1:C.text1}},{text:a[1],options:{fontSize:11,color:i==4?C.background1:C.text2}}],x,4.35,1.4,0.8,{align:"center"}); });
  txt(s,"※ 관람객 특성은 가설",7.3,1.0,2.2,0.25,{fontSize:10,color:C.accent6,align:"right"});
}

// ---------- 7 DAY
{
  const s = content("ONE DAY","숙박 없이도 ‘하루’가 된다",
   "[약 1.5분] 오전 도착부터 공연 후 야식, 그리고 다른 날 재방문까지. 마지막 줄 재방문이 이 모델의 진짜 성과지표입니다.");
  const rows=[["오전","도봉산 트레킹 · 역사문화 · 도봉 9경"],["점심","대표음식 · 골목 맛집 스탬프 · 전통시장"],["오후","쌍문동 1987 · 버스킹 · 팬덤 행사"],["공연 직전","핑거푸드 픽업 · 지역상품 구매"],["저녁","서울아레나 공연 관람"],["공연 후","대중교통 시간에 맞춘 야식·간편식, 안전 귀가"],["다른 날","도봉 재방문: 스탬프 완성·할인권·정기축제"]];
  const col=[C.accent3,C.accent3,C.accent3,C.accent3,C.accent2,C.accent3,C.accent2];
  line(s,1.05,1.65,1.05,4.85,C.accent6,1.5,40);
  rows.forEach((r,i)=>{ const y=1.4+i*0.53;
    s.addShape(pres.ShapeType.ellipse,{x:0.95,y:y+0.15,w:0.2,h:0.2,fill:{color:col[i]},line:{type:"none"}});
    box(s,1.35,y+0.03,1.35,0.44,C.accent5);
    txt(s,r[0],1.35,y+0.03,1.35,0.44,{ fontSize:13,bold:true,align:"center",color:col[i] });
    txt(s,r[1],2.9,y,6.6,0.5,{ fontSize:15, bold:i==4||i==6 }); });
}

// ---------- 9 FOOD
{
  const s = content("DOBONG FOOD 9","한 손에 들고 먹는 도봉 대표음식(가칭)",
   "[약 1분] 9가지는 후보입니다. 상인 경연으로 선정하고, 공연장 반입·배달은 운영사와 협의 사항입니다.");
  const f=["한입김밥","컵닭강정","떡갈비꼬치","미니호떡","한입만두","약과 디저트","떡꼬치","미니계란빵","아레나 푸드박스"];
  const cl=[C.accent1,C.accent1,C.accent1];
  f.forEach((t,i)=>{ const c=i%3,r=Math.floor(i/3); const x=0.5+c*2.05,y=1.4+r*1.2;
    box(s,x,y,1.9,1.05,C.background2,{line:i==8?C.accent2:undefined});
    txt(s,String(i+1).padStart(2,"0"),x+0.15,y+0.08,0.7,0.4,{ fontSize:18,bold:true,color:cl[(c+r)%3] });
    txt(s,t,x+0.15,y+0.5,1.65,0.45,{ fontSize:t.length>6?14:15,bold:true }); });
  const fl=["골목 맛집 · 전통시장 · 지역 음식점","통합 AI 공동주문\n수요예측 · 사전주문 · 정산","공동배달 · 지정 픽업존","공연 관람객 · 관계자"];
  fl.forEach((t,i)=>{ const y=1.4+i*0.95; box(s,6.9,y,2.6,0.72,i==1?C.accent1:C.accent5);
    txt(s,t,7.0,y,2.4,0.72,{ fontSize:13,bold:i==1,align:"center",color:i==1?C.background1:C.text1 });
    if(i<3) txt(s,"▾",6.9,y+0.7,2.6,0.25,{ fontSize:11,color:C.accent2,align:"center" }); });
  txt(s,"반입·배달은 운영사 협의 필요",6.9,5.0,2.6,0.25,{ fontSize:10,color:C.accent6,align:"center" });
}

// ---------- 10 PASS
{
  const s = content("DOBONG 9 PASS","관광 + 맛집 + 등반 = 공연 할인",
   "[약 1분] 9곳은 발제용 후보로 공식 도봉 9경이 아닙니다. 할인 비용을 영세 상인에게 떠넘기지 않도록 공동재원이 전제입니다.");
  const st=["도봉산","둘리뮤지엄","방학동 은행나무","연산군묘","평화문화진지","김수영문학관","간송 옛집","사진미술관","로봇과학관"];
  const cl=[C.accent1,C.accent1,C.accent1];
  st.forEach((t,i)=>{ const c=i%3,r=Math.floor(i/3); const x=0.5+c*1.75,y=1.4+r*1.18;
    s.addShape(pres.ShapeType.ellipse,{x:x+0.45,y:y,w:0.7,h:0.7,fill:{color:C.accent5},line:{color:cl[(c+r)%3],width:2.5}});
    txt(s,String(i+1),x+0.45,y,0.7,0.7,{ fontSize:18,bold:true,align:"center" });
    txt(s,t,x,y+0.72,1.6,0.3,{ fontSize:12,align:"center" }); });
  const fm=[["관광 인증","도봉 9곳 스탬프"],["골목 소비","맛집·상점가 이용"],["도봉산 등반","지정 안전코스 인증"]];
  fm.forEach((a,i)=>{ const y=1.4+i*0.85; box(s,5.9,y,3.6,0.7,C.background2);
    txt(s,[{text:(i?"+  ":"")+a[0]+"  ",options:{bold:true,color:C.accent2}},{text:a[1]}],6.05,y,3.4,0.7,{ fontSize:14 }); });
  box(s,5.9,4.0,3.6,0.9,C.accent1);
  txt(s,"= 공연 관람료 할인\n지역상품 혜택",5.9,4.0,3.6,0.9,{ fontSize:16,bold:true,align:"center",color:C.background1 });
  txt(s,"9곳은 후보 · 할인 재원은 공동 조성 필수",5.9,5.05,3.6,0.25,{ fontSize:10,color:C.accent6 });
}

// ---------- STAMP
{
  const s = content("PASS RULES","스탬프 운영: 참여 조건과 혜택",
   "[약 1분] 혜택 재원을 영세 상인에게 떠넘기지 않는 것이 이 사업의 신뢰 조건입니다. 공연장 운영사와 기획사의 협조가 필요합니다.");
  tbl(s,["구분","참여 조건 예시","제공 혜택"],[["관광 스탬프","도봉 관광시설 방문","골목상권 할인"],["맛집 스탬프","서로 다른 음식점 이용","추가 음식 할인"],["골목 스탬프","여러 골목형상점가 방문","공동상품권·포인트"],["도봉산 스탬프","지정 안전코스 등반 인증","음식 및 공연 할인"],["통합 스탬프","관광·음식·등반 누적 인증","지정 공연 관람료 할인"],["재방문 스탬프","일정 기간 내 도봉 재방문","추가 보상"]],{fs:14,y:1.4,colW:[2.2,3.7,3.1],rowH:0.42});
  box(s,0.5,4.5,9,0.65,C.accent5,{line:C.accent2});
  txt(s,"할인 비용을 영세 소상공인에게 일방 부담시키지 않는다 → 공동재원 조성 + 운영사·기획사 협조",0.7,4.5,8.6,0.65,{ fontSize:14,bold:true });
}

// ---------- 11 GOVERNANCE
{
  const s = content("GOVERNANCE","연합하되 각자 운영한다",
   "[약 1.5분] 골목별 추진위가 정체성을 지키고 협의체가 연결합니다. 환경정화는 운영사 승인, 기존 근로자 업무 대체 금지가 전제입니다.");
  box(s,0.5,1.4,5.7,0.7,C.accent1);
  txt(s,[{text:"도봉 지역상생 추진협의체",options:{bold:true,fontSize:15,breakLine:true,color:C.background1}},{text:"도봉구 · 서울아레나 · 골목형상점가 연합체",options:{fontSize:12,color:C.background1}}],0.5,1.4,5.7,0.7,{align:"center"});
  box(s,0.5,2.25,5.7,0.55,C.accent5);
  txt(s,"통합 운영사무국 · 행사조정·플랫폼·재원·성과관리",0.5,2.25,5.7,0.55,{ fontSize:13,bold:true,align:"center" });
  ["공연연계","골목축제","관광개발","대표음식","AI플랫폼","환경상생"].forEach((t,i)=>{ const c=i%3,r=Math.floor(i/3); const x=0.5+c*1.9,y=2.95+r*0.5;
    box(s,x,y,1.8,0.42,C.background2); txt(s,t+" 분과",x,y,1.8,0.42,{ fontSize:13,align:"center" }); });
  box(s,0.5,4.1,5.7,0.95,C.background2,{line:C.accent3});
  txt(s,[{text:"골목별 자체 행사추진위원회",options:{bold:true,fontSize:15,breakLine:true}},{text:"상인회 · 주민 · 청년 · 예술가 · 자원봉사자",options:{fontSize:13,color:C.text2}}],0.5,4.1,5.7,0.95,{align:"center"});
  box(s,6.5,1.4,3.0,3.65,C.accent5,{line:C.accent2});
  txt(s,"CLEAN ARENA,\nHAPPY DOBONG(가칭)",6.7,1.55,2.6,0.8,{ fontSize:16,bold:true,color:C.accent2,valign:"top" });
  txt(s,["요구만 하지 않는다. 상인도 아레나의 성공에 기여한다"].map(t=>({text:t})),6.7,2.4,2.6,0.8,{ fontSize:13,valign:"top" });
  txt(s,[{text:"환경정화 · 관람객 안내",options:{bullet:true,breakLine:true}},{text:"다회용기·포장재 회수",options:{bullet:true,breakLine:true}},{text:"운영사 승인 필수",options:{bullet:true,breakLine:true}},{text:"유급 근로자 업무 대체 금지",options:{bullet:true}}],6.7,3.25,2.6,1.7,{ fontSize:13,valign:"top",paraSpaceAfter:3 });
}

// ---------- COMPARE
{
  const s = content("PLATFORM","분산형에서 통합형으로",
   "[약 1분] 상점가마다 홈페이지와 앱을 만들면 비용이 겹칩니다. 공동 플랫폼을 쓰되 골목별 브랜드와 자율 운영은 보장합니다.");
  tbl(s,["기존 분산형 운영","통합 AI 플랫폼 운영"],[["개별 상점가 홈페이지","도봉 전체 공동 플랫폼"],["골목별 개별 홍보","공연 연계 통합 마케팅"],["개별 행사관리","통합 행사 캘린더"],["개별 할인쿠폰","통합 스탬프·포인트"],["개별 음식배달","공동주문·공동배송"],["개별 상인 회원관리","골목별·연합체 통합 회원관리"],["개별 매출관리","공동사업 성과분석"],["상권 간 경쟁","골목 간 순환소비 협력"]],{fs:14,y:1.35,colW:[4.5,4.5],rowH:0.43,boldCol:1});
}

// ---------- 12 AI
{
  const s = content("DOBONG AI CONNECT","AI는 목적이 아니라 연결 수단이다",
   "[약 1.5분] 골목마다 앱을 만들면 비용이 중복됩니다. 공동 플랫폼에 골목별 브랜드 자율성을 보장하고, 서울시 상권분석서비스·스탬프와 연계해 중복투자를 피합니다. 개인정보와 데이터 이용 권한 설계 필수.");
  const inp=["서울아레나 공연정보","관람객 특성·수요","도봉 역사·문화·관광","골목·점포 정보"];
  inp.forEach((t,i)=>{ const y=1.4+i*0.82; box(s,0.5,y,2.2,0.65,C.background2);
    txt(s,t,0.5,y,2.2,0.65,{ fontSize:13,align:"center" }); line(s,2.7,y+0.33,3.1,y+0.33,C.accent3,1.5); });
  s.addShape(pres.ShapeType.roundRect,{x:3.1,y:1.4,w:2.5,h:3.11,rectRadius:0.2,fill:{color:C.accent1},line:{type:"none"}});
  txt(s,[{text:"DOBONG",options:{breakLine:true,fontSize:20,bold:true,color:C.background1}},{text:"AI CONNECT",options:{breakLine:true,fontSize:20,bold:true,color:C.background1}},{text:"골목형상점가\n통합 AI 플랫폼",options:{fontSize:13,color:C.background1}}],3.1,1.4,2.5,3.11,{align:"center"});
  line(s,5.6,2.95,5.95,2.95,C.accent3,1.5);
  const fn=["AI 공연분석","AI 관광추천","AI 행사기획","AI 공동마케팅","스탬프·할인","공동주문·배송","경영지원","통합 거버넌스"];
  fn.forEach((t,i)=>{ const c=i%2,r=Math.floor(i/2); const x=5.95+c*1.8,y=1.4+r*0.82; box(s,x,y,1.7,0.65,i<4?C.accent5:C.background2,{line:i<4?C.accent4:undefined});
    txt(s,t,x,y,1.7,0.65,{ fontSize:13,bold:true,align:"center" }); });
  box(s,0.5,4.7,9,0.45,C.background2);
  txt(s,"사용자: 관람객 · 소상공인 · 상인회·연합체 · 도봉구·서울아레나",0.5,4.7,9,0.45,{ fontSize:13,color:C.accent2,align:"center",bold:true });
}

// ---------- 13 ECON
{
  const s = content("IMPACT","결국 숫자는 ‘전환율’이 만든다",
   "[약 2분] 270만 명은 서울시 전망치이고 30%·3만 원은 가정입니다. 확정 매출이나 순증 효과가 아닙니다. 관람객 수보다 전환율이 변수입니다.");
  box(s,0.5,1.4,3.5,3.55,C.background2);
  txt(s,"연 지역소비(30% 전환 시)",0.7,1.55,3.1,0.35,{ fontSize:13,color:C.text2 });
  txt(s,"243억",0.7,1.9,3.1,1.1,{ fontSize:54,bold:true,color:C.accent2 });
  txt(s,"270만 명 × 30% × 3만 원",0.7,3.0,3.1,0.35,{ fontSize:14,bold:true });
  txt(s,[{text:"전환율 10% → 30%",options:{bold:true,color:C.accent3,breakLine:true}},{text:"81억 → 243억, 3배"}],0.7,3.5,3.1,0.7,{ fontSize:14,valign:"top" });
  const vals=[81,162,243,324,405];
  s.addChart(pres.charts.BAR,[{ name:"지역소비(억 원)", labels:["10%","20%","30%","40%","50%"], values:vals }],{
    x:4.2,y:1.35,w:5.3,h:3.5, barDir:"col", chartColors:["0F4C54"], showTitle:true, title:"전환율별 연 지역소비(억 원)", titleColor:"1F2A44", titleFontSize:13, titleFontFace:F,
    showValue:true, dataLabelColor:"1F2A44", dataLabelFontSize:12, dataLabelFontFace:F, dataLabelPosition:"outEnd",
    catAxisLabelColor:"5B6477", catAxisLabelFontSize:12, catAxisLabelFontFace:F, valAxisHidden:true, valGridLine:{style:"none"}, catGridLine:{style:"none"}, showLegend:false, barGapWidthPct:50 });
  txt(s,"※ 전망·가정 시나리오. 확정 매출·순증 효과 아님",4.2,4.9,5.3,0.25,{ fontSize:10,color:C.accent6 });
}

// ---------- 14 ROADMAP
{
  const s = content("ROADMAP","5단계로 쌓고, 숫자로 확인한다",
   "[약 1분] 정량 목표는 연구용역으로 기준선을 확보한 뒤 설정합니다. 지금 숫자를 약속하는 것이 가장 위험합니다.");
  const r=[["1","학술연구용역","실태·역사문화·수요·마스터플랜"],["2","특성화·조직화","골목 브랜드·연합체"],["3","상생 시범사업","스탬프·대표음식·환경정화"],["4","AI 플랫폼","회원·주문·할인·분석"],["5","확장·고도화","개관 후 소비데이터 반영"]];
  const cl=[C.accent1,C.accent1,C.accent1,C.accent1,C.accent2];
  r.forEach((a,i)=>{ const x=0.5+i*1.84; box(s,x,1.4,1.7,2.1,C.background2);
    s.addShape(pres.ShapeType.ellipse,{x:x+0.15,y:1.55,w:0.45,h:0.45,fill:{color:cl[i]},line:{type:"none"}});
    txt(s,a[0],x+0.15,1.55,0.45,0.45,{ fontSize:16,bold:true,align:"center",color:C.background1 });
    txt(s,a[1],x+0.15,2.1,1.45,0.4,{ fontSize:14,bold:true });
    txt(s,a[2],x+0.15,2.5,1.45,0.9,{ fontSize:12,color:C.text2,valign:"top" }); });
  txt(s,"핵심 KPI",0.5,3.7,3,0.3,{ fontSize:14,bold:true,color:C.accent2 });
  ["소비 전환율","평균 체류시간","골목 교차 방문율","스탬프 참여율","재방문율","AI 플랫폼 참여 점포율"].forEach((t,i)=>{ const c=i%3,r2=Math.floor(i/3); const x=0.5+c*3.07,y=4.05+r2*0.55;
    box(s,x,y,2.86,0.45,C.accent5); txt(s,t,x,y,2.86,0.45,{ fontSize:13,align:"center" }); });
}

// ---------- 15 ASKS
{
  const s = content("5 ASKS","도봉구에 드리는 5대 제언",
   "[약 1.5분] 가장 먼저 필요한 것은 1번, 연구용역 발주입니다. 나머지는 이 결과를 근거로 순차 추진합니다.");
  const a=[["골목상권 학술연구용역 발주","실태·역사문화 조사와 특성화 마스터플랜"],["골목형상점가 특성화·연합체 구축","고유 이야기를 정기 행사로, 거미줄 네트워크"],["서울아레나와 지역상생 협약","정보공유·공동마케팅·할인·대표음식·환경정화"],["관광·음식·공연 융복합 시범사업","9경·맛집·등반 스탬프, 핑거푸드 공동브랜드"],["통합 AI 플랫폼 구축","회원·행사·주문·배송·마케팅·성과관리 공동 인프라"]];
  a.forEach((x,i)=>{ const y=1.4+i*0.75; box(s,0.5,y,9,0.65,i==0?C.accent5:C.background2,i==0?{line:C.accent1}:{});
    txt(s,"0"+(i+1),0.65,y,0.7,0.65,{ fontSize:22,bold:true,color:[C.accent1,C.accent1,C.accent1,C.accent1,C.accent2][i] });
    txt(s,[{text:x[0],options:{bold:true,fontSize:15,breakLine:true}},{text:x[1],options:{fontSize:12,color:C.text2}}],1.45,y,7.9,0.65,{}); });
}

// ---------- 16 CLOSING
{
  const s = pres.addSlide({ masterName:"DARK" });
  s.background = { color:C.accent1 };
  txt(s,[{text:"공연장은 하나지만,",options:{breakLine:true}},{text:"무대는 도봉 전체다."}],0.6,0.7,8.8,1.5,{ fontSize:36,bold:true,valign:"top",color:C.background1 });
  const L=["학술연구로 골목의 가치를 발견하고","역사와 문화로 방문할 이유를 만들고","먹거리와 볼거리로 지역소비를 창출하고","골목과 골목을 거미줄처럼 연결하고","상인의 연합으로 상생을 실현하고","통합 AI 플랫폼으로 지속가능하게 한다"];
  txt(s,L.map((t,i)=>({text:t,options:{breakLine:i<5}})),0.6,2.3,7,2.2,{ fontSize:15,color:C.background1,valign:"top",paraSpaceAfter:4 });
  txt(s,"공연, 그리고 하루 더 도봉에서.",0.6,4.65,8,0.5,{ fontSize:20,bold:true,color:C.background1 });
  s.addNotes("[약 1분] 마무리. AI는 수단이고 목적은 지역경제입니다. 질의응답으로 넘깁니다.");
}

// ---------- QA
{
  const s = content("Q&A","질의응답",
   "[약 1.5분] 예상 질문: 270만 명·30%·3만 원의 근거는? → 가정이며 연구용역으로 기준선 확보. 할인 재원은? → 공동재원, 운영사 협조. 공연장 반입·배달은? → 운영사 협의 사항.");
  tbl(s,["기관","참고자료 및 확인 경로"],[["중소벤처기업부","2027년 전통시장·상점가 활성화 지원사업"],["중소벤처기업부","골목형상점가 지정기준 관련 입법예고"],["서울특별시","K-엔터타운 창동 조성계획 · 서울아레나 건립 현장점검"],["서울특별시","전통시장 및 상점가 현황 · 상권분석서비스"],["도봉구","문화관광포털 · 관광 스탬프 여행"],["예술경영지원센터","공연예술통합전산망 KOPIS"]],{fs:13,y:1.4,colW:[2.4,6.6],rowH:0.45});
  txt(s,"골목별 특성화·음식 후보·할인체계는 정책 제안이며, 외부자료는 이번 자료에서 새로 검증하지 않았습니다.",0.5,4.65,9,0.3,{ fontSize:12,color:C.text2 });
  txt(s,"공연, 그리고 하루 더 도봉에서",0.5,4.95,9,0.3,{ fontSize:14,bold:true,color:C.accent1 });
}

(async()=>{ await pres.writeFile({ fileName:"/home/user/-/deck/dobong-forum.pptx" }); await applyTheme("/home/user/-/deck/dobong-forum.pptx", THEME); console.log("ok"); })();
