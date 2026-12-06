/**
 * เขียนจำนวนเงินเป็นตัวอักษรไทย เช่น 2,500.50 → “สองพันห้าร้อยบาทห้าสิบสตางค์”
 * ใช้กับช่อง “( … ตัวอักษร )” ของบันทึกข้อความขอใช้งบประมาณ (วก.7)
 * รับค่าเป็นข้อความเพื่อไม่ให้ทศนิยมคลาดเคลื่อนจากการคำนวณแบบ floating point
 */
const DIGITS = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const PLACES = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];

/** อ่านเลขไม่เกิน 6 หลัก — `tail` = เป็นกลุ่มหลักหน่วยที่มีกลุ่มหลักล้านนำหน้า (ใช้ “เอ็ด” เมื่อลงท้ายด้วย 1) */
function readGroup(group: string, tail: boolean): string {
  let words = '';
  const digits = group.split('').map(Number);
  digits.forEach((digit, index) => {
    if (digit === 0) return;
    const place = digits.length - 1 - index;
    const hasHigher = tail || digits.slice(0, index).some((value) => value > 0);
    if (place === 0) words += digit === 1 && hasHigher ? 'เอ็ด' : (DIGITS[digit] ?? '');
    else if (place === 1) words += digit === 1 ? 'สิบ' : digit === 2 ? 'ยี่สิบ' : `${DIGITS[digit]}สิบ`;
    else words += `${DIGITS[digit]}${PLACES[place]}`;
  });
  return words;
}

function readInteger(value: string): string {
  const digits = value.replace(/^0+/, '');
  if (!digits) return '';
  const groups: string[] = [];
  for (let end = digits.length; end > 0; end -= 6) groups.unshift(digits.slice(Math.max(0, end - 6), end));
  return groups
    .map((group, index) => {
      const words = readGroup(group, index > 0);
      const isLast = index === groups.length - 1;
      // กลุ่มที่ไม่ใช่กลุ่มท้ายต่อด้วย “ล้าน” เสมอ (รวมกรณีกลุ่มเป็นศูนย์ทั้งกลุ่มในเลขระดับล้านล้าน)
      return isLast ? words : `${words}ล้าน`;
    })
    .join('');
}

/** คืนข้อความว่างเมื่อค่าไม่ใช่จำนวนเงินที่ถูกต้อง */
export function bahtText(amount: string | number | null | undefined): string {
  if (amount === null || amount === undefined) return '';
  const normalized = String(amount).replace(/[,\s]/g, '');
  const match = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(normalized);
  if (!match) return '';
  const baht = readInteger(match[1] ?? '');
  const satang = readInteger((match[2] ?? '').padEnd(2, '0'));
  if (!baht && !satang) return 'ศูนย์บาทถ้วน';
  return `${baht ? `${baht}บาท` : ''}${satang ? `${satang}สตางค์` : 'ถ้วน'}`;
}
