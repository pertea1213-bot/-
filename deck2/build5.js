const pptxgen = require("pptxgenjs");
const { applyTheme } = require("/root/.claude/skills/synced/8453e766-d0e8-4d7d-a590-958fc52e15da_263452c2-71a9-47b6-b7c9-4b7484cec769/pptx/scripts/apply_theme.js");
const F = "Malgun Gothic";
const NAVY="101C28", CREAM="F5EFE3", WHITE="FFFFFF", ORANGE="E8833A", DORANGE="A94615", TEAL="1F6F6A", LTEAL="5CC6BC", DCARD="1B2A3A", MUTL="4A5663", MUTD="B9C6CF";
const THEME={ name:"AI Channel", headFontFace:F, bodyFontFace:F, colors:{ dk1:NAVY, lt1:CREAM, dk2:MUTL, lt2:WHITE, accent1:ORANGE, accent2:DORANGE, accent3:TEAL, accent4:LTEAL, accent5:DCARD, accent6:MUTD, hlink:TEAL, folHlink:MUTL } };
const pres=new pptxgen(); pres.layout="LAYOUT_16x9"; pres.theme={headFontFace:F,bodyFontFace:F};
pres.title="AI 시대, 소상공인의 대응 방안"; pres.author="이호정";
pres.defineSlideMaster({ title:"BASE", background:{ color:CREAM } });
const FOOT="AI 시대, 소상공인의 대응 방안 · 온라인 판매채널 활용 전략";
const MODE={ light:{bg:CREAM,fg:NAVY,mut:MUTL,card:WHITE,acc:DORANGE,line:"D9D0BE"}, dark:{bg:NAVY,fg:CREAM,mut:MUTD,card:DCARD,acc:ORANGE,line:"33465A"} };
function mk(mode, eyebrow, title, notes){
  const m=MODE[mode]; const s=pres.addSlide({masterName:"BASE"}); s.background={color:m.bg}; s._m=m;
  s.addText(eyebrow,{x:0.5,y:0.28,w:5,h:0.25,fontSize:11,bold:true,color:m.acc,charSpacing:2,margin:0,fontFace:F,isTextBox:true,objectName:"eyebrow"});
  const ch="기승전결"; const cur=ch.indexOf(eyebrow.trim()[0]);
  if(cur>=0){ ch.split("").forEach((c,i)=>{ const x=7.9+i*0.4; const on=i==cur;
    s.addShape(pres.ShapeType.roundRect,{x,y:0.26,w:0.34,h:0.28,rectRadius:0.14,fill:{color:on?ORANGE:m.bg},line:{color:on?ORANGE:m.mut,width:1}});
    s.addText(c,{x,y:0.26,w:0.34,h:0.28,fontSize:11,bold:true,color:on?NAVY:m.mut,align:"center",valign:"middle",margin:0,fontFace:F,isTextBox:true}); }); }
  if(title) s.addText(title,{x:0.5,y:0.55,w:9,h:0.7,fontSize:26,bold:true,color:m.fg,fontFace:F,valign:"top",margin:0,isTextBox:true,objectName:"title"});
  s.addText(FOOT,{x:0.5,y:5.28,w:6,h:0.25,fontSize:10,color:m.mut,margin:0,fontFace:F,isTextBox:true,objectName:"footer"});
  s.slideNumber={x:9.0,y:5.28,w:0.5,h:0.25,fontSize:10,color:m.mut,align:"right",fontFace:F};
  if(notes) s.addNotes(notes); return s;
}
const box=(s,x,y,w,h,fill,line,r)=>s.addShape(pres.ShapeType.roundRect,{x,y,w,h,rectRadius:r==null?0.1:r,fill:{color:fill},line:line?{color:line,width:1.25}:{type:"none"}});
const txt=(s,t,x,y,w,h,o={})=>s.addText(t,Object.assign({x,y,w,h,fontFace:F,fontSize:14,color:(s._m||MODE.light).fg,margin:0,valign:"middle",isTextBox:true},o));
const dot=(s,x,y,d,c)=>s.addShape(pres.ShapeType.ellipse,{x,y,w:d,h:d,fill:{color:c},line:{type:"none"}});
const line=(s,x1,y1,x2,y2,c,w)=>s.addShape(pres.ShapeType.line,{x:Math.min(x1,x2),y:Math.min(y1,y2),w:Math.abs(x2-x1),h:Math.abs(y2-y1),flipH:x2<x1,flipV:y2<y1,line:{color:c,width:w}});

