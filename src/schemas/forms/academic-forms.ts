/**
 * การตรวจข้อมูลของแบบฟอร์มวิชาการ (วก.) — สร้างจากนิยามใน config/academic-forms
 *
 * ใช้ร่วมกันทั้งฝั่ง Client (แสดงข้อผิดพลาดทันที) และ Server (ตรวจซ้ำทุกครั้งก่อนบันทึก)
 *   - `parseFormValues`   ตรวจชนิดและความยาวของทุกช่อง ใช้ทุกครั้งที่บันทึก (ฉบับร่างเว้นช่องว่างได้)
 *   - `findFormIssues`    ตรวจความครบถ้วนก่อนส่ง (ช่องบังคับ จำนวนแถวขั้นต่ำ ลำดับวันที่)
 *   - `normalizeForSubmit` ตัดแถวว่างและค่าของช่องที่ถูกซ่อนออกก่อนบันทึกเป็นฉบับที่ส่ง
 *
 * ค่าทุกช่องเก็บเป็นข้อความ (รวมตัวเลข) เพื่อรักษาศูนย์นำหน้าและทศนิยมตามที่ผู้ใช้กรอก
 */
import { z } from 'zod';
import {
  formFields,
  isFieldVisible,
  type AcademicFormDef,
  type FormFieldDef,
  type FormRow,
  type FormValue,
  type FormValues,
  type PrefillKey,
  type TableColumnDef,
  type TableFieldDef,
} from '@/config/academic-forms';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** อักขระควบคุมที่ไม่ควรอยู่ในเอกสาร (คงการขึ้นบรรทัดใหม่และแท็บไว้) */
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export const DEFAULT_TEXT_LENGTH = 300;
export const DEFAULT_TEXTAREA_LENGTH = 2000;

function isRealDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const [year = 0, month = 0, day = 0] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const textSchema = (max: number) =>
  z
    .string()
    .transform((value) => value.replace(CONTROL, '').trim())
    .pipe(z.string().max(max, `ยาวเกิน ${max} ตัวอักษร`));

const dateSchema = z
  .string()
  .trim()
  .refine((value) => value === '' || isRealDate(value), 'วันที่ไม่ถูกต้อง');

const timeSchema = z
  .string()
  .trim()
  .refine((value) => value === '' || TIME.test(value), 'เวลาไม่ถูกต้อง (ชั่วโมง:นาที)');

function numberSchema(decimals: number, max: number | undefined) {
  const pattern = decimals > 0 ? new RegExp(`^\\d{1,9}(\\.\\d{1,${decimals}})?$`) : /^\d{1,9}$/;
  return z
    .preprocess(
      (value) =>
        typeof value === 'number' ? String(value) : typeof value === 'string' ? value.replace(/[,\s]/g, '') : value,
      z.string(),
    )
    .refine(
      (value) => value === '' || pattern.test(value),
      decimals > 0 ? `กรอกเป็นตัวเลข ทศนิยมไม่เกิน ${decimals} ตำแหน่ง` : 'กรอกเป็นจำนวนเต็ม',
    )
    .refine(
      (value) => value === '' || max === undefined || Number(value) <= max,
      `ต้องไม่เกิน ${max?.toLocaleString('th-TH')}`,
    );
}

const choiceSchema = (options: readonly { value: string }[]) =>
  z.string().refine((value) => value === '' || options.some((option) => option.value === value), 'ตัวเลือกไม่ถูกต้อง');

function columnSchema(column: TableColumnDef) {
  switch (column.type) {
    case 'text':
      return textSchema(column.maxLength ?? DEFAULT_TEXT_LENGTH);
    case 'longtext':
      return textSchema(column.maxLength ?? DEFAULT_TEXTAREA_LENGTH);
    case 'date':
      return dateSchema;
    case 'number':
      return numberSchema(column.decimals ?? 0, undefined);
    case 'choice':
      return choiceSchema(column.options ?? []);
  }
}

function tableSchema(field: TableFieldDef) {
  const row = z.object(
    Object.fromEntries(field.columns.map((column) => [column.key, columnSchema(column).default('')])),
  );
  const rows = z.array(row).max(field.maxRows, `เพิ่ม${field.rowLabel}ได้ไม่เกิน ${field.maxRows} รายการ`);
  const fixed = field.fixedRows;
  if (!fixed) return rows;
  // ตารางที่แบบกำหนดแถวไว้: จำนวนแถวต้องเท่ากับที่แบบกำหนดเสมอ
  return rows.transform((list) =>
    fixed.map((_, index) => list[index] ?? Object.fromEntries(field.columns.map((column) => [column.key, '']))),
  );
}

function fieldSchema(field: FormFieldDef): z.ZodType {
  switch (field.type) {
    case 'text':
      return textSchema(field.maxLength ?? DEFAULT_TEXT_LENGTH).default('');
    case 'textarea':
      return textSchema(field.maxLength ?? DEFAULT_TEXTAREA_LENGTH).default('');
    case 'date':
      return dateSchema.default('');
    case 'time':
      return timeSchema.default('');
    case 'number':
      return numberSchema(field.decimals ?? 0, field.max).default('');
    case 'choice':
      return choiceSchema(field.options).default('');
    case 'checks':
      return z
        .array(z.string())
        .max(field.options.length * 2)
        .refine(
          (values) => values.every((value) => field.options.some((option) => option.value === value)),
          'ตัวเลือกไม่ถูกต้อง',
        )
        .transform((values) => field.options.map((option) => option.value).filter((value) => values.includes(value)))
        .default([]);
    case 'table':
      return tableSchema(field).default([]);
  }
}

