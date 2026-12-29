# 온톨로지 진단 프로그램

파일과 자연어를 **하나의 내부 그래프로 정규화**한 뒤, **결정론적 규칙**으로 (A) 품질, (B) 구조, (C) 도입 준비도를 진단해 HTML/JSON/Markdown 보고서를 만듭니다.

```bash
npm install
node bin/diagnose.js samples/flawed.ttl samples/ncs.csv samples/notes.txt --survey samples/survey.json --out out/demo
node bin/diagnose.js --text "고양이는 동물의 일종이다. 자동차는 엔진, 바퀴로 구성된다."
node bin/diagnose.js --survey-template > survey.json     # 조직 설문 양식
node bin/diagnose.js --list-rules
npm test
```

## 입력

| 종류 | 형식 |
|---|---|
| 온톨로지 | `.ttl .nt .n3` `.owl .rdf` `.json/.jsonld`(트리, nodes/edges, @graph) |
| 표 | `.csv .tsv .xlsx`(전 시트). 목록형(id/label/parent/정의), 삼중항(주어/관계/목적어), **NCS식 대·중·소·세분류 경로형**(병합 셀 이어받기) 자동 판별 |
| 문서 | `.txt .md .docx .pptx .hwpx .pdf`(pdftotext 필요). 제목/목록 들여쓰기는 계층으로 해석 |
| 자연어 | `--text`, `--stdin` |
| 미지원 | `.xls .hwp .doc .ppt` — 변환 안내 메시지를 출력하고 나머지 파일은 계속 진단 |

## 설계 원칙 (알려진 한계 포함)

1. **판정은 규칙, 추출만 휴리스틱.** LLM을 쓰지 않아 같은 입력은 항상 같은 결과입니다.
2. **자연어는 추정치.** 정해진 문형(`A는 B의 일종이다`, `A는 B, C로 구성된다`, `A와 B는 동의어이다`, `A란 …를 말한다`, `A is a kind of B` 등)과 들여쓴 개요만 읽습니다. 못 읽은 문장 수는 R18로 보고하고, 자연어 유래 항목은 `NL 추정` 표시 + error→warn 강등됩니다. 추출된 모든 사실은 증거 문장과 함께 보고서에서 검증할 수 있습니다.
3. **준비도(C)의 조직 항목은 데이터로 알 수 없습니다.** 설문(`--survey`)이 없으면 점수에서 제외하고 그 사실을 보고서에 명시합니다.
4. OWL 제약(Restriction)·추론(reasoner)은 범위 밖입니다. 논리적 모순의 완전한 검증이 필요하면 HermiT/ELK 등을 병행하세요.
5. 규칙 임계값/가중치/비활성은 `--config`로 조정합니다 (`src/config.js` 참조).

## 규칙

`node bin/diagnose.js --list-rules` 참조. R01–R07 논리·무결성, R08–R17 구조·표준화, R18 자연어 신뢰, R19 규모.

## 구조

`입력 어댑터(src/adapters)` → `Graph(src/model.js)` → `규칙(src/rules.js)` → `준비도(src/readiness.js)` → `보고서(src/report.js)`

---

## 영역별 진단 도구 (경영: 인사·재무·마케팅 / 기술: 생산·품질)

영역마다 "무엇을 진단하는가"가 달라서 도구를 나눴습니다. 공통 원칙: **결과는 확정이 아니라 근거와 검증 방법이 붙은 가설**입니다.

| 도구 | 대상 | 방식 |
|---|---|---|
| `bin/gap.js` | 인사·마케팅·생산·품질의 제도/문서 | 기준 모델(요건 목록)과 문서를 대조: 키워드 언급, 표 열 작성률, 합계(배점 100 등) |
| `bin/finance.js` | 재무제표 | 계정 정규화 → 무결성 검증(대차·단위) → 비율 계산 → 업종·규모별 기준표 비교 |
| `bin/quality.js` | 불량 기록 | 공정·설비·작업자·협력사·기간별 불량률의 통계적 집중 탐지(다중비교 보정, 교락 점검) |
| `bin/valuation.js` | 기업가치·특허 | 사용자 가정 기반 자산·수익·시장 접근 + 특허 로열티 면제법, 범위·민감도·가정 등록부 |

```bash
node bin/gap.js samples/gap/company-eval.csv samples/gap/company-policy.txt
node bin/finance.js samples/finance/company.csv --benchmark samples/finance/benchmark.EXAMPLE-NOT-REAL.csv
node bin/quality.js samples/quality/defects.csv
```