// 1 TITLE
{ const s=pres.addSlide({masterName:"BASE"}); s.background={color:NAVY}; s._m=MODE.dark;
  txt(s,"소상공인 AI 특강",0.6,0.55,8,0.3,{fontSize:13,bold:true,color:ORANGE,charSpacing:2});
  txt(s,[{text:"AI 시대,",options:{breakLine:true}},{text:"소상공인의 대응 방안"}],0.6,1.0,8.8,1.6,{fontSize:40,bold:true,color:CREAM,valign:"top"});
  txt(s,"― 온라인 판매채널 활용 전략 ―",0.6,2.75,8,0.4,{fontSize:18,color:LTEAL});
  const cols=[ORANGE,LTEAL,ORANGE,LTEAL,ORANGE,LTEAL,ORANGE];
  line(s,0.9,3.95,9.1,3.95,MUTD,1.25);
  cols.forEach((c,i)=>{ const x=0.6+i*1.3; box(s,x,3.95,1.0,0.55,DCARD,null,0.04); s.addShape(pres.ShapeType.rect,{x,y:3.78,w:1.0,h:0.17,fill:{color:c},line:{type:"none"}}); dot(s,x+0.45,3.89,0.1,CREAM); });
  txt(s,"발제  경영기술지도사 이호정",0.6,4.8,5,0.3,{fontSize:14,bold:true,color:CREAM});
  s.addNotes("[약 0.25분] 인사 후 한 문장. 오늘의 결론은 하나입니다. AI는 도구이고, 온라인 채널은 고객을 만나는 길이며, 지켜 주는 것은 사람 사이의 끈, 유대(紐帶)입니다.");
}
// BIO
{ const s=mk("light","강사 소개","현장에서 진단하고 지원해 온 사람의 이야기입니다","[약 0.5분] 약력은 읽지 않는다. 희망리턴패키지 전담PM과 빅데이터 상권분석 전문강사로 소상공인을 직접 진단·지원해 온 경험이 오늘 이야기의 근거라고 한 문장으로.");
  box(s,0.5,1.45,2.9,3.4,NAVY);
  txt(s,[{text:"이호정",options:{fontSize:28,bold:true,color:CREAM,breakLine:true}},{text:"경영기술지도사",options:{fontSize:14,color:ORANGE,breakLine:true}},{text:" ",options:{fontSize:8,breakLine:true}},{text:"소상공인·자영업\n빅데이터 상권분석 전문가",options:{fontSize:13,color:MUTD}}],0.75,1.6,2.45,3.1,{valign:"top"});
  const cur=["(주)콤파스컨설팅그룹 대표경영지도사","서울시 소공인(5대제조소공인) 연합회 추진위 사무총장","서울시 골목상권총연합회 대외협력정책위원장","신용보증재단중앙회·소상공인시장진흥공단 빅데이터활용 전문강사","소상공인시장진흥공단 희망리턴패키지 전담PM"];
  const pre=["한국경영기술지도사회 소상공인특별위원회 위원장","국회 소상공인 특별위원회 부위원장","선문대학교 산학협력단 겸임부교수","서울시 도시제조업(소공인) 작업환경개선사업 총괄PM(2019~2025)","소상공인 역량강화사업(부울경) 총괄PM"];
  [["현",cur,3.65,ORANGE],["전",pre,6.6,TEAL]].forEach(a=>{ const x=a[2]; const w=2.85; box(s,x,1.45,w,3.4,WHITE);
    s.addShape(pres.ShapeType.roundRect,{x:x+0.15,y:1.58,w:0.42,h:0.3,rectRadius:0.15,fill:{color:a[3]},line:{type:"none"}}); txt(s,a[0],x+0.15,1.58,0.42,0.3,{fontSize:12,bold:true,color:a[3]==ORANGE?NAVY:WHITE,align:"center"});
    txt(s,a[1].map((t,i)=>({text:t,options:{bullet:true,breakLine:i<a[1].length-1,paraSpaceAfter:5}})),x+0.15,2.0,w-0.3,2.8,{fontSize:12,valign:"top"}); });
}

// MESSAGE
{ const s=mk("dark","오늘 전할 한 가지","","[약 0.75분] 오늘 강의의 결론을 먼저 말합니다. 손님은 이미 온라인에 있다. 사장님이 할 일은 하나, 30일 안에 온라인 채널 한 곳에서 첫 주문을 만드는 것이다. 그리고 가져가실 것은 세 가지.");
  txt(s,[{text:"손님은 이미 온라인에 있습니다.",options:{breakLine:true,color:CREAM}},{text:"사장님이 할 일은 하나,",options:{breakLine:true,color:CREAM}},{text:"30일 안에 첫 온라인 주문을 만드는 것.",options:{color:ORANGE}}],0.5,0.75,9,1.9,{fontSize:28,bold:true,valign:"top"});
  [["1","손님이 어디서 사는지 압니다","유통·소비 환경과 인구 변화"],["2","내 채널 한 곳과 남는 돈을 정합니다","채널 선택, 시작, 계산"],["3","AI 직원을 안전하게 씁니다","시간·비용 절감과 관리 3원칙"]].forEach((a,i)=>{ const x=0.5+i*3.07; box(s,x,3.0,2.86,1.85,DCARD); dot(s,x+0.2,3.2,0.42,ORANGE); txt(s,a[0],x+0.2,3.2,0.42,0.42,{fontSize:15,bold:true,color:NAVY,align:"center"});
    txt(s,a[1],x+0.2,3.75,2.5,0.6,{fontSize:15,bold:true,color:CREAM,valign:"top"}); txt(s,a[2],x+0.2,4.35,2.5,0.45,{fontSize:12,color:MUTD,valign:"top"}); });
  txt(s,"오늘 가져가실 세 가지",0.5,2.65,4,0.3,{fontSize:12,bold:true,color:LTEAL});
}