const schemaCache = new Map<string, z.ZodType>();

function schemaOf(def: AcademicFormDef): z.ZodType {
  let schema = schemaCache.get(def.id);
  if (!schema) {
    schema = z.object(Object.fromEntries(formFields(def).map((field) => [field.key, fieldSchema(field)])));
    schemaCache.set(def.id, schema);
  }
  return schema;
}

export type ParsedForm =
  | { ok: true; values: FormValues }
  | { ok: false; fieldErrors: Record<string, string> };

/** ตรวจชนิดและความยาวของค่าทุกช่อง — คีย์ที่ไม่อยู่ในนิยามของแบบถูกตัดทิ้ง */
export function parseFormValues(def: AcademicFormDef, input: unknown): ParsedForm {
  const parsed = schemaOf(def).safeParse(input ?? {});
  if (parsed.success) return { ok: true, values: parsed.data as FormValues };
  const fieldErrors: Record<string, string> = {};
  for (const issue of parsed.error.issues) fieldErrors[issue.path.join('.')] ??= issue.message;
  return { ok: false, fieldErrors };
}

export function isRowEmpty(row: FormRow): boolean {
  return Object.values(row).every((value) => !value || !value.trim());
}

function isEmpty(value: FormValue | undefined): boolean {
  if (value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  return value.length === 0;
}

export interface FormIssue {
  /** คีย์ของช่อง — ช่องในตารางใช้รูป `ตาราง.ลำดับแถว.คอลัมน์` */
  field: string;
  message: string;
}

/** ข้อที่ยังไม่ครบสำหรับการ “ส่ง” เรียงตามลำดับช่องในแบบ */
export function findFormIssues(def: AcademicFormDef, values: FormValues): FormIssue[] {
  const issues: FormIssue[] = [];
  for (const field of formFields(def)) {
    if (!isFieldVisible(field, values)) continue;
    const value = values[field.key];
    if (field.type === 'table') {
      const rows = (Array.isArray(value) ? value : []) as FormRow[];
      const filled = rows
        .map((row, index) => ({ row, index }))
        .filter(({ row }) => typeof row === 'object' && !isRowEmpty(row));
      if (!field.fixedRows && filled.length < (field.minRows ?? 0)) {
        issues.push({
          field: field.key,
          message: `กรุณาเพิ่ม${field.rowLabel}อย่างน้อย ${field.minRows} รายการ`,
        });
      }
      for (const { row, index } of filled) {
        for (const column of field.columns) {
          if (column.required && !row[column.key]?.trim()) {
            issues.push({
              field: `${field.key}.${index}.${column.key}`,
              message: `กรุณากรอก${column.label} (${field.rowLabel}ที่ ${index + 1})`,
            });
          }
        }
      }
      continue;
    }
    if (field.required && isEmpty(value)) {
      issues.push({
        field: field.key,
        message: `${field.type === 'choice' || field.type === 'checks' || field.type === 'date' ? 'กรุณาเลือก' : 'กรุณากรอก'}${field.label}`,
      });
    }
  }
  for (const [startKey, endKey] of def.dateOrder ?? []) {
    const start = values[startKey];
    const end = values[endKey];
    if (typeof start === 'string' && typeof end === 'string' && start && end && end < start) {
      issues.push({ field: endKey, message: 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' });
    }
  }
  return issues;
}

/** เตรียมค่าสำหรับฉบับที่ส่ง: ตัดแถวว่างของตาราง และล้างค่าของช่องที่ถูกซ่อน (ไม่ให้ค่าค้างไปปรากฏในเอกสาร) */
export function normalizeForSubmit(def: AcademicFormDef, values: FormValues): FormValues {
  const result: FormValues = {};
  for (const field of formFields(def)) {
    const value = values[field.key];
    const visible = isFieldVisible(field, values);
    if (field.type === 'table') {
      const rows = (Array.isArray(value) ? value : []) as FormRow[];
      result[field.key] = !visible ? [] : field.fixedRows ? rows : rows.filter((row) => !isRowEmpty(row));
    } else if (field.type === 'checks') {
      result[field.key] = visible && Array.isArray(value) ? (value as string[]) : [];
    } else {
      result[field.key] = visible && typeof value === 'string' ? value : '';
    }
  }
  return result;
}

function emptyRow(field: TableFieldDef): FormRow {
  return Object.fromEntries(field.columns.map((column) => [column.key, '']));
}

/** ค่าเริ่มต้นของฟอร์มใหม่ — เติมข้อมูลของผู้จัดทำให้ตาม `prefill` ของแต่ละช่อง */
export function emptyFormValues(
  def: AcademicFormDef,
  prefill: Partial<Record<PrefillKey, string | null>> = {},
): FormValues {
  const values: FormValues = {};
  for (const field of formFields(def)) {
    const suggested = field.prefill ? (prefill[field.prefill] ?? '') : '';
    switch (field.type) {
      case 'table':
        values[field.key] = field.fixedRows
          ? field.fixedRows.map(() => emptyRow(field))
          : Array.from({ length: Math.min(field.minRows ?? 0, 1) }, () => emptyRow(field));
        break;
      case 'checks':
        values[field.key] = [];
        break;
      case 'choice':
        values[field.key] = field.options.some((option) => option.value === suggested) ? suggested : '';
        break;
      default:
        values[field.key] = suggested;
    }
  }
  return values;
}
