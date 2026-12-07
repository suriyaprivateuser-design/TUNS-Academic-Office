"""เทียบแบบ วก. ที่ระบบสร้าง กับไฟล์ต้นฉบับของโรงเรียน: อักขระต่ออักขระ และเส้นตารางทุกเส้น

ใช้งาน (รันจากโฟลเดอร์หลักของโปรเจกต์ — ดู README.md ในโฟลเดอร์นี้):

    python3 -I scripts/form-fidelity/compare.py <ต้นฉบับ.pdf> <ของระบบ.pdf> [ตัวเลือก]
    python3 -I scripts/form-fidelity/compare.py --all <โฟลเดอร์ต้นฉบับ> <โฟลเดอร์ของระบบ> [ตัวเลือก]

    --all            เทียบทั้ง 13 แบบ: <โฟลเดอร์ต้นฉบับ>/wkNN.pdf กับ <โฟลเดอร์ของระบบ>/wkNN-blank.pdf
    --tol 0.6        ระยะคลาดที่ยอมรับของตำแหน่งอักขระ (pt)
    --pages N        เทียบเฉพาะ N หน้าแรก
    --png <prefix>   บันทึกภาพซ้อนของแต่ละหน้า (ต้นฉบับสีแดง ของระบบสีฟ้า ตรงกันสีดำ) — ต้องมี pdftoppm, Pillow, numpy
    -v               แสดงผลต่างทุกรายการ

สิ่งที่ตรวจ ต่อหน้า:
  - อักขระทุกตัวของต้นฉบับต้องอยู่ในเอกสารของระบบ ที่ตำแหน่งเดียวกัน (ขอบซ้ายและเส้นฐานคลาดไม่เกิน tol)
    ขนาดอักษรและตัวหนาต้องตรงกัน
  - อักขระทุกตัวของระบบในพื้นที่ของแบบ ต้องมีในต้นฉบับ
  - เส้นตาราง/เส้นคั่นทุกเส้นของต้นฉบับต้องมีในเอกสารของระบบ และในทางกลับกัน
  - กรอบของรูปภาพ (ตราครุฑ/ตราโรงเรียน) ต้องอยู่ที่ตำแหน่งและมีขนาดเดียวกัน

สิ่งที่ละไว้โดยตั้งใจ:
  - ชื่อบุคคลที่ต้นฉบับพิมพ์ไว้ใต้เส้นลงชื่อ (ระบบไม่เก็บชื่อเหล่านั้น — พิมพ์เส้นประหรือชื่อจากฐานข้อมูลแทน)
  - อักขระของฟอนต์สัญลักษณ์ (ช่องทำเครื่องหมาย วงกลม กรรไกร) ซึ่งระบบวาดเป็นเส้น
  - แถบ 26 pt ที่ขอบล่างของหน้า ซึ่งเป็นบรรทัดอ้างอิงของระบบ (อยู่นอกพื้นที่ของแบบ)

ผลลัพธ์: พิมพ์จำนวนผลต่างของแต่ละหน้า และจบด้วยรหัส 0 เสมอเมื่อเทียบได้ (ใช้ตัวเลขประกอบการตรวจ ไม่ใช่ด่านอัตโนมัติ
เพราะบางแบบมีผลต่างที่อธิบายได้จากการแทนชื่อบุคคล — ดูตารางใน README.md)

ไฟล์ PDF เป็นข้อมูลที่ไม่เชื่อถือ: สคริปต์นี้อ่านอย่างเดียว ไม่รันสิ่งใดจากไฟล์ และควรรันด้วย `python3 -I`
"""
import os
import re
import subprocess
import sys
from collections import defaultdict

import pdfplumber

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pdf_tokens as pt  # noqa: E402