// AGENDA
{ const s=mk("light","AGENDA · 총 25분","오늘의 이야기는 네 장면입니다","[약 0.5분] 기승전결로 진행합니다. 기: 손님이 옮겨 갔다. 승: 그래서 어디서 어떻게 파나. 전: 그런데 남기기가 어렵다, 그 해법이 AI. 결: 함께, 그리고 30일. 막대 길이가 시간입니다.");
  const c=[["기","손님이 옮겨 갔다",["편해졌는데 통장은?","온라인 일상화","달라진 손님"],5.75,NAVY],["승","그래서 어디서, 어떻게 파나",["채널 네 갈래","채널 고르기","5단계 시작·상품 페이지"],5.25,TEAL],["전","그런데, 남기기가 어렵다",["남는 돈 계산","채널 의존·후기","해법: AI 직원"],7,ORANGE],["결","함께, 그리고 시작",["관계가 차이를 만든다","첫 30일 로드맵","세 문장 정리"],3,DORANGE]];
  c.forEach((a,i)=>{ const x=0.5+i*2.3; box(s,x,1.45,2.15,3.1,WHITE);
    s.addShape(pres.ShapeType.roundRect,{x:x+0.18,y:1.62,w:0.6,h:0.6,rectRadius:0.3,fill:{color:a[4]},line:{type:"none"}}); txt(s,a[0],x+0.18,1.62,0.6,0.6,{fontSize:20,bold:true,color:a[4]==ORANGE?NAVY:WHITE,align:"center"});
    txt(s,a[1],x+0.18,2.35,1.85,0.7,{fontSize:15,bold:true,valign:"top"});
    txt(s,a[2].map((t,j)=>({text:t,options:{bullet:true,breakLine:j<2,paraSpaceAfter:4}})),x+0.18,3.1,1.85,1.05,{fontSize:12,color:MUTL,valign:"top"});
    txt(s,a[3]+"분",x+0.18,4.15,1.85,0.3,{fontSize:13,bold:true,color:DORANGE}); });
  const tot=25,W=9; let x=0.5; [["",2,MUTD],["기",5.75,NAVY],["승",5.25,TEAL],["전",7,ORANGE],["결",3,DORANGE],["Q",2,MUTD]].forEach(g=>{ const w=W*g[1]/tot; s.addShape(pres.ShapeType.rect,{x,y:4.7,w:w-0.03,h:0.22,fill:{color:g[2]},line:{type:"none"}}); txt(s,g[0],x,4.7,w-0.03,0.22,{fontSize:10,bold:true,color:g[2]==ORANGE?NAVY:WHITE,align:"center"}); x+=w; });
}

// 4 QUESTION
{ const s=mk("dark","기 · 질문",null,"[약 0.75분] 연결: 편해졌는데 왜 안 남을까. 먼저 손님이 어디 있는지부터 봅니다. 클릭 대신 위에서 아래로 천천히. 마지막 질문 직전에 3초 멈춘다. 숫자는 말하지 않는다. 공감이 먼저다. ");
  const L=["전화가 생겼습니다. 장사가 편해졌습니다.","인터넷이 생겼습니다. 홍보가 편해졌습니다.","온라인 장터와 배달 앱이 생겼습니다. 판매가 편해졌습니다.","AI가 생겼습니다. 일이 편해졌습니다."];
  L.forEach((t,i)=>{ dot(s,0.6,1.52+i*0.6,0.16,i==3?ORANGE:LTEAL); txt(s,t,0.95,1.4+i*0.6,8.5,0.4,{fontSize:18,color:CREAM}); });
  txt(s,"그런데, 사장님 통장도 편해졌습니까?",0.6,3.95,8.8,0.8,{fontSize:30,bold:true,color:ORANGE});
}
// 5 TIMELINE
{ const s=mk("light","기 · 무대의 이동","장사의 무대는 이렇게 옮겨 왔습니다","[약 1분] 연결: 무대가 가게 앞에서 온라인으로 옮겨 왔습니다. 숫자로 확인합니다. 왼쪽에서 오른쪽으로 한 칸씩, 각 단계에서 손님을 만나는 방식이 바뀐 것만 한 문장. 마지막 AI 칸에서 멈추고 ‘그래서 오늘은 온라인 판매채널과 AI를 같이 봅니다’로 연결.");
  line(s,0.7,1.6,9.3,1.6,TEAL,1.5);
  const d=[["STEP 1","과거의 장사",["입소문","단골","외상장부","상인 간 신뢰"]],["STEP 2","전화·정보화 시대",["전화주문","전단지","전화번호부","카드결제"]],["STEP 3","인터넷·플랫폼 시대",["온라인 검색","배달 앱·마켓","SNS","고객 리뷰"]],["STEP 4","AI 시대",["맞춤형 추천","수요예측","자동화","지능형 공동사업"]]];
  d.forEach((a,i)=>{ const x=0.5+i*2.3; const hot=i==3; dot(s,x+0.1,1.5,0.2,hot?ORANGE:CREAM); s.addShape(pres.ShapeType.ellipse,{x:x+0.1,y:1.5,w:0.2,h:0.2,fill:{color:hot?ORANGE:CREAM},line:{color:hot?ORANGE:TEAL,width:1.5}});
    box(s,x,1.95,2.15,2.85,hot?NAVY:WHITE);
    txt(s,a[0],x+0.2,2.1,1.8,0.3,{fontSize:11,bold:true,color:hot?ORANGE:DORANGE});
    txt(s,a[1],x+0.2,2.4,1.8,0.7,{fontSize:16,bold:true,color:hot?CREAM:NAVY,valign:"top"});
    txt(s,a[2].map((t,j)=>({text:t,options:{bullet:true,breakLine:j<3,paraSpaceAfter:4}})),x+0.2,3.15,1.8,1.5,{fontSize:14,color:hot?CREAM:NAVY,valign:"top"}); });
}
// IMGS
[["demo-14.jpg","[약 1분] 이미지 속 문구 그대로: 코로나19로 온라인 쇼핑·택배 문화 일상화 및 이러닝 88.4% 도입 등 비대면 경제의 영구적 전환. 오프라인 매장 없이 SNS·네이버 스마트스토어 등 온라인 플랫폼을 매장처럼 활용해 임대료 0에 도전하는 자영업자가 늘고 있다. 연결: 손님만 옮긴 게 아니라 손님 자체도 달라졌습니다. (주의: 88.4%의 정확한 모수·기준은 이미지에 없음. 원자료 확인 후 읽거나, 숫자는 짚지 않고 ‘온라인 일상화’만 말한다. 자료: 빅데이터로 준비하는 창업·재창업 자료 발췌)"],["demo-12.jpg","[약 1분] 중위연령 1970년 18.5 → 2020년 43.7 → 2040년 54.4. 부양비율 2000년 청장년 10명이 노인 1명 부양 → 2060년 1명이 1명 부양. 시사점: 시니어 대상 건강 편의식 등 타깃과 아이템 조율. 연결: 1인 가구 쪽도 봅니다. (원자료 출처는 확인 후 구두 고지)"],["demo-13.jpg","[약 1분] 혼인 건수 1996년 43만 건 → 2020년 21만 건. 과거 4인 가구 대량 소비 중심에서 현재 1인 가구 비중 최고치 돌파. 시사점: 대용량 판매 지양, 1인 혼밥·혼술, 소포장, 간편식 위주 기획. 연결: 이 두 숫자가 무엇을 팔아야 하는지 알려 줍니다. (원자료 출처는 확인 후 구두 고지)"]].forEach(a=>{
  const s=pres.addSlide({masterName:"BASE"}); s.background={color:"F3EFE5"}; s._m=MODE.light;
  s.addImage({path:"/home/user/-/deck2/"+a[0],x:0,y:0,w:10,h:5.625,altText:"빅데이터 자료 발췌 슬라이드"});
  s.addNotes(a[1]); });

