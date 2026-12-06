/**
 * เลขทศนิยมที่เก็บเป็นข้อความ (ค่าที่ผู้ใช้กรอกในแบบฟอร์ม)
 *
 * คำนวณเป็นจำนวนเต็มในหน่วยย่อย (เช่น สตางค์) เพื่อไม่ให้ผลรวมคลาดเคลื่อนจาก floating point
 * เช่น 0.1 + 0.2 ต้องได้ 0.3 พอดี — ใช้กับผลรวมชั่วโมงสอนและยอดเงินในเอกสาร
 * ฟังก์ชันบริสุทธิ์ ใช้ได้ทั้งฝั่ง Server และ Client
 */
const NUMBER = /^(\d+)(?:\.(\d+))?$/;

/** ข้อความ → จำนวนเต็มในหน่วย 10^-scale (ตัดทศนิยมที่เกิน scale ทิ้ง) — null เมื่อว่างหรือไม่ใช่ตัวเลข */
export function toScaled(value: string | null | undefined, scale: number): number | null {
  const match = NUMBER.exec((value ?? '').replace(/[,\s]/g, ''));
  if (!match) return null;
  const fraction = (match[2] ?? '').slice(0, scale).padEnd(scale, '0');
  const scaled = Number(`${match[1]}${fraction}`);
  return Number.isSafeInteger(scaled) ? scaled : null;
}

export interface DecimalFormat {
  /** จำนวนตำแหน่งทศนิยมที่แสดงเสมอ (ค่าเริ่มต้น = ตัดศูนย์ท้ายออก) */
  fixed?: number;
  /** คั่นหลักพันด้วยจุลภาค (ค่าเริ่มต้น true) */
  group?: boolean;
}

/** จำนวนเต็มในหน่วยย่อย → ข้อความ เช่น (250050, 2) → “2,500.5” หรือ “2,500.50” เมื่อ fixed = 2 */
export function fromScaled(scaled: number, scale: number, format: DecimalFormat = {}): string {
  const sign = scaled < 0 ? '-' : '';
  const digits = String(Math.abs(scaled)).padStart(scale + 1, '0');
  const whole = digits.slice(0, digits.length - scale);
  let fraction = scale > 0 ? digits.slice(-scale) : '';
  if (format.fixed === undefined) fraction = fraction.replace(/0+$/, '');
  else fraction = fraction.slice(0, format.fixed).padEnd(format.fixed, '0');
  const grouped = format.group === false ? whole : whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${grouped}${fraction ? `.${fraction}` : ''}`;
}

/** จัดรูปค่าที่กรอก (คั่นหลักพัน) — คืนข้อความเดิมเมื่อไม่ใช่ตัวเลข */
export function formatDecimal(value: string | null | undefined, scale: number, format: DecimalFormat = {}): string {
  const scaled = toScaled(value, scale);
  return scaled === null ? (value ?? '').trim() : fromScaled(scaled, scale, format);
}

/** ผลรวมของค่าที่กรอก — null เมื่อไม่มีค่าใดเป็นตัวเลขเลย (ไม่แสดง 0 แทนช่องที่ยังไม่ได้กรอก) */
export function sumScaled(values: readonly (string | null | undefined)[], scale: number): number | null {
  let total: number | null = null;
  for (const value of values) {
    const scaled = toScaled(value, scale);
    if (scaled !== null) total = (total ?? 0) + scaled;
  }
  return total;
}

/** ร้อยละ (ทศนิยม 2 ตำแหน่ง) ของ part ต่อ whole — ว่างเมื่อคำนวณไม่ได้ */
export function percentText(part: number | null, whole: number | null): string {
  if (part === null || whole === null || whole <= 0) return '';
  return ((part / whole) * 100).toFixed(2);
}
