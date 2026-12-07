"""อ่านหน้า PDF เป็นข้อความพร้อมตำแหน่ง (ข้อความ / เส้นประ / เส้นขีดล่าง / สัญลักษณ์) และเส้น กรอบ รูปภาพของหน้า

ใช้ร่วมกับ compare.py — พิกัดเป็น pt วัดจากมุมซ้ายบนของหน้า, `b` คือเส้นฐานของตัวอักษร
ไฟล์นี้อ่าน PDF อย่างเดียว ไม่รันสิ่งใดจากไฟล์
"""
import re
import unicodedata
from collections import defaultdict

import pdfplumber

SYMBOL_FONTS = ("wingdings", "symbol", "webdings")
THAI_MARKS = set("ัิีึืฺุู็่้๊๋์ํ๎")
THAI_VOWEL_MARKS = set("ัิีึืฺุู็ํ")
THAI_TONE_MARKS = set("่้๊๋์๎")


def fix_thai(text):
    """Canonical order inside a cluster: vowel marks before tone marks."""
    out = []
    i = 0
    while i < len(text):
        if text[i] in THAI_MARKS:
            j = i
            while j < len(text) and text[j] in THAI_MARKS:
                j += 1
            run = text[i:j]
            out.append("".join(sorted(run, key=lambda ch: 0 if ch in THAI_VOWEL_MARKS else 1)))
            i = j
        else:
            out.append(text[i])
            i += 1
    return unicodedata.normalize("NFC", "".join(out))


def family(c):
    name = c["fontname"].split("+")[-1]
    return re.sub(r"[-,]?(Bold|bold|PSMT|MT)$", "", re.sub(r"[-,]?(Bold|bold)", "", name))


def is_bold(c):
    return "bold" in c["fontname"].lower()


def is_symbol(c):
    return c["fontname"].split("+")[-1].lower().startswith(SYMBOL_FONTS)


def kind_of(c):
    if is_symbol(c):
        return "sym"
    t = c["text"]
    if t in (".", "…"):
        return "dot"
    if t == "_":
        return "und"
    if t in (" ", "\u00a0"):
        return "sp"
    return "txt"


def style(c):
    return (is_bold(c), round(c["size"], 1), family(c))


def tokens_of(items):
    out = []
    i, n = 0, len(items)

    def run_len(start, kind):
        m = start
        while m < n and kind_of(items[m]) == kind and (m == start or items[m]["x0"] - items[m - 1]["x1"] < 6):
            m += 1
        return m

    while i < n:
        c = items[i]
        k = kind_of(c)
        if k == "sym":
            out.append({"type": "sym", "x": c["x0"], "adv": c["x1"] - c["x0"], "code": ord(c["text"][0]) & 0xFF, "size": round(c["size"], 1), "font": family(c), "span": (i, i + 1)})
            i += 1
            continue
        if k == "sp":
            i += 1
            continue
        if k in ("dot", "und"):
            m = run_len(i, k)
            if m - i >= 3 or (k == "dot" and any(items[q]["text"] == "…" for q in range(i, m))):
                out.append({"type": "dots" if k == "dot" else "under", "x0": items[i]["x0"], "x1": items[m - 1]["x1"], "size": round(items[i]["size"], 1), "bold": is_bold(items[i]), "span": (i, m)})
                i = m
                continue
        j = i
        text = ""
        st = style(c)
        last_x1 = c["x0"]
        while j < n:
            d = items[j]
            kd = kind_of(d)
            if kd == "sym":
                break
            if kd != "sp" and style(d) != st:
                break
            if d["x0"] - last_x1 > 6:
                break
            if kd in ("dot", "und"):
                m = run_len(j, kd)
                if m - j >= 3 or (kd == "dot" and any(items[q]["text"] == "…" for q in range(j, m))):
                    break
            if kd == "sp":
                m = j
                while m < n and kind_of(items[m]) == "sp":
                    m += 1
                if m - j >= 2 or m == n or kind_of(items[m]) == "sym":
                    break
            text += d["text"]
            last_x1 = max(last_x1, d["x1"])
            j += 1
        text = fix_thai(text.rstrip())
        if text.strip():
            end = last_x1
            # trailing single space was consumed into last_x1: recompute end from last non-space char
            for q in range(j - 1, i - 1, -1):
                if kind_of(items[q]) != "sp":
                    end = items[q]["x1"]
                    break
            out.append({"type": "text", "x": c["x0"], "x1": end, "text": text, "bold": st[0], "size": st[1], "font": st[2], "span": (i, j)})
        i = max(j, i + 1)
    return out