// 9 SO WHAT
{ const s=mk("light","기 · 새로운 손님","손님이 바뀌었으니, 팔 것도 달라집니다","[약 1분] 연결(기→승): 새 손님이 있는 곳이 온라인이니, 이제 어디서 어떻게 팔지 봅니다. 1인 가구와 시니어는 규모는 크지만 흩어져 있는 고객이다. 흩어진 작은 수요를 한곳에 모으는 도구가 온라인 채널이라는 연결을 짚는다.");
  const c=[["1인 가구가 늘어난다","소용량·1인용 세트, 간편식, 정기배송(구독) 상품 기획"],["고객이 고령화된다","시니어 대상 건강 편의식, 큰 글씨 상세페이지, 쉬운 주문 경로"],["수요가 흩어진다","가게 한 곳의 반경보다 온라인으로 작은 수요를 모은다"]];
  c.forEach((a,i)=>{ const x=0.5+i*3.07; box(s,x,1.45,2.86,2.7,WHITE); dot(s,x+0.25,1.7,0.5,i==2?NAVY:ORANGE); txt(s,String(i+1),x+0.25,1.7,0.5,0.5,{fontSize:18,bold:true,color:i==2?CREAM:NAVY,align:"center"});
    txt(s,a[0],x+0.25,2.4,2.4,0.5,{fontSize:17,bold:true,valign:"top"}); txt(s,a[1],x+0.25,2.95,2.4,1.1,{fontSize:14,color:MUTL,valign:"top"}); });
  box(s,0.5,4.35,9,0.65,NAVY); txt(s,"앞 두 장의 수치는 자료 발췌, 이 장의 제안은 발제자 해석입니다",0.7,4.35,8.6,0.65,{fontSize:14,bold:true,color:CREAM});
}
// 10 CHANNEL MAP
{ const s=mk("light","승 · 채널 지도","온라인에서 파는 길은 네 갈래입니다","[약 1.5분] (승 시작) 연결: 길이 네 갈래이니, 내 상품에 맞는 길부터 고릅니다. 각 채널의 장점과 주의점을 균형 있게. 어느 채널이 정답인지 말하지 않는다. 수수료율·정산 조건은 채널별 최신 약관을 직접 확인하게 안내한다.");
  const c=[["마켓플레이스 입점","예: 쿠팡, 네이버 스마트스토어 등","이미 모인 고객·결제·배송 인프라","수수료·광고비, 경쟁 상품과 즉시 비교"],["배달·O2O 앱","동네 수요를 바로 연결","동네 수요 즉시 확보","중개 수수료·배달비, 리뷰·노출 경쟁"],["SNS·숏폼·라이브","스토리와 팬을 만드는 채널","낮은 초기 비용, 이야기 전달","꾸준한 제작 시간, 노출 규칙 변화"],["자사 채널","자사몰·카카오채널·소식 글","단골 연락처, 재구매, 마진","첫 유입을 직접 만들어야 함"]];
  c.forEach((a,i)=>{ const x=0.5+i*2.3; box(s,x,1.4,2.15,3.45,WHITE);
    txt(s,a[0],x+0.18,1.52,1.85,0.55,{fontSize:15,bold:true,valign:"top"}); txt(s,a[1],x+0.18,2.1,1.85,0.5,{fontSize:12,color:MUTL,valign:"top"});
    txt(s,"강점",x+0.18,2.7,1.8,0.25,{fontSize:11,bold:true,color:TEAL}); txt(s,a[2],x+0.18,2.95,1.85,0.75,{fontSize:13,valign:"top"});
    txt(s,"주의",x+0.18,3.75,1.8,0.25,{fontSize:11,bold:true,color:DORANGE}); txt(s,a[3],x+0.18,4.0,1.85,0.8,{fontSize:13,valign:"top"}); });
  txt(s,"※ 수수료율·정산 조건은 채널마다 다르고 바뀝니다. 최신 약관을 확인하세요",0.5,4.95,9,0.25,{fontSize:11,color:MUTL});
}
// PICK
{ const s=mk("light","승 · 채널 선택","내 상품이 어떻게 발견되는지로 채널을 고릅니다","[약 1분] 연결: 길을 골랐으면 첫 주문까지 다섯 단계입니다. 정답 채널은 없다. 상품이 ‘어떻게 발견되는가’로 시작 채널을 고른다. 한 가지만 고르라면 이 표의 맨 윗줄부터 시작하되, 다음 슬라이드의 순서대로 한 채널씩 시도하라고 안내.");
  const r=[["검색해서 산다","필요할 때 찾아서 비교하고 산다","마켓플레이스 입점"],["동네에서 바로 산다","지금 당장 배달·픽업이 필요하다","배달·O2O 앱"],["보다가 산다","이야기·영상·후기에 끌려 산다","SNS·숏폼·라이브"],["또 산다","믿고 다시 사는 단골 상품","자사 채널(소식 글·메신저)"]];
  r.forEach((a,i)=>{ const y=1.45+i*0.85; box(s,0.5,y,9,0.72,WHITE);
    txt(s,a[0],0.7,y,2.4,0.72,{fontSize:16,bold:true}); txt(s,a[1],3.1,y,3.3,0.72,{fontSize:13,color:MUTL});
    txt(s,"›",6.35,y,0.3,0.72,{fontSize:20,color:ORANGE,align:"center"}); box(s,6.75,y+0.1,2.6,0.52,i==0?ORANGE:NAVY,null,0.26); txt(s,a[2],6.75,y+0.1,2.6,0.52,{fontSize:13,bold:true,color:i==0?NAVY:CREAM,align:"center"}); });
  txt(s,"※ 상품마다 다릅니다. 시작 채널은 ‘고객이 나를 어떻게 발견하는가’로 정합니다",0.5,4.95,9,0.25,{fontSize:11,color:MUTL});
}