# ข้อความที่ขึ้นต้นด้วยคำนำหน้าชื่อ = ชื่อบุคคลใต้เส้นลงชื่อของต้นฉบับ
NAME = re.compile(r"^\(?\s*(นาย|นางสาว|นาง|ว่าที่)[ก-๙][^()/,]*\)?$")
SKIP_FONTS = ("wingdings", "symbol", "webdings", "cambriamath")
LEADER_GLYPHS = (".", "…", "_")
FOOTER_BAND = 26
FORM_IDS = [f"wk{n:02d}" for n in range(1, 14)]


def chars_of(page):
    height = float(page.height)
    out = []
    for c in page.chars:
        text = c["text"]
        if text in (" ", " ") or not text.strip():
            continue
        font = c["fontname"].split("+")[-1].lower()
        if font.startswith(SKIP_FONTS):
            continue
        m = c.get("matrix")
        base = height - m[5] if m else c["bottom"]
        # สระอำ: แยกเป็นนิคหิต + สระอา ให้ไฟล์ที่เข้ารหัสต่างกันเทียบกันได้
        parts = ["ํ", "า"] if text == "ำ" else list(text)
        for part in parts:
            out.append({"t": part, "x": c["x0"], "b": base, "size": c["size"], "bold": "bold" in font})
    return out


def name_boxes(tokens_page):
    boxes = []
    for line in tokens_page["lines"]:
        for tok in line["tokens"]:
            if tok["type"] == "text" and NAME.match(tok["text"]):
                boxes.append((tok["x"] - 40, line["b"] - 14, tok["x1"] + 40, line["b"] + 5))
    return boxes


def inside(c, boxes):
    return any(x0 <= c["x"] <= x1 and y0 <= c["b"] <= y1 for x0, y0, x1, y1 in boxes)


def match(a, b, tol):
    """จับคู่อักขระของ a กับตัวที่ใกล้ที่สุดใน b (อักขระเดียวกัน) → (ที่ a มีแต่ b ไม่มี, ที่ b มีเกิน, ระยะคลาดมากสุด)"""
    index = defaultdict(list)
    for j, c in enumerate(b):
        index[(c["t"], round(c["b"]))].append(j)
    used = set()
    missing = []
    worst = 0.0
    for c in a:
        best = None
        for key in ((c["t"], round(c["b"])), (c["t"], round(c["b"]) - 1), (c["t"], round(c["b"]) + 1)):
            for j in index.get(key, ()):
                if j in used:
                    continue
                o = b[j]
                d = max(abs(o["x"] - c["x"]), abs(o["b"] - c["b"]))
                if best is None or d < best[0]:
                    best = (d, j)
        # จุดของเส้นประคลาดได้ถึง 1 pt: ต้นฉบับเว้นระยะจุดไม่สม่ำเสมอในบรรทัดที่จัดเต็มแนว
        # (เส้นประทั้งเส้นยังเริ่มและจบที่เดิม และมีจำนวนจุดเท่าเดิม)
        limit = max(tol, 1.0) if c["t"] in LEADER_GLYPHS else tol
        if best is None or best[0] > limit:
            missing.append((c, best[0] if best else None))
        else:
            used.add(best[1])
            if c["t"] not in LEADER_GLYPHS:
                worst = max(worst, best[0])
            o = b[best[1]]
            if abs(o["size"] - c["size"]) > 0.15 or o["bold"] != c["bold"]:
                missing.append((c, -1))
    extra = [c for j, c in enumerate(b) if j not in used]
    return missing, extra, worst


def describe(chars):
    """รวมอักขระที่อยู่ติดกันเป็นช่วง ให้อ่านผลต่างได้ง่าย"""
    chars = sorted(chars, key=lambda c: (round(c["b"]), c["x"]))
    runs = []
    for c in chars:
        if runs and abs(runs[-1]["b"] - c["b"]) < 1 and c["x"] - runs[-1]["x1"] < 12:
            runs[-1]["text"] += c["t"]
            runs[-1]["x1"] = c["x"]
        else:
            runs.append({"b": c["b"], "x": c["x"], "x1": c["x"], "text": c["t"], "size": c["size"], "bold": c["bold"]})
    return runs


