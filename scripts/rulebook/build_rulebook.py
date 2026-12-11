"""
룰북 PDF를 섹션(목차 번호) 단위 JSON으로 만든다. 

  python3 scripts/rulebook/build_rulebook.py <rulebook.pdf> <en|ko> <out.json> [그림 폴더]

예: ... ko src/data/rulebook/ko.json public/rulebook/ko

필요: pip install pdfminer.six pypdfium2 pillow
결과: src/data/rulebook/<lang>.json (앱은 검색할 때만 이 파일을 불러온다)
- 다단 레이아웃이라 pdfminer의 텍스트 박스를 단(x 위치)별로 모아 위→아래로 읽는다.
- 제목 글자 크기(본문보다 큼)이면서 "8.9.4 ..." 꼴인 줄을 섹션 시작으로 본다. 목차 순서보다 앞선 번호(표·여백에
  다시 나오는 번호)는 무시한다.
- 11장(키워드 용어집)은 항목마다 따로 나눈다(번호는 "11").
- 본문: 문단은 빈 줄, 소제목은 "### ", 글머리표는 "• ", 여백 글(디자이너 노트 등)·그림 설명은 "> ", 그림은 "![](파일명)"으로 남긴다.
"""
import json
import re
import sys
from pdfminer.high_level import extract_pages
from pdfminer.layout import LAParams, LTChar, LTFigure, LTImage, LTTextBox, LTTextLine

SECTION_RE = re.compile(r"^(\d+(?:\.\d+)+)\s+(\S.*)$")
CHAPTER_RE = {"en": re.compile(r"^PART (\d+):\s*(.*)$"), "ko": re.compile(r"^(\d+)장:\s*(.*)$")}
SKIP_RE = re.compile(r"^(BACK TO TABLE OF CONTENTS|목차로 돌아가기)$|©")
GLOSSARY = "11"
# 여백 글·그림 설명에만 쓰는 글꼴 (한국어판 가는 글꼴, 영문판 기울임·초압축)
NOTE_FONTS = ("NotoSansKR-Thin", "NotoSans-ExtraCondensed", "NotoSans-CondensedItalic")
# 여백 글 머리말. 여기서 새 글상자(> 문단)를 시작한다
NOTE_LABEL_RE = re.compile(r"^(디자이너 노트|아바투르의 조언|참고|핵심 규칙|DESIGNER[’']S NOTE|Abathur[’']s TIP|NOTE|IMPORTANT)\b\s*:?")
FIRST_BODY_PAGE = 7
BODY_MAX = 9.4      # 본문 글자 크기 상한
SECTION_MIN = 9.8   # 섹션·소제목 글자 크기 하한


def first_char(line):
    for c in line:
        if isinstance(c, LTChar) and c.get_text().strip():
            return c.fontname.split("+")[-1], round(c.size, 1)
    return "", 0.0


FIG_MIN_W = 150
FIG_MIN_H = 70


def page_images(layout):
    """쪽 안의 래스터 그림(LTImage)을 모두 찾는다. 그림은 보통 LTFigure 안에 들어 있다"""
    for item in layout:
        if isinstance(item, LTImage):
            yield item
        elif isinstance(item, LTFigure):
            yield from page_images(item)