// STEPS
{ const s=mk("dark","승 · 시작하기","온라인 판매, 5단계로 시작합니다","[약 1.5분] 연결: 등록할 때 가장 중요한 것은 상품 페이지입니다. 사업자등록·통신판매업 신고 등 요건은 채널과 공식 안내에 따라 다르므로 이 자리에서 단정하지 않는다. 핵심은 순서: 작게 시작해 첫 주문까지 가 본다.");
  const st=[["상품·고객 정하기","누구에게 무엇을 팔까"],["채널 고르기","발견 경로로 1곳 선택"],["등록 준비","판매자 요건은 채널·공식 안내 확인"],["상품 등록","사진·첫 문장·검색어"],["첫 주문 테스트","주문→포장→배송→후기"]];
  line(s,1.0,2.25,9.0,2.25,MUTD,1.25);
  st.forEach((a,i)=>{ const x=0.5+i*1.85; dot(s,x+0.55,1.95,0.6,i==4?ORANGE:LTEAL); txt(s,String(i+1),x+0.55,1.95,0.6,0.6,{fontSize:20,bold:true,color:NAVY,align:"center"});
    box(s,x,2.8,1.7,1.9,DCARD); txt(s,a[0],x+0.15,2.9,1.4,0.7,{fontSize:15,bold:true,color:CREAM,valign:"top"}); txt(s,a[1],x+0.15,3.65,1.45,1.0,{fontSize:12,color:MUTD,valign:"top"}); });
}