def compare_rules(go, gm, cut):
    missing, extra = [], []
    for key, pos in (("h", "y"), ("v", "x")):
        lo, hi = ("x0", "x1") if key == "h" else ("y0", "y1")
        for seg in go[key]:
            if seg[hi] - seg[lo] < 1.5:
                continue
            if not any(abs(o[pos] - seg[pos]) <= 0.35 and o[lo] <= seg[lo] + 0.6 and o[hi] >= seg[hi] - 0.6 for o in gm[key]):
                missing.append((key, seg))
        for seg in gm[key]:
            if seg[hi] - seg[lo] < 1.5 or (key == "h" and seg["y"] > cut):
                continue
            if not any(abs(o[pos] - seg[pos]) <= 0.35 and o[lo] <= seg[lo] + 1.6 and o[hi] >= seg[hi] - 1.6 for o in go[key]):
                extra.append((key, seg))
    return missing, extra


def compare_images(go, gm, tol):
    """กรอบของรูปภาพ (ตราครุฑ/ตราโรงเรียน): ตำแหน่งและขนาดต้องตรงกัน — เนื้อภาพให้ดูจากภาพซ้อน (--png)"""
    edges = ("x0", "y0", "x1", "y1")
    same = lambda a, b: all(abs(a[k] - b[k]) <= tol for k in edges)
    missing = [a for a in go["images"] if not any(same(a, b) for b in gm["images"])]
    extra = [b for b in gm["images"] if not any(same(a, b) for a in go["images"])]
    return missing, extra


def compare(original, ours, tol=0.6, pages=None, verbose=False, out=print):
    """เทียบสองไฟล์ → (จำนวนผลต่างทั้งหมด, ระยะคลาดมากสุดของอักขระที่จับคู่ได้)"""
    orig_tokens = pt.read_pdf(original)
    ours_tokens = pt.read_pdf(ours)
    limit = pages if pages else len(orig_tokens)
    total = 0
    worst_all = 0.0
    with pdfplumber.open(original) as po, pdfplumber.open(ours) as pm:
        for index in range(min(limit, len(po.pages))):
            if index >= len(pm.pages):
                out(f"page {index + 1}: MISSING in ours")
                total += 1
                continue
            boxes = name_boxes(orig_tokens[index])
            cut = float(pm.pages[index].height) - FOOTER_BAND
            a = [c for c in chars_of(po.pages[index]) if not inside(c, boxes)]
            b = [c for c in chars_of(pm.pages[index]) if c["b"] <= cut and not inside(c, boxes)]
            missing, extra, worst = match(a, b, tol)
            worst_all = max(worst_all, worst)
            go, gm = orig_tokens[index]["geom"], ours_tokens[index]["geom"]
            rule_missing, rule_extra = compare_rules(go, gm, cut)
            image_missing, image_extra = compare_images(go, gm, tol)
            total += len(missing) + len(extra) + len(rule_missing) + len(rule_extra) + len(image_missing) + len(image_extra)
            out(
                f"page {index + 1}: chars orig={len(a)} ours={len(b)} missing={len(missing)} extra={len(extra)} "
                f"worst={worst:.2f}pt | rules orig={len(go['h']) + len(go['v'])} missing={len(rule_missing)} "
                f"extra={len(rule_extra)} | images orig={len(go['images'])} missing={len(image_missing)} "
                f"extra={len(image_extra)} | names skipped={len(boxes)}"
            )
            show = 400 if verbose else 10
            for run in describe([c for c, _d in missing])[:show]:
                out(f"   - orig b={run['b']:.1f} x={run['x']:.1f}..{run['x1']:.1f} size={run['size']:.1f}{' bold' if run['bold'] else ''} '{run['text'][:60]}'")
            for run in describe(extra)[:show]:
                out(f"   + ours b={run['b']:.1f} x={run['x']:.1f}..{run['x1']:.1f} size={run['size']:.1f}{' bold' if run['bold'] else ''} '{run['text'][:60]}'")
            for key, seg in rule_missing[:show]:
                out(f"   - orig rule {key} " + " ".join(f"{k}={v:.1f}" for k, v in seg.items()))
            for key, seg in rule_extra[:show]:
                out(f"   + ours rule {key} " + " ".join(f"{k}={v:.1f}" for k, v in seg.items()))
            for tag, images in (("- orig", image_missing), ("+ ours", image_extra)):
                for image in images:
                    out(f"   {tag} image " + " ".join(f"{k}={image[k]:.1f}" for k in ("x0", "y0", "x1", "y1")))
    out(f"TOTAL differences {total}; worst matched deviation {worst_all:.2f} pt")
    return total, worst_all