def page_lines(path):
    params = LAParams(line_margin=0.6, boxes_flow=None)
    for pi, page in enumerate(extract_pages(path, laparams=params)):
        pno = pi + 1
        W, H = page.width, page.height
        boxes = [
            b for b in page
            if isinstance(b, LTTextBox) and b.x0 >= 0 and b.x1 <= W + 1
            and b.y0 >= 0 and b.y1 <= H + 1 and b.get_text().strip()
        ]
        figs = [f for f in page_images(page) if f.width >= FIG_MIN_W and f.height >= FIG_MIN_H
                and f.x0 >= -5 and f.x1 <= W + 5 and f.y0 >= -5 and f.y1 <= H + 5]
        normal = [b for b in boxes if b.width <= 300]
        wide = [b for b in boxes if b.width > 300]
        cols = []
        for x in sorted(set(round(b.x0) for b in normal)):
            if cols and x - cols[-1][-1] < 40:
                cols[-1].append(x)
            else:
                cols.append([x])

        def col(b):
            for i, c in enumerate(cols):
                if c[0] - 1 <= round(b.x0) <= c[-1] + 1:
                    return i
            if not cols:
                return 0
            # 그림은 글 단과 x가 조금 어긋나므로 가장 가까운 단으로
            return min(range(len(cols)), key=lambda i: abs(cols[i][0] - b.x0))

        normal += [f for f in figs if f.width <= 300]
        wide += [f for f in figs if f.width > 300]
        ordered = sorted(normal, key=lambda b: (col(b), H - b.y1)) + sorted(wide, key=lambda b: H - b.y1)
        for bi, b in enumerate(ordered):
            if not isinstance(b, LTTextBox):
                yield {"page": pno, "box": bi, "note": False, "col": col(b) if b.width <= 300 else -1,
                       "y": H - b.y1, "font": "", "size": 0.0, "text": "",
                       "image": (max(b.x0, 0), max(H - b.y1, 0), min(b.x1, W), min(H - b.y0, H))}
                continue
            # 여백 글(디자이너 노트·아바투르의 조언·참고)과 그림 설명: 바깥 여백 단이거나
            # 이런 글에만 쓰는 글꼴(NOTE_FONTS)로 된 글상자
            lines = [l for l in b if isinstance(l, LTTextLine) and l.get_text().strip()]
            note_fonts = sum(first_char(l)[0].startswith(NOTE_FONTS) for l in lines)
            note = b.x0 > W * 0.7 or note_fonts * 2 > len(lines)
            for line in b:
                if not isinstance(line, LTTextLine):
                    continue
                # 글리프 대응이 없는 문자(�, 사설 영역)는 버린다
                text = re.sub(r"[\ufffd\ue000-\uf8ff]", "", line.get_text())
                text = re.sub(r"\s+", " ", text).strip()
                if not text:
                    continue
                font, size = first_char(line)
                yield {"page": pno, "box": bi, "note": note, "col": col(b) if b.width <= 300 else -1,
                       "y": H - line.y1, "font": font, "size": size, "text": text}


def num_key(num):
    return tuple(int(p) for p in num.split("."))


