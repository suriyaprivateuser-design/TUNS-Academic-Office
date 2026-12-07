/**
 * ส่วนที่ตัวจัดหน้าของแบบ วก. ใช้ร่วมกัน: ข้อมูลของเอกสาร และตัวอ่านค่าที่กรอก
 *
 * ตัวจัดหน้าของแต่ละแบบ (wk01.ts … wk13.ts) วางข้อความ เส้นประ ช่องทำเครื่องหมาย และเส้นตาราง
 * ตามพิกัดที่ถอดจากไฟล์ต้นฉบับของโรงเรียน แล้วพิมพ์ค่าที่กรอกทับบนเส้นประของช่องนั้น (ดู form-sheet.ts)
 *
 * ข้อ 40
 *   - ไม่มีชื่อบุคคลในโค้ด: ชื่อใต้เส้นลงชื่อมาจากค่าที่ผู้จัดทำกรอก หรือจากฐานข้อมูล (services/form-signers)
 *     ไม่ทราบชื่อ = วงเล็บกับเส้นประให้เขียนเอง
 *   - ตราครุฑ/ตราโรงเรียนมาจากไฟล์ใน assets/emblems เท่านั้น
 *   - ไม่มีลายมือชื่อ: เส้นลงชื่อเว้นไว้ให้ลงนามจริงหลังพิมพ์
 */
import 'server-only';
import {
  formFields,
  optionLabel,
  type AcademicFormDef,
  type FormRow,
  type FormValues,
} from '@/config/academic-forms';
import { formatDecimal } from '@/lib/utils/decimal';
import { formatThaiDate, formatThaiDateShort, thaiDateParts } from '@/lib/utils/thai-date';
import type { PdfApprovalEntry, PdfSigner } from '../form-parts';
import { t, tc, ts, type FormSheet, type Part } from '../form-sheet';

export interface FormPdfData {
  schoolName: string;
  /** ที่อยู่ของโรงเรียนสำหรับหัวหนังสือถึงบุคคลภายนอก (null = ใช้ที่อยู่ตามแบบของโรงเรียน) */
  schoolAddress: string | null;
  referenceNo: string;
  /** ลำดับการส่งของเอกสาร (1 = ส่งครั้งแรก) */
  contentVersion: number;
  /** ป้ายสถานะภาษาไทย เช่น “ฉบับร่าง” “อนุมัติ” */
  statusLabel: string;
  /** ลายน้ำ (null = ไม่มี) */
  watermark: string | null;
  values: FormValues;
  ownerName: string;
  signers: { departmentHead: PdfSigner; deputy: PdfSigner; director: PdfSigner };
  /** null = ยังไม่ได้ส่งเสนอ หรือแบบนี้ไม่มีขั้นตอนพิจารณา */
  approvals: PdfApprovalEntry[] | null;
}

export interface FormContext {
  def: AcademicFormDef;
  data: FormPdfData;
  /** ค่าข้อความของช่อง (ยังไม่กรอก = ข้อความว่าง) */
  v(key: string): string;
  /** ค่าตัวเลขคั่นหลักพัน — `fixed` = จำนวนตำแหน่งทศนิยมที่แสดงเสมอ */
  n(key: string, fixed?: number): string;
  /** ตัวเลือกของช่องแบบเลือกหลายข้อถูกเลือกอยู่หรือไม่ */
  has(key: string, option: string): boolean;
  /** แถวของตารางที่มีข้อมูล (ตัดแถวว่างของฉบับร่างออก) */
  rows(key: string): FormRow[];
  /** แถวของตารางที่แบบกำหนดแถวไว้ เรียงตามลำดับในแบบ */
  fixedRows(key: string): { key: string; label: string; row: FormRow }[];
  /** ป้ายของตัวเลือกที่เลือกในช่องแบบเลือกหนึ่งข้อ */
  label(key: string): string;
}

/** ตัวจัดหน้าของแบบ: วาดทุกหน้าของแบบลงบน sheet ตามพิกัดของต้นฉบับ */
export type FormRenderer = (sheet: FormSheet, context: FormContext) => void;