// 12 PRODUCT PAGE
{ const s=mk("light","승 · 상품 페이지","상품 페이지는 24시간 영업사원입니다","[약 1.25분] 연결(승→전): 이제 팔 수 있습니다. 그런데 팔기만 해서는 남지 않습니다. 체크리스트 여섯 개 중 세 개만 짚는다: 첫 문장, 검색어, 후기 답변. 과장 표현은 신뢰를 잃는 지름길이라고 한 마디.");
  const k=[["대표 이미지","첫 1초에 무엇을 파는지 보이게"],["첫 문장","누구에게, 무엇을, 왜"],["검색어","고객이 실제로 쓰는 말로"],["후기·문의 답변","빠르고 정중하게, 사실대로"],["배송·교환 안내","불안을 먼저 없애기"],["사실 표현","과장 없이 확인한 내용만"]];
  k.forEach((a,i)=>{ const c=i%2,r=Math.floor(i/2); const x=0.5+c*3.0,y=1.45+r*1.1; box(s,x,y,2.85,0.95,WHITE);
    dot(s,x+0.18,y+0.3,0.34,TEAL); txt(s,"✓",x+0.18,y+0.3,0.34,0.34,{fontSize:13,bold:true,color:WHITE,align:"center"});
    txt(s,[{text:a[0],options:{bold:true,fontSize:14,breakLine:true}},{text:a[1],options:{fontSize:12,color:MUTL}}],x+0.65,y,2.1,0.95,{}); });
  box(s,6.7,1.45,2.8,3.15,NAVY); txt(s,[{text:"AI와 함께",options:{bold:true,fontSize:16,color:ORANGE,breakLine:true}},{text:" ",options:{fontSize:6,breakLine:true}},{text:"문구 초안 3가지를 받고,",options:{breakLine:true}},{text:"내가 고르고 고칩니다.",options:{breakLine:true}},{text:" ",options:{fontSize:6,breakLine:true}},{text:"최종 문장의 책임은 나에게 있습니다.",options:{color:MUTD,fontSize:12}}],6.95,1.6,2.35,2.9,{fontSize:14,color:CREAM,valign:"middle"});
}
// 13 PROFIT
{ const s=mk("dark","전 · 남는 돈","팔기는 쉬워졌지만, 남기기는 어렵습니다","[약 1.5분] (전 시작, 반전) 연결: 남는 돈을 계산하면 한 채널에 기대는 위험도 보입니다. 숫자를 약속하지 않는다. 빈칸 6개를 직접 채우게 하는 것이 목적이다. 채널을 고를 때 매출이 아니라 남는 돈으로 비교하라고 말한다. 수수료율은 채널별 최신 약관 기준.");
  const it=["판매가","원가","채널 수수료","광고비","포장·배송비","남는 돈"], op=["−","−","−","−","="];
  it.forEach((t,i)=>{ const x=0.5+i*1.55; const last=i==5; box(s,x,1.9,1.3,1.1,last?ORANGE:DCARD,last?null:LTEAL);
    txt(s,"[ ]",x,1.95,1.3,0.4,{fontSize:16,color:last?NAVY:LTEAL,align:"center"}); txt(s,t,x,2.4,1.3,0.5,{fontSize:13,bold:true,color:last?NAVY:CREAM,align:"center"});
    if(i<5) txt(s,op[i],x+1.3,1.9,0.25,1.1,{fontSize:20,bold:true,color:ORANGE,align:"center"}); });
  txt(s,"남는 돈이 0보다 큰지 확인한 뒤에 채널을 고릅니다",0.5,3.4,9,0.5,{fontSize:20,bold:true,color:ORANGE});
  txt(s,"수수료율·정산 조건은 채널별 최신 약관을 직접 확인하세요. 오늘은 숫자가 아니라 계산 순서를 가져가시면 됩니다.",0.5,4.05,9,0.7,{fontSize:14,color:MUTD,valign:"top"});
}
// 11 CHANNEL MIX
{ const s=mk("dark","전 · 채널 의존","한 채널에 기대면, 함께 흔들립니다","[약 1분] 연결: 채널이 달라도 신뢰를 쌓는 곳은 후기입니다. 세 단계: 발견은 SNS, 구매는 마켓·앱, 재구매는 내 채널. 한 채널에만 의존하면 정책·수수료·노출 방식이 바뀔 때 함께 흔들린다는 점을 중립적으로 전달한다.");
  const f=[["발견","SNS·숏폼·검색","고객이 나를 처음 만나는 곳",LTEAL],["구매","마켓·배달 앱","결제·배송이 준비된 곳",ORANGE],["재구매","자사 채널·단골","연락처와 후기가 쌓이는 곳",CREAM]];
  f.forEach((a,i)=>{ const x=0.5+i*3.07; box(s,x,1.45,2.7,2.3,DCARD,a[3]);
    txt(s,"0"+(i+1),x+0.25,1.6,1,0.5,{fontSize:24,bold:true,color:a[3]}); txt(s,a[0],x+0.25,2.15,2.2,0.4,{fontSize:20,bold:true,color:CREAM});
    txt(s,a[1],x+0.25,2.6,2.2,0.4,{fontSize:15,bold:true,color:a[3]}); txt(s,a[2],x+0.25,3.0,2.25,0.6,{fontSize:13,color:MUTD,valign:"top"});
    if(i<2) txt(s,"›",x+2.7,2.3,0.37,0.6,{fontSize:28,color:ORANGE,align:"center"}); });
  box(s,0.5,4.05,9,0.8,TEAL); txt(s,"한 채널에만 의존하면, 정책·수수료·노출 방식이 바뀔 때 함께 흔들립니다",0.7,4.05,8.6,0.8,{fontSize:16,bold:true,color:WHITE});
}
// REVIEW
{ const s=mk("light","전 · 후기","후기 한 줄이 다음 손님을 부릅니다","[약 1분] 연결: 남기려면 시간과 비용을 줄여야 합니다. 그 해법이 AI 직원입니다. 온라인에서는 후기와 문의 답변이 가게의 얼굴이다. 불만 후기는 지우려 하지 말고 4단계로 답한다. 후기 조작·대가성 후기는 신뢰와 규정 모두 위험하다고 짧게 경고.");
  txt(s,"불만 후기 답글 4단계",0.5,1.35,5,0.35,{fontSize:15,bold:true,color:DORANGE});
  ["사과","사실 확인","해결 제안","다시 올 이유"].forEach((t,i)=>{ const x=0.5+i*2.3; box(s,x,1.8,2.1,1.1,WHITE); dot(s,x+0.18,2.0,0.4,i==3?ORANGE:TEAL); txt(s,String(i+1),x+0.18,2.0,0.4,0.4,{fontSize:14,bold:true,color:i==3?NAVY:WHITE,align:"center"}); txt(s,t,x+0.7,1.8,1.3,1.1,{fontSize:15,bold:true});
    if(i<3) txt(s,"›",x+2.1,1.8,0.2,1.1,{fontSize:18,color:ORANGE,align:"center"}); });
  box(s,0.5,3.2,4.4,1.65,NAVY); txt(s,[{text:"이렇게 합니다",options:{bold:true,color:ORANGE,fontSize:14,breakLine:true}},{text:"빠르게, 정중하게, 사실대로",options:{fontSize:16,bold:true,color:CREAM,breakLine:true}},{text:"AI로 초안을 받고 내가 고칩니다",options:{fontSize:13,color:MUTD}}],0.75,3.2,3.9,1.65,{});
  box(s,5.1,3.2,4.4,1.65,WHITE,DORANGE); txt(s,[{text:"하지 않습니다",options:{bold:true,color:DORANGE,fontSize:14,breakLine:true}},{text:"후기 지우기·가짜 후기·대가성 후기 요청",options:{fontSize:14,bold:true,breakLine:true}},{text:"신뢰와 규정 모두 위험합니다",options:{fontSize:13,color:MUTL}}],5.35,3.2,3.9,1.65,{});
}