### 사용 전 반드시 알아야 할 것
- **기준 모델(`reference/standard-model.draft.json`)은 구조를 보이기 위한 초안**입니다. 귀사의 표준 모델(json/csv/xlsx)로 교체하세요. 탐지어 미검출은 "없다"가 아니라 "문서에서 확인하지 못했다"입니다.
- **기준표는 이 프로그램이 제공하지 않습니다.** `samples/finance/benchmark.EXAMPLE-NOT-REAL.csv`의 값은 실제 통계가 아닌 예시이며, 사용하면 보고서가 경고합니다. 한국은행 등 공식 자료의 값을 `업종, 규모, 지표, 평균, 기준연도, 출처` 열로 옮겨 넣으세요. 공식 산식과 이 프로그램의 산식이 다르면 비교가 틀립니다(보고서에 산식과 계산 기준을 표시).
- **재무 결과는 공식 평가·감정이 아닙니다.** 외부 제출용이면 제출처 요건에 따라 자격 있는 기관의 확인이 필요한지 먼저 확인하세요. 재무제표는 엑셀/CSV만 지원합니다(PDF 표 추출은 오류 위험이 커 제외).
- **불량 분석의 "불량률"은 과거 기록의 비율**이며 미래 확률의 예측이 아닙니다. 생산수량(분모) 없는 불량 건수로는 분석하지 않습니다. 구분 열끼리 겹치면(특정 작업자가 한 설비만 담당) 원인을 분리할 수 없다고 경고합니다.
- **기업가치 재평가(`bin/valuation.js`)는 정답 산출기가 아니라 가정 기반 범위 계산기입니다.** 할인율·로열티율 등 **기본값을 일절 제공하지 않으며**, 비면 그 섹션을 계산하지 않고 필요한 입력을 알려 줍니다. 결과는 비관/기준/낙관 범위이고, 모든 가정은 `{"value","source","evidence"}`로 출처·근거를 적게 하며 출처 없는 가정은 보고서에 따로 집계됩니다.
  - 접근법: 자산(장부 순자산 + 공정가치 조정 + 특허 재평가), 수익(DCF), 시장(멀티플), 특허(로열티 면제법).
  - **이중 계상 방지:** 수익·시장접근의 기업가치에는 특허가 이미 포함되어 있어 더하지 않습니다. 특허는 자산접근에서만 "공정가치 − 장부가"로 반영하고, 특허 합계가 DCF 기업가치의 50%를 넘으면 경고, 100%를 넘으면 오류급 가설을 냅니다.
  - 계산하지 않는 것: 비교 기업 배수·할인율의 자동 산정, 기업 매출 예측, 특허의 법적 유효성·침해 가능성(변리사 검토 필요), 세무상 평가. `unit`이 재무제표 단위와 다르면 중단합니다.
  - **외부 제출용이면 자격 있는 평가기관의 확인이 필요한지 먼저 확인하세요.** 이 결과는 공식 평가가 아닙니다.

```bash
node bin/valuation.js --template > assumptions.json     # 입력 양식 (숫자 기본값 없음)
node bin/valuation.js assumptions.json --statements 재무제표.xlsx
node bin/valuation.js samples/valuation/assumptions.EXAMPLE-NOT-REAL.json --statements samples/finance/company.csv   # 예시 값(실제 아님)
```

- 아직 없는 것: 마케팅 영역의 지표 비교, 불량 유형별 분석, 공정 흐름(병목) 관계도.

### 관계도 (HTML 보고서에 포함, 외부 라이브러리 없는 SVG)
- **온톨로지 관계도** (`diagnose.js` 보고서): 상위(실선 화살표)·부분(긴 점선)·인스턴스(짧은 점선)·동의(초록)·배타(빨강 점선) 관계를 계층으로 배치하고, 진단에서 걸린 노드를 오류(빨강)·경고(주황)·참고(회색)로 칠합니다. 자연어에서 추출한 노드는 점선 테두리입니다. 노드가 120개를 넘으면 오류·경고 관련 노드와 그 이웃만 그립니다. 마우스를 올리면 정의와 이슈가 보입니다.
- **불량 관계도** (`quality.js` 보고서의 `.html`): 공정·설비·작업자를 열로 놓고 값끼리 선으로 잇습니다. 선 굵기=함께 생산한 양, 선 색=그 조합의 불량률(전체 평균 대비), 노드 색=통계적으로 유의하게 높음/낮음, 점선=표본 부족 또는 다른 요인에 딸려 높아 보임. 한 값이 다른 열의 한 값과만 굵게 이어지면 두 요인을 분리할 수 없다는 뜻입니다.
- 이 그림은 **상관을 보여줄 뿐 원인 관계도가 아닙니다.** 공정 흐름(어느 공정에서 병목이 생기는가)을 그리려면 로트가 공정을 통과한 순서와 시간 기록이 필요하며 아직 지원하지 않습니다.
