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