// 14 AI STAFF
{ const s=mk("light","전 · AI 직원","시간과 비용은 AI 직원으로 줄입니다","[약 1분] 연결: 직원이 생겼으니 말 거는 법을 봅니다. 오해부터 푼다: AI 직원은 로봇이 아니라 채팅창입니다. 네 가지 역할로 나눠 설명하면 기억에 남는다. 책임은 나에게 있다는 마지막 문장을 강조.");
  box(s,4.1,1.35,1.8,0.45,ORANGE,null,0.22); txt(s,"사장님",4.1,1.35,1.8,0.45,{fontSize:14,bold:true,color:NAVY,align:"center"});
  const st=[["STAFF 01","응대 담당","리뷰 답글과 문의 답변 초안"],["STAFF 02","홍보 담당","상품 문구, SNS 글, 포스터 초안"],["STAFF 03","재고 담당","날씨·요일을 보고 준비량 참고"],["STAFF 04","장부 담당","매출 메모 정리, 서류 양식 초안"]];
  line(s,5.0,1.8,5.0,2.05,TEAL,1.5);
  st.forEach((a,i)=>{ const x=0.5+i*2.3; box(s,x,2.1,2.15,2.2,NAVY); txt(s,a[0],x+0.2,2.25,1.8,0.3,{fontSize:11,bold:true,color:ORANGE});
    txt(s,a[1],x+0.2,2.6,1.8,0.45,{fontSize:17,bold:true,color:CREAM}); txt(s,a[2],x+0.2,3.1,1.8,1.1,{fontSize:13,color:MUTD,valign:"top"}); });
  txt(s,"월급은 없지만, 검수는 사장님의 몫입니다",0.5,4.5,9,0.4,{fontSize:16,bold:true,color:TEAL,align:"center"});
}
// 15 PROMPT
{ const s=mk("dark","전 · AI 활용","AI에게는 이렇게 말을 겁니다","[약 1.5분] 연결: 쓰는 법을 알았으니 안전하게 쓰는 원칙을 봅니다. 좋은 질문 공식은 세 가지: 가게, 결과, 형식. 왼쪽은 예시 화면이며 실제 답변은 매번 다릅니다. 대괄호는 AI가 모르는 사실이라 사장이 채운다.");
  txt(s,"사장님",0.5,1.3,3,0.25,{fontSize:11,bold:true,color:ORANGE,align:"right"});
  box(s,0.5,1.55,5.4,1.15,ORANGE,null,0.12); txt(s,"수제 쿠키 가게야. 손님은 20대 직장인 1인 가구야. 상품 설명 첫 문장을 3가지, 과장 표현 없이 써줘.",0.7,1.55,5.0,1.15,{fontSize:14,color:NAVY});
  txt(s,"AI 직원 · 예시 화면",0.5,2.85,3,0.25,{fontSize:11,bold:true,color:LTEAL});
  box(s,0.5,3.1,5.4,1.75,DCARD,LTEAL,0.12); txt(s,[{text:"1. 퇴근길, 혼자 먹기 딱 좋은 한 봉지 쿠키입니다.",options:{breakLine:true}},{text:"2. 소포장이라 질리기 전에 다 드실 수 있어요.",options:{breakLine:true}},{text:"3. [원재료·보관 방법]은 상품 정보를 확인해 주세요.",options:{}}],0.7,3.1,5.0,1.75,{fontSize:13,color:CREAM});
  [["1","내 가게를 알려준다","업종, 손님층, 말투"],["2","원하는 결과를 말한다","상품 문구, 답글, 공지"],["3","분량과 형식을 정한다","3가지 안, 과장 없이"]].forEach((a,i)=>{ const y=1.55+i*1.1; box(s,6.2,y,3.3,0.95,DCARD); dot(s,6.35,y+0.27,0.4,ORANGE); txt(s,a[0],6.35,y+0.27,0.4,0.4,{fontSize:14,bold:true,color:NAVY,align:"center"}); txt(s,[{text:a[1],options:{bold:true,fontSize:14,breakLine:true}},{text:a[2],options:{fontSize:12,color:MUTD}}],6.9,y,2.5,0.95,{color:CREAM}); });
}
// 16 THREE RULES
{ const s=mk("light","전 · AI 주의","AI 직원 관리 3원칙","[약 1분] 연결(전→결): 도구는 누구나 같습니다. 차이는 어디서 날까요? 이 장을 빼고 싶은 유혹이 있지만 빼지 않는다. AI를 처음 쓰는 사람이 가장 크게 다치는 곳이다. 마무리 한 마디: AI 직원은 월급이 없는 대신 서명도 못 합니다.");
  [["초안은 AI가, 결정과 책임은 내가","AI는 그럴듯하게 틀릴 수 있습니다. 가격·성분·효능 표현은 직접 확인"],["개인정보와 결제정보는 넣지 않는다","카드번호·주민번호·고객 연락처는 입력하지 않기"],["세금·법규·광고 표현은 공식 안내로 마무리","AI 답변은 출발점, 신고와 계약은 세무사와 공식 안내로 확인"]].forEach((a,i)=>{ const y=1.45+i*1.15; box(s,0.5,y,9,1.0,NAVY);
    txt(s,String(i+1),0.75,y,0.6,1.0,{fontSize:30,bold:true,color:ORANGE}); txt(s,[{text:a[0],options:{bold:true,fontSize:17,breakLine:true,color:CREAM}},{text:a[1],options:{fontSize:13,color:MUTD}}],1.5,y,7.8,1.0,{}); });
}
// 17 EDGE
{ const s=mk("light","결 · 관계","같은 AI를 써도, 차이는 관계에서 납니다","[약 1분] (결 시작) 연결: 관계가 차이를 만든다면, 오늘부터 무엇을 할까요? 왼쪽은 누구나(대기업도) 쓰는 능력, 오른쪽은 시간이 걸려야 쌓이는 자산. AI를 폄하하려는 것이 아니라 ‘내 시간을 무엇에 쓸지’를 정하자는 것이다. 청년 창업자에게는 동문·동기·팀이 첫 관계 자산이다.");
  box(s,0.5,1.4,4.3,2.8,"E9E1CE"); txt(s,"누구나 같은 도구로 가능",0.75,1.5,3.8,0.4,{fontSize:13,bold:true,color:MUTL});
  txt(s,["문구와 문서 작성","가격·재고 계산","24시간 자동 응대","맞춤형 추천"].map((t,i)=>({text:t,options:{bullet:true,breakLine:i<3,paraSpaceAfter:8}})),0.75,2.0,3.8,2.1,{fontSize:16,valign:"top"});
  box(s,5.2,1.4,4.3,2.8,NAVY); txt(s,"복제하기 어려운 것",5.45,1.5,3.8,0.4,{fontSize:13,bold:true,color:ORANGE});
  txt(s,["얼굴을 아는 단골","나만의 이야기와 후기","어려울 때 돕는 사람들","함께하는 이웃 상인·상인회"].map((t,i)=>({text:t,options:{bullet:true,breakLine:i<3,paraSpaceAfter:8}})),5.45,2.0,3.8,2.1,{fontSize:16,color:CREAM,valign:"top"});
  txt(s,"첫 연합은 이웃 가게부터: 공동구매·공동홍보·함께하는 이벤트",0.5,4.45,9,0.5,{fontSize:17,bold:true,color:DORANGE,align:"center"});
}
// ROADMAP
{ const s=mk("light","결 · 30일","오늘부터 30일, 첫 주문까지","[약 1.5분] 연결: 그래서 오늘부터 30일입니다. 완벽주의를 버리고 매주 하나씩. 청중에게 이번 주 할 일 하나만 고르게 한다. 매출이나 효과는 약속하지 않는다.");
  const w=[["1주차","조사와 정리","채널 3곳 비교, 내 상품·고객 한 문장"],["2주차","등록과 페이지","채널 1곳에 상품 등록, 문구 AI 초안"],["3주차","첫 판매","첫 주문 테스트, SNS 첫 게시"],["4주차","후기와 재정비","후기·문의 정리, 남는 돈 재계산"]];
  w.forEach((a,i)=>{ const x=0.5+i*2.3,last=i==3; box(s,x,1.45,2.15,2.7,last?ORANGE:WHITE);
    txt(s,a[0],x+0.2,1.6,1.8,0.3,{fontSize:12,bold:true,color:last?NAVY:DORANGE}); txt(s,a[1],x+0.2,1.95,1.8,0.45,{fontSize:17,bold:true,color:NAVY}); txt(s,a[2],x+0.2,2.55,1.8,1.5,{fontSize:13,color:last?NAVY:MUTL,valign:"top"}); });
  box(s,0.5,4.35,9,0.6,NAVY); txt(s,"완벽한 계획보다, 이번 주 하나",0.7,4.35,8.6,0.6,{fontSize:16,bold:true,color:CREAM});
}