def build(path, lang):
    sections = []
    cur = None
    last_key = (0,)
    seen = set()
    pending_title = None  # 제목이 두 줄로 나뉜 경우 이어 붙이기
    prev_box = None
    prev = None
    figures = []
    para = []
    para_note = False

    def flush_para():
        nonlocal para
        if cur is not None and para:
            # 한국어는 낱말 중간에서도 줄이 바뀌지만 구분할 수 없어 공백으로 잇는다. 검색은 공백을 무시한다.
            text = para[0]
            for nxt in para[1:]:
                text = text + " " + nxt
            cur["paras"].append(("> " + text) if para_note else text)
        para = []

    def start(num, title, page, key=None):
        nonlocal cur
        flush_para()
        cur = {"key": key or num, "num": num, "title": title.strip(), "page": page, "paras": []}
        sections.append(cur)

    for ln in page_lines(path):
        if ln["page"] < FIRST_BODY_PAGE:
            continue
        if "image" in ln:
            if cur is not None:
                flush_para()
                name = f"p{ln['page']:03d}-{len(figures)}.webp"
                figures.append((ln["page"], ln["image"], name))
                cur["paras"].append(f"![]({name})")
                prev = None
            continue
        t = ln["text"]
        if SKIP_RE.search(t) or ln["font"].startswith("Geogrotesque") or re.fullmatch(r"\d{1,4}", t):
            continue
        if lang == "ko":
            t = re.sub(r"^Abathur[’']s TIP\s*", "", t)  # 한국어 머리말 앞에 남은 영문 머리말
            if not t:
                continue
        if lang == "ko" and ln["font"].startswith(("Gineso-Nor", "NotoSans-Condensed")) \
                and not re.search(r"[가-힣]", t):
            continue  # 한국어판에 남아 있는 영문 레이어
        size = ln["size"]

        if pending_title and ln["box"] == pending_title["box"] and ln["page"] == pending_title["page"] \
                and abs(size - pending_title["size"]) < 0.3 and pending_title["lines"] < 3 \
                and not SECTION_RE.match(t) and (lang == "en" or pending_title["chapter"]):
            cur["title"] = (cur["title"] + " " + t).strip()
            pending_title["lines"] += 1
            continue
        pending_title = None

        m_ch = CHAPTER_RE[lang].match(t)
        m_sec = SECTION_RE.match(t)
        if m_ch and size >= 12:
            num = m_ch.group(1)
            k = (int(num),)
            if k > last_key and num not in seen:
                seen.add(num)
                last_key = k
                start(num, m_ch.group(2), ln["page"])
                pending_title = {"box": ln["box"], "page": ln["page"], "size": size, "lines": 0, "chapter": True}
                prev_box = ln["box"]
                continue
        if m_sec and size >= SECTION_MIN:
            num = m_sec.group(1)
            k = num_key(num)
            if k > last_key and num not in seen:
                seen.add(num)
                last_key = k
                start(num, m_sec.group(2), ln["page"])
                pending_title = {"box": ln["box"], "page": ln["page"], "size": size, "lines": 1, "chapter": False}
                prev_box = ln["box"]
                continue
        if cur is None:
            continue
        # 용어집 항목: 11장 안의 소제목 크기 줄
        if cur["num"] == GLOSSARY and size >= SECTION_MIN and size < 12:
            start(GLOSSARY, t, ln["page"], key=f"{GLOSSARY}:{t}")
            prev_box = ln["box"]
            continue
        if size >= SECTION_MIN and size < 12.5 and len(t) < 60:
            flush_para()
            cur["paras"].append("### " + t)
            prev_box = ln["box"]
            continue
        bullet = ln["font"].startswith("Wingdings") and t.startswith("X ")
        if bullet:
            t = "• " + t[2:]
        same_flow = prev is not None and prev["page"] == ln["page"] and prev["col"] == ln["col"]
        gap = same_flow and ln["y"] - prev["y"] > size * 2.0
        note = ln["note"] or bool(NOTE_LABEL_RE.match(t))
        if para_note and not note and ln["box"] == prev_box and not gap and not bullet:
            note = True  # 본문 글상자 안의 "참고:" 문단은 다음 줄도 이어진다
        if bullet or t.startswith("• ") or gap or (same_flow and ln["y"] < prev["y"]) \
                or re.match(r"^\d+\.\s", t) or note != para_note or NOTE_LABEL_RE.match(t):
            flush_para()
        para_note = note
        para.append(t)
        prev = ln
        prev_box = ln["box"]
    flush_para()

    out = []
    for s in sections:
        # 머리말만 있는 글상자("아바투르의 조언:")는 바로 뒤 글상자와 합친다
        paras = []
        for p in s["paras"]:
            if paras and paras[-1].startswith("> ") and p.startswith("> ") \
                    and NOTE_LABEL_RE.fullmatch(paras[-1][2:].strip()):
                paras[-1] = paras[-1].rstrip() + " " + p[2:]
            else:
                paras.append(p)
        body = "\n\n".join(p for p in paras if p.strip())
        out.append({"key": s["key"], "num": s["num"], "title": s["title"], "page": s["page"], "body": body})
    return out, figures


def render_figures(path, figures, out_dir):
    """그림 자리(쪽 위의 사각형)를 그대로 그려 webp로 저장한다. 그림 위에 얹힌 글자(번역된 설명 등)도 함께 찍힌다"""
    import os
    import pypdfium2 as pdfium
    os.makedirs(out_dir, exist_ok=True)
    doc = pdfium.PdfDocument(path)
    for page, (x0, top, x1, bottom), name in figures:
        pg = doc[page - 1]
        W, H = pg.get_size()
        img = pg.render(scale=FIG_SCALE, crop=(x0, H - bottom, W - x1, top)).to_pil()
        if img.width > FIG_MAX_W:
            img = img.resize((FIG_MAX_W, round(img.height * FIG_MAX_W / img.width)))
        img.save(os.path.join(out_dir, name), "WEBP", quality=78)


FIG_SCALE = 2
FIG_MAX_W = 1000


if __name__ == "__main__":
    pdf, lang, out = sys.argv[1:4]
    sections, figures = build(pdf, lang)
    if len(sys.argv) > 4:
        render_figures(pdf, figures, sys.argv[4])
        print(f"{len(figures)} figures -> {sys.argv[4]}")
    data = {"lang": lang, "source": pdf.split("/")[-1], "sections": sections}
    with open(out, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(sections)} sections -> {out}")
