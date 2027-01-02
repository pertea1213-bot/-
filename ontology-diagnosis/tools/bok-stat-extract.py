#!/usr/bin/env python3
"""한국은행 '기업경영분석 통계편'(책자형 PDF)에서 업종·규모별 경영분석지표를 표 형태로 옮긴다.
사용: pdftotext -layout 통계편.pdf out.txt && python3 bok-stat-extract.py out.txt 출력.csv [기준연도]
값은 표의 숫자를 그대로 옮긴다(계산·보정 없음). 코드 번호로 지표를 찾으므로 표 배치가 바뀌면 검증이 필요하다."""
import re, sys, csv
CODES = {501:'총자산증가율',506:'매출액증가율',701:'자기자본비율',702:'유동비율',703:'당좌비율',704:'현금비율',706:'비유동장기적합률',707:'부채비율',710:'차입금의존도',
         602:'총자산순이익률',606:'자기자본순이익률',610:'매출액순이익률',611:'매출액영업이익률',629:'이자보상비율',801:'총자산회전율',807:'재고자산회전율',809:'매출채권회전율',810:'매입채무회전율'}
NUM = r'(-?[\d,]*\.?\d+|\*|-)'
ROW = re.compile(r'(?<![\d.,])(\d{3})(?![\d,])\s+([가-힣A-Za-z][가-힣A-Za-z ()∙·/]*?)\s+' + NUM + r'\s+' + NUM + r'\s+' + NUM + r'(?=\s|$)')
SIZE = {'종합':'종합','대기업':'대기업','중견기업':'중견기업','중소기업':'중소기업'}
def main(src, out, year='2023'):
    pages = open(src, encoding='utf8').read().split('\f')
    rows, seen = [], set()
    for pno, p in enumerate(pages, 1):
        head = [l for l in p.split('\n') if l.strip()][:5]
        title = next((re.search(r'((?:[A-Z]\d[\d,\-]*|ALL))\.?\s+([^\s|].*?)\s{3,}', l) for l in head if re.search(r'^\s*(?:[A-Z]\d[\d,\-]*|ALL)\.?\s+\S', l)), None)
        if not title: continue
        code = title.group(1); name = re.sub(r'\s+', ' ', title.group(2)).strip()
        txt = ' '.join(head)
        size = next((v for k, v in SIZE.items() if re.search(r'\(\s*' + r'\s*'.join(k) + r'\s*\)', txt)), None)
        size = size or '종합'
        key = (code, size)
        if key in seen: continue
        vals = {}
        for line in p.split('\n'):
            for m in ROW.finditer(line):
                c = int(m.group(1))
                if c in CODES and c not in vals and re.sub(r'\s', '', m.group(2)) and m.group(5) not in ('*', '-'):
                    vals[c] = m.group(5).replace(',', '')
        if len(vals) < 10: continue
        seen.add(key)
        for c, v in vals.items():
            src = f'한국은행 {year}년 기업경영분석 통계편 PDF {pno}쪽(평균=업종 집계 비율)'
            rows.append([f'{code} {name}', size, CODES[c], v, '', year, src, ''])
            if c == 629:  # 단위만 바꾼 행: 표의 이자보상비율(%) ÷ 100 = 이자보상배율(배)
                rows.append([f'{code} {name}', size, '이자보상배율', round(float(v) / 100, 4), '', year, src, '이자보상비율(%)÷100'])
    with open(out, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f); w.writerow(['업종','규모','지표','평균','중앙값','기준연도','출처','산식']); w.writerows(rows)
    print(len(seen), '개 업종·규모 표,', len(rows), '행 →', out)
if __name__ == '__main__': main(sys.argv[1], sys.argv[2], *(sys.argv[3:4]))