// THREE SENTENCES
{ const s=mk("dark","결 · 정리","세 문장으로 정리합니다","[약 0.5분] 세 문장을 천천히 읽습니다. 처음에 약속한 한 가지로 돌아옵니다: 30일 안에 첫 온라인 주문. 넘기기 전 2초 정지.");
  [["손님","이미 온라인에 있습니다.",ORANGE],["시작","한 채널에서, 30일 안에 첫 주문을 만듭니다.",LTEAL],["AI","직원처럼 쓰되, 책임과 관계는 사장님의 몫입니다.",CREAM]].forEach((a,i)=>{ const y=1.6+i*1.1; box(s,0.6,y+0.1,1.5,0.6,a[2],null,0.3); txt(s,a[0],0.6,y+0.1,1.5,0.6,{fontSize:18,bold:true,color:NAVY,align:"center"}); txt(s,a[1],2.4,y,7.1,0.8,{fontSize:22,bold:true,color:CREAM}); });
}

// 21 THANKS
{ const s=pres.addSlide({masterName:"BASE"}); s.background={color:ORANGE}; s._m=MODE.light;
  txt(s,[{text:"혼자 장사하더라도,",options:{breakLine:true}},{text:"혼자 살아남으려 하지 마라."}],0.6,1.0,8.8,1.7,{fontSize:36,bold:true,color:NAVY,valign:"top"});
  txt(s,"감사합니다 · 질의응답",0.6,3.1,8,0.5,{fontSize:22,bold:true,color:NAVY});
  s.addNotes("[23:30–25:00] 마지막 문장을 읽고 3초 정지 후 감사합니다. 질의응답 약 2분. 예상 질문: 어느 채널부터 시작해야 하나요? → 정답은 없고 DAY 1로 직접 비교. 수수료는 얼마인가요? → 채널별 최신 약관 확인. AI가 틀리면? → 3원칙의 1번.");
}
(async()=>{ await pres.writeFile({fileName:"/home/user/-/deck2/ai-sosanggongin-channel-v5.pptx"}); await applyTheme("/home/user/-/deck2/ai-sosanggongin-channel-v5.pptx",THEME); console.log("ok"); })();