def overlay(original, ours, prefix, pages):
    """ภาพซ้อนของแต่ละหน้า: หมึกของต้นฉบับเป็นสีแดง ของระบบเป็นสีฟ้า ส่วนที่ตรงกันเป็นสีดำ"""
    import numpy as np
    from PIL import Image

    for name, src in (("o", original), ("m", ours)):
        subprocess.run(["pdftoppm", "-r", "110", "-png", "-l", str(pages), src, f"{prefix}-{name}"], check=True)
    for index in range(1, pages + 1):
        def find(tag):
            for cand in (f"{prefix}-{tag}-{index}.png", f"{prefix}-{tag}-{index:02d}.png", f"{prefix}-{tag}-{index:03d}.png"):
                if os.path.exists(cand):
                    return cand
            return None

        fo, fm = find("o"), find("m")
        if not fo or not fm:
            continue
        io = np.asarray(Image.open(fo).convert("L"), dtype=np.float32)
        im = np.asarray(Image.open(fm).convert("L"), dtype=np.float32)
        h, w = min(io.shape[0], im.shape[0]), min(io.shape[1], im.shape[1])
        io, im = io[:h, :w], im[:h, :w]
        rgb = np.stack([im, io, io], axis=-1)
        Image.fromarray(rgb.astype("uint8")).save(f"{prefix}-overlay-{index}.png")
        diff = np.abs(io - im) > 96
        print(f"overlay page {index}: differing pixels {diff.mean() * 100:.2f}%  → {prefix}-overlay-{index}.png")
        os.remove(fo)
        os.remove(fm)


def main():
    opts = sys.argv[1:]
    valued = ("--tol", "--pages", "--png")
    args = []
    skip = False
    for i, a in enumerate(opts):
        if skip:
            skip = False
            continue
        if a in valued:
            skip = True
            continue
        if not a.startswith("-"):
            args.append(a)
    tol = float(opts[opts.index("--tol") + 1]) if "--tol" in opts else 0.6
    pages = int(opts[opts.index("--pages") + 1]) if "--pages" in opts else None
    verbose = "-v" in opts
    if len(args) != 2:
        print(__doc__)
        sys.exit(2)

    if "--all" in opts:
        summary = []
        for form in FORM_IDS:
            original = os.path.join(args[0], f"{form}.pdf")
            ours = os.path.join(args[1], f"{form}-blank.pdf")
            if not os.path.exists(original) or not os.path.exists(ours):
                print(f"== {form}: ไม่พบไฟล์ ({original if not os.path.exists(original) else ours})")
                summary.append((form, None, None))
                continue
            print(f"== {form}")
            total, worst = compare(original, ours, tol, pages, verbose)
            summary.append((form, total, worst))
        print("\nสรุป (ผลต่าง / ระยะคลาดมากสุดของอักขระที่ตรงกัน)")
        for form, total, worst in summary:
            print(f"  {form}: " + ("ไม่ได้เทียบ" if total is None else f"{total} / {worst:.2f} pt"))
        return

    total_pages = pages
    compare(args[0], args[1], tol, pages, verbose)
    if "--png" in opts:
        if total_pages is None:
            with pdfplumber.open(args[0]) as po:
                total_pages = len(po.pages)
        overlay(args[0], args[1], opts[opts.index("--png") + 1], total_pages)


if __name__ == "__main__":
    main()
