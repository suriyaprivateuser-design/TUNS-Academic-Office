"""ตรวจเอกสารที่กรอกข้อมูลแล้ว: มีข้อความล้นขอบกระดาษ หรือข้อความพิมพ์ทับกันหรือไม่

ใช้งาน (รันจากโฟลเดอร์หลักของโปรเจกต์ — ดู README.md ในโฟลเดอร์นี้):

    python3 -I scripts/form-fidelity/layout_check.py <ไฟล์.pdf> [<ไฟล์.pdf> …]

ผลของแต่ละไฟล์: `clean` หรือจำนวนที่พบแยกตามชนิด
  OUT      อักขระอยู่ห่างขอบกระดาษน้อยกว่า 18 pt (ซ้าย/ขวา) หรือเลยขอบบน/ล่างของพื้นที่พิมพ์
  OVERLAP  อักขระสองตัวบนบรรทัดเดียวกันหรือบรรทัดที่ชิดกัน ซ้อนกันเกิน 1.2 pt (ไม่นับเส้นประและสระ/วรรณยุกต์)

ข้อสังเกต: แบบบางแบบของโรงเรียนวางข้อความชิดขอบกระดาษเองอยู่แล้ว (เช่น วก.9 เริ่มที่ 17.5 pt จากขอบซ้าย
และช่องหมายเหตุของ วก.1 ชิดขอบขวา) รายการ OUT ที่ตำแหน่งเหล่านั้นมาจากแบบต้นฉบับ ไม่ใช่ข้อบกพร่องของการกรอก
"""
import sys
import unicodedata

import pdfplumber

THAI_MARKS = "ัิีึืุู็่้๊๋์ํฺำ"
LEADERS = ".…_"


def visible(ch):
    text = ch["text"]
    if not text.strip():
        return False
    # สระบน/ล่างและวรรณยุกต์อยู่ซ้อนกับพยัญชนะตามปกติ
    return not all(unicodedata.category(c) in ("Mn", "Me", "Mc") or c in THAI_MARKS for c in text)


def check(path):
    problems = []
    with pdfplumber.open(path) as pdf:
        for number, page in enumerate(pdf.pages, 1):
            width, height = float(page.width), float(page.height)
            chars = []
            for c in page.chars:
                if not visible(c):
                    continue
                m = c.get("matrix")
                base = height - m[5] if m else c["bottom"]
                chars.append((base, c["x0"], c["x1"], c["text"], c["size"]))
            for base, x0, x1, text, size in chars:
                footer = base > height - 20  # บรรทัดอ้างอิงของระบบ
                if x0 < 18 or x1 > width - 18 or (base > height - 24 and not footer) or base - size * 0.8 < 6:
                    problems.append((number, "OUT", round(x0, 1), round(base, 1), text))
            chars.sort()
            for i, (bi, x0i, x1i, ti, _si) in enumerate(chars):
                if ti in LEADERS:
                    continue
                for bj, x0j, x1j, tj, _sj in chars[i + 1:]:
                    if bj - bi > 9:
                        break
                    if tj in LEADERS:
                        continue
                    overlap = min(x1i, x1j) - max(x0i, x0j)
                    if overlap > 1.2 and overlap > 0.45 * min(x1i - x0i, x1j - x0j):
                        problems.append((number, "OVERLAP", round(x0i, 1), round(bi, 1), f"{ti}|{tj} db={bj - bi:.1f}"))
    return problems


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    for path in sys.argv[1:]:
        problems = check(path)
        kinds = {}
        for problem in problems:
            kinds[problem[1]] = kinds.get(problem[1], 0) + 1
        print(path.split("/")[-1], kinds or "clean")
        for problem in problems[:6]:
            print("   ", problem)


if __name__ == "__main__":
    main()
