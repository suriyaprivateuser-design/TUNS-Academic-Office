/**
 * ส่วนที่ตัวจัดหน้าของแบบ วก. ใช้ร่วมกัน: ข้อมูลของเอกสาร ตัวอ่านค่า หัว “บันทึกข้อความ” และช่องลงนาม
 *
 * ข้อ 40
 *   - ไม่มีชื่อบุคคลในโค้ด: ชื่อใต้เส้นลงชื่อมาจากค่าที่ผู้จัดทำกรอก หรือจากฐานข้อมูล (services/form-signers)
 *   - ไม่วาดตราครุฑ/ตราโรงเรียน: แบบ “บันทึกข้อความ” เว้นพื้นที่ตราไว้ว่าง
 *   - ไม่มีลายมือชื่อ: เส้นลงชื่อเว้นไว้ให้ลงนามจริงหลังพิมพ์
 */
import 'server-only';
import {
  formFields,
  optionLabel,
  type AcademicFormDef,
  type FormOption,
  type FormRow,
  type FormValues,
} from '@/config/academic-forms';
import { formatDecimal } from '@/lib/utils/decimal';
import { formatThaiDate, formatThaiDateShort } from '@/lib/utils/thai-date';
import type { Inline, PdfBuilder, SignatureOptions } from '../builder';
import { decisionNote, nowrap, type PdfApprovalEntry, type PdfSigner } from '../form-parts';

export interface FormPdfData {
  schoolName: string;
  /** ที่อยู่ของโรงเรียนสำหรับหัวหนังสือถึงบุคคลภายนอก (null = เว้นให้กรอก — ระบบไม่สมมติที่อยู่) */
  schoolAddress: string | null;
  referenceNo: string;
  /** ลำดับการส่งของเอกสาร (1 = ส่งครั้งแรก) */
  contentVersion: number;
  /** ป้ายสถานะภาษาไทย เช่น “ฉบับร่าง” “อนุมัติ” */
  statusLabel: string;
  /** ลายน้ำ (null = เอกสารที่เสร็จสมบูรณ์แล้ว) */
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

export interface FormRenderer {
  landscape?: boolean;
  render(pdf: PdfBuilder, context: FormContext): void;
}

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

/** วันที่ในช่องตาราง: 24 พ.ย. 2569 (ไม่ตัดกลางบรรทัด) */
export const shortDate = (value: string | undefined) => (value ? nowrap(formatThaiDateShort(value)) : '');

/** วันที่เต็มในประโยค: 24 พฤศจิกายน 2569 */
export const longDate = (value: string) => (value ? formatThaiDate(value) : '');

/** จำนวนแถวว่างของตารางเมื่อยังไม่มีข้อมูล — เอกสารที่มีข้อมูลแล้วไม่เว้นแถวว่างท้ายตาราง (กันการเขียนเพิ่มภายหลัง) */
export const blankRows = (rows: readonly unknown[], count: number) => (rows.length > 0 ? 0 : count);

/** รายการช่องทำเครื่องหมายเรียงต่อกันในบรรทัด */
export function checkList(
  options: readonly FormOption[],
  isChecked: (value: string) => boolean,
  round = false,
): Inline[] {
  return options.flatMap((option, index): Inline[] => [
    { check: isChecked(option.value), round },
    ` ${option.label}${index < options.length - 1 ? '    ' : ''}`,
  ]);
}

/**
 * หัว “บันทึกข้อความ” ตามแบบหนังสือภายใน
 * พื้นที่ตราครุฑที่มุมซ้ายบนเว้นว่างไว้ — ระบบไม่วาดตราขึ้นเอง (ข้อ 40)
 */
export function memoHeader(
  pdf: PdfBuilder,
  context: FormContext,
  input: { no: string; date: string; subject: readonly Inline[]; subjectMore?: readonly (readonly Inline[])[] },
): void {
  const { schoolName } = context.data;
  pdf.tag(context.def.code);
  pdf.space(2);
  pdf.text('บันทึกข้อความ', { size: 22, bold: true, align: 'center', after: 8 });
  pdf.flow([{ bold: 'ส่วนราชการ' }, '  ', { value: schoolName, min: 300, fill: true }]);
  pdf.flow([
    { bold: 'ที่' },
    '  ',
    { value: input.no, min: 200 },
    { bold: 'วันที่' },
    '  ',
    { value: longDate(input.date), min: 150, fill: true },
  ]);
  pdf.flow([{ bold: 'เรื่อง' }, '  ', ...input.subject]);
  for (const line of input.subjectMore ?? []) pdf.flow(line, { indent: 72 });
  pdf.space(6);
  pdf.flow([{ bold: 'เรียน' }, `  ผู้อำนวยการ${schoolName}`], { after: 6 });
}

/** ช่องลงชื่อของผู้พิจารณา (ชื่อจากฐานข้อมูล) พร้อมบันทึกผลการพิจารณาจากระบบ */
export function signerBlock(pdf: PdfBuilder, signer: PdfSigner, options: SignatureOptions): void {
  pdf.signature({ ...options, name: signer.name });
  decisionNote(pdf, signer);
}

/** ช่องความเห็นของผู้พิจารณา: ความเห็นที่บันทึกในระบบ หรือเส้นประให้เขียนเอง */
export function opinionBlock(
  pdf: PdfBuilder,
  title: string,
  signer: PdfSigner,
  options: SignatureOptions,
  lines = 2,
): void {
  pdf.text(title, { size: 11, bold: true, after: 1 });
  pdf.filled(signer.comment, lines, { size: 11 });
  signerBlock(pdf, signer, options);
}

/** ช่องลงชื่อชิดขวา (ครึ่งหน้ากระดาษ) ตามแบบหนังสือราชการ */
export function rightSignature(pdf: PdfBuilder, options: SignatureOptions, height = 84): void {
  pdf.columns([() => undefined, (column) => column.signature(options)], { gap: 0, height });
}