def page_lines(page):
    height = float(page.height)
    width = float(page.width)
    # one line = characters whose baselines chain within 0.3 pt (text typed on a slightly different baseline,
    # e.g. a smaller hint inside a line, becomes its own line so that its baseline is reproduced exactly)
    triples_all = []
    for index, c in enumerate(page.chars):
        m = c.get("matrix")
        base = height - m[5] if m else c["bottom"]
        triples_all.append((base, index, c))
    triples_all.sort(key=lambda t: (t[0], t[1]))
    merged = []
    for triple in triples_all:
        if merged and triple[0] - merged[-1][0] <= 0.3:
            merged[-1][0] = triple[0]
            merged[-1][1].append(triple)
        else:
            merged.append([triple[0], [triple]])
    lines = []
    for _key, triples in merged:
        # base glyphs are ordered by position; a combining mark stays attached to the base glyph that precedes it
        # in the content stream (its own x can fall on either side of the next base glyph)
        bases = sorted((t for t in triples if t[2]["text"] not in THAI_MARKS), key=lambda t: (round(t[2]["x0"], 2), t[1]))
        marks = sorted((t for t in triples if t[2]["text"] in THAI_MARKS), key=lambda t: t[1])
        attached = defaultdict(list)
        base_indexes = sorted(t[1] for t in bases)
        import bisect
        for t in marks:
            pos = bisect.bisect_left(base_indexes, t[1]) - 1
            owner = base_indexes[pos] if pos >= 0 else None
            attached[owner].append(t)
        ordered = list(attached.get(None, []))
        for t in bases:
            ordered.append(t)
            ordered.extend(attached.get(t[1], []))
        triples = ordered
        items = [c for _b, _i, c in triples if -1 <= c["x0"] <= width + 1]
        if not items:
            continue
        toks = tokens_of(items)
        if not toks:
            continue
        base = sum(b for b, _i, _c in triples) / len(triples)
        lines.append({"b": base, "tokens": toks})
    return lines


def merge_segments(segs):
    by = defaultdict(list)
    for pos, a, b, w in segs:
        by[round(pos, 1)].append((min(a, b), max(a, b), w))
    res = []
    for pos in sorted(by):
        runs = sorted(by[pos])
        cur = list(runs[0])
        for a, b, w in runs[1:]:
            if a <= cur[1] + 1.5:
                cur[1] = max(cur[1], b)
            else:
                res.append((pos, cur[0], cur[1], cur[2]))
                cur = [a, b, w]
        res.append((pos, cur[0], cur[1], cur[2]))
    return res


def page_geometry(page):
    images = [{"x0": im["x0"], "y0": im["top"], "x1": im["x1"], "y1": im["bottom"], "src": list(im.get("srcsize") or [])} for im in page.images]
    hs, vs, rects, diags = [], [], [], []
    for line in page.lines:
        lw = line.get("linewidth") or 0
        if abs(line["top"] - line["bottom"]) < 0.8:
            hs.append((line["top"], line["x0"], line["x1"], lw))
        elif abs(line["x0"] - line["x1"]) < 0.8:
            vs.append((line["x0"], line["top"], line["bottom"], lw))
        else:
            diags.append((line["x0"], line["top"], line["x1"], line["bottom"]))
    for rect in page.rects:
        w, h = rect["x1"] - rect["x0"], rect["bottom"] - rect["top"]
        if h < 2.2:
            hs.append(((rect["top"] + rect["bottom"]) / 2, rect["x0"], rect["x1"], h))
        elif w < 2.2:
            vs.append(((rect["x0"] + rect["x1"]) / 2, rect["top"], rect["bottom"], w))
        else:
            rects.append({"x0": rect["x0"], "y0": rect["top"], "x1": rect["x1"], "y1": rect["bottom"], "stroke": bool(rect.get("stroke")), "fill": rect.get("non_stroking_color") if rect.get("fill") else None, "lw": rect.get("linewidth")})
    curves = [{"x0": c["x0"], "y0": c["top"], "x1": c["x1"], "y1": c["bottom"], "stroke": bool(c.get("stroke")), "fill": bool(c.get("fill"))} for c in page.curves]
    return {
        "images": images,
        "rects": rects,
        "h": [{"y": p, "x0": a, "x1": b, "w": w} for p, a, b, w in merge_segments(hs)],
        "v": [{"x": p, "y0": a, "y1": b, "w": w} for p, a, b, w in merge_segments(vs)],
        "curves": curves,
        "diags": diags,
    }


def read_pdf(path):
    pages = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            pages.append({"width": float(page.width), "height": float(page.height), "lines": page_lines(page), "geom": page_geometry(page)})
    return pages