export function createContext(def: AcademicFormDef, data: FormPdfData): FormContext {
  const fields = new Map(formFields(def).map((field) => [field.key, field]));
  const v = (key: string) => {
    const value = data.values[key];
    return typeof value === 'string' ? value.trim() : '';
  };
  const tableRows = (key: string): FormRow[] => {
    const value = data.values[key];
    return Array.isArray(value)
      ? (value as unknown[]).filter((row): row is FormRow => typeof row === 'object' && row !== null)
      : [];
  };
  return {
    def,
    data,
    v,
    n: (key, fixed) => {
      const field = fields.get(key);
      const scale = field?.type === 'number' ? (field.decimals ?? 0) : 0;
      return v(key) ? formatDecimal(v(key), scale, fixed === undefined ? {} : { fixed }) : '';
    },
    has: (key, option) => {
      const value = data.values[key];
      return Array.isArray(value) && (value as unknown[]).includes(option);
    },
    rows: (key) => tableRows(key).filter((row) => Object.values(row).some((cell) => cell && cell.trim())),
    fixedRows: (key) => {
      const field = fields.get(key);
      const rows = tableRows(key);
      return field?.type === 'table' && field.fixedRows
        ? field.fixedRows.map((fixed, index) => ({ ...fixed, row: rows[index] ?? {} }))
        : [];
    },
    label: (key) => {
      const field = fields.get(key);
      return field?.type === 'choice' ? optionLabel(field.options, v(key)) : '';
    },
  };
}

/** วันที่ในช่องตาราง: 24 พ.ย. 2569 */
export const shortDate = (value: string | undefined) => (value ? formatThaiDateShort(value) : '');

/** วันที่เต็มในช่องเดียว: 24 พฤศจิกายน 2569 */
export const longDate = (value: string) => (value ? formatThaiDate(value) : '');

export interface DateParts {
  weekday: string;
  day: string;
  month: string;
  year: string;
}

const NO_DATE: DateParts = { weekday: '', day: '', month: '', year: '' };

/** ส่วนของวันที่สำหรับช่อง “วัน…ที่…เดือน…พ.ศ.…” ของแบบ (ยังไม่กรอก = ว่างทุกช่อง) */
export const dateParts = (value: string | null | undefined): DateParts => thaiDateParts(value) ?? NO_DATE;

/**
 * ชื่อโรงเรียนที่แบบพิมพ์สองบรรทัดใต้เส้นลงชื่อ: ตัดที่ช่องว่างสุดท้าย
 * (“ผู้อำนวยการโรงเรียน…” บรรทัดบน และส่วนท้ายของชื่อบรรทัดล่าง ตามแบบต้นฉบับ)
 */
export function schoolNameLines(name: string): [string, string] {
  const index = name.lastIndexOf(' ');
  return index < 0 ? [name, ''] : [name.slice(0, index), name.slice(index + 1)];
}

/**
 * ชื่อในวงเล็บใต้เส้นลงชื่อ ตามตำแหน่งของเส้นประ x0–x1 ในต้นฉบับ
 * ทราบชื่อ = “(ชื่อ)” จัดกึ่งกลางช่อง, ไม่ทราบ = วงเล็บกับเส้นประตามแบบ
 */
export function named(sheet: FormSheet, b: number, x0: number, x1: number, value: string | null | undefined, size?: number): void {
  sheet.name(b, (x0 + x1) / 2, value, x1 - x0, size);
}

/**
 * ชื่อในวงเล็บใต้เส้นลงชื่อ เมื่อวงเล็บของต้นฉบับไม่ได้อยู่ชิดเส้นประ
 * ทราบชื่อ = “(ชื่อ)” จัดกึ่งกลางที่ `cx`, ไม่ทราบ = พิมพ์ส่วนของต้นฉบับ (`blank`) ตามเดิม
 */
export function nameOr(
  sheet: FormSheet,
  b: number,
  cx: number,
  width: number,
  value: string | null | undefined,
  blank: readonly Part[],
  size?: number,
): void {
  if (value && value.trim()) sheet.name(b, cx, value, width, size);
  else sheet.line(b, ...blank);
}

/**
 * ข้อความที่ต้นฉบับเกลี่ยช่องไฟให้กว้าง x0–x1 และมีชื่อโรงเรียนจากการตั้งค่าอยู่ในข้อความ
 * ยาวใกล้เคียงต้นฉบับ (ต่างไม่เกิน 3%) = เกลี่ยให้ตรงช่วงเดิม, ต่างกว่านั้น = ระยะอักษรปกติ
 * (เริ่มที่ x0 หรือจัดกึ่งกลางช่วงเดิมเมื่อ `centered`)
 */
export function spread(
  sheet: FormSheet,
  x0: number,
  x1: number,
  text: string,
  options: { size?: number; bold?: boolean; centered?: boolean } = {},
): Part {
  const natural = sheet.measure(text, options.size, options.bold === true);
  if (Math.abs(natural - (x1 - x0)) <= (x1 - x0) * 0.03) return ts(x0, x1, text, options.size, options.bold === true);
  return options.centered ? tc((x0 + x1) / 2, text, options.size, options.bold === true) : t(x0, text, options.size, options.bold === true);
}
