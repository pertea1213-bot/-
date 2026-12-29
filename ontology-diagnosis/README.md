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
- **기업가치 재평가(무형자산·특허)는 아직 없습니다.** 입력 가정(로열티율, 잔존 수명, 할인율 등)이 결과를 좌우하고 DCF와 특허 가치를 더하면 이중 계상이 되므로, 가정 입력표 → 범위·민감도 출력 구조로 별도 설계가 필요합니다.
