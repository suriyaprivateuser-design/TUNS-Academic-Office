'use client';

import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { FormField, FormValidationMessage } from '@/components/shared/form-field';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input, Textarea } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import type {
  FormFieldDef,
  FormOption,
  FormRow,
  FormValue,
  TableColumnDef,
  TableFieldDef,
} from '@/config/academic-forms';
import { cn } from '@/lib/utils/cn';
import { formatThaiDate } from '@/lib/utils/thai-date';
import { DEFAULT_TEXTAREA_LENGTH, DEFAULT_TEXT_LENGTH, isRowEmpty } from '@/schemas/forms/academic-forms';

/** id ของช่องกรอกในหน้า จากคีย์ของช่อง (ช่องในตารางใช้รูป `ตาราง.ลำดับแถว.คอลัมน์`) */
export const fieldDomId = (baseId: string, key: string) => `${baseId}-${key.replace(/\./g, '-')}`;

const SPAN = { full: 'sm:col-span-6', half: 'sm:col-span-3', third: 'sm:col-span-2' } as const;

/** รับเฉพาะตัวเลขและจุดทศนิยมตามจำนวนตำแหน่งที่ช่องกำหนด (ค่าที่เก็บเป็นข้อความเสมอ เพื่อรักษาสิ่งที่ผู้ใช้กรอก) */
function cleanNumber(raw: string, decimals: number): string {
  const value = raw.replace(/[^\d.]/g, '');
  const [whole = '', ...rest] = value.split('.');
  if (decimals === 0 || rest.length === 0) return whole.slice(0, 9);
  return `${whole.slice(0, 9)}.${rest.join('').slice(0, decimals)}`;
}

interface ControlDef {
  type: 'text' | 'textarea' | 'longtext' | 'number' | 'date' | 'time' | 'choice';
  options?: readonly FormOption[];
  maxLength?: number;
  decimals?: number;
  max?: number;
  unit?: string;
  rows?: number;
  placeholder?: string;
}

/** ช่องกรอกหนึ่งช่อง (ใช้ทั้งช่องเดี่ยวและช่องในตาราง) */
function Control({
  id,
  def,
  value,
  invalid,
  describedBy,
  onChange,
}: {
  id: string;
  def: ControlDef;
  value: string;
  invalid: boolean;
  describedBy: string | undefined;
  onChange: (value: string) => void;
}) {
  const common = { id, 'aria-invalid': invalid || undefined, 'aria-describedby': describedBy };
  switch (def.type) {
    case 'textarea':
    case 'longtext':
      return (
        <Textarea
          {...common}
          rows={def.rows ?? (def.type === 'longtext' ? 2 : 3)}
          maxLength={def.maxLength ?? DEFAULT_TEXTAREA_LENGTH}
          placeholder={def.placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      );
    case 'number':
      return (
        <div className="relative">
          <Input
            {...common}
            inputMode={def.decimals ? 'decimal' : 'numeric'}
            autoComplete="off"
            placeholder={def.placeholder}
            className={cn('tabular-nums', def.unit && 'pr-14')}
            value={value}
            onChange={(event) => onChange(cleanNumber(event.target.value, def.decimals ?? 0))}
          />
          {def.unit ? (
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-label text-muted-foreground">
              {def.unit}
            </span>
          ) : null}
        </div>
      );
    case 'date':
      return <Input {...common} type="date" value={value} onChange={(event) => onChange(event.target.value)} />;
    case 'time':
      return <Input {...common} type="time" value={value} onChange={(event) => onChange(event.target.value)} />;
    case 'choice':
      return (
        <Select {...common} value={value} onChange={(event) => onChange(event.target.value)}>
          <option value="">– เลือก –</option>
          {(def.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </Select>
      );
    default:
      return (
        <Input
          {...common}
          autoComplete="off"
          maxLength={def.maxLength ?? DEFAULT_TEXT_LENGTH}
          placeholder={def.placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      );
  }
}

/** วันที่ที่เลือกเป็นปี ค.ศ. ในตัวเลือกของเบราว์เซอร์ — แสดงแบบไทย (พ.ศ.) กำกับไว้ให้ตรวจได้ทันที */
const dateHint = (type: ControlDef['type'], value: string) =>
  type === 'date' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatThaiDate(value) : null;

/** กลุ่มตัวเลือก (เลือกหนึ่งข้อ/หลายข้อ) — ใช้ fieldset + legend ให้โปรแกรมอ่านหน้าจออ่านคำถามก่อนตัวเลือก */
function OptionGroup({
  id,
  field,
  error,
  children,
}: {
  id: string;
  field: FormFieldDef;
  error: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <fieldset
      id={id}
      tabIndex={-1}
      aria-invalid={Boolean(error) || undefined}
      aria-describedby={error ? `${id}-error` : field.help ? `${id}-hint` : undefined}
      className={cn('flex min-w-0 flex-col gap-2 focus-visible:outline-none', SPAN[field.width ?? 'full'])}
    >
      <legend className="mb-2 text-label font-medium text-foreground">
        {field.label}
        {field.required ? <span className="ml-1 text-caption font-normal text-accent">(จำเป็น)</span> : null}
      </legend>
      {children}
      {error ? (
        <FormValidationMessage id={`${id}-error`}>{error}</FormValidationMessage>
      ) : field.help ? (
        <p id={`${id}-hint`} className="text-caption text-muted-foreground">
          {field.help}
        </p>
      ) : null}
    </fieldset>
  );
}

function columnSpan(column: TableColumnDef): string {
  if (column.type === 'longtext') return SPAN.full;
  if (column.type !== 'text' || (column.maxLength !== undefined && column.maxLength <= 20)) return SPAN.third;
  return SPAN.half;
}

type RowsUpdate = FormRow[] | ((rows: FormRow[]) => FormRow[]);

function TableEditor({
  baseId,
  field,
  rows,
  errors,
  onChange,
}: {
  baseId: string;
  field: TableFieldDef;
  rows: FormRow[];
  errors: Record<string, string>;
  onChange: (update: RowsUpdate) => void;
}) {
  const id = fieldDomId(baseId, field.key);
  const tableError = errors[field.key];
  const emptyRow = (): FormRow => Object.fromEntries(field.columns.map((column) => [column.key, '']));
  const setCell = (index: number, key: string, value: string) =>
    onChange((current) => current.map((row, position) => (position === index ? { ...row, [key]: value } : row)));

  // ป้ายของช่องซ้ำกันทุกแถว — ครอบแต่ละแถวด้วยกลุ่มที่มีชื่อ ให้โปรแกรมอ่านหน้าจอบอกได้ว่าอยู่แถวใด
  const cells = (row: FormRow, index: number, rowName: string) => (
    <div role="group" aria-label={rowName} className="grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-6">
      {field.columns.map((column) => {
        const key = `${field.key}.${index}.${column.key}`;
        const cellId = fieldDomId(baseId, key);
        const error = errors[key];
        const value = row[column.key] ?? '';
        const hint = dateHint(column.type, value);
        return (
          <FormField
            key={column.key}
            id={cellId}
            label={column.label}
            required={column.required}
            error={error}
            hint={hint}
            className={columnSpan(column)}
          >
            <Control
              id={cellId}
              def={column}
              value={value}
              invalid={Boolean(error)}
              describedBy={error ? `${cellId}-error` : hint ? `${cellId}-hint` : undefined}
              onChange={(next) => setCell(index, column.key, next)}
            />
          </FormField>
        );
      })}
    </div>
  );

  if (field.fixedRows) {
    return (
      <div className={cn('flex min-w-0 flex-col gap-2', SPAN.full)}>
        <p className="text-label font-medium">{field.label}</p>
        {field.help ? <p className="text-caption text-muted-foreground">{field.help}</p> : null}
        <div className="overflow-hidden rounded-[0.75rem] border border-border/80">
          {field.fixedRows.map((fixed, index) => (
            <div
              key={fixed.key}
              className="grid gap-x-5 gap-y-2 border-b border-border/70 p-4 last:border-b-0 lg:grid-cols-[minmax(0,12rem)_1fr]"
            >
              <p className="text-label font-semibold lg:pt-8">{fixed.label}</p>
              {cells(rows[index] ?? {}, index, fixed.label)}
            </div>
          ))}
        </div>
      </div>
    );
  }

  const full = rows.length >= field.maxRows;
  const add = () => {
    const index = rows.length;
    onChange((current) => (current.length >= field.maxRows ? current : [...current, emptyRow()]));
    // ย้ายโฟกัสไปช่องแรกของแถวใหม่ เพื่อกรอกต่อได้ทันทีด้วยคีย์บอร์ด
    const first = field.columns[0];
    if (first) {
      requestAnimationFrame(() =>
        document.getElementById(fieldDomId(baseId, `${field.key}.${index}.${first.key}`))?.focus(),
      );
    }
  };
  const remove = (index: number) => {
    const removed = rows[index];
    onChange((current) => current.filter((_, position) => position !== index));
    if (removed && !isRowEmpty(removed)) {
      toast(`ลบ${field.rowLabel}ที่ ${index + 1} แล้ว`, {
        action: {
          label: 'เลิกทำ',
          onClick: () =>
            onChange((current) =>
              current.length >= field.maxRows
                ? current
                : [...current.slice(0, index), removed, ...current.slice(index)],
            ),
        },
      });
    }
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', SPAN.full)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-label font-medium">
          {field.label}
          {field.minRows ? <span className="ml-1 text-caption font-normal text-accent">(จำเป็น)</span> : null}
        </p>
        <p className="text-caption text-muted-foreground tabular-nums">
          {rows.length}/{field.maxRows} รายการ
        </p>
      </div>
      {field.help ? <p className="-mt-2 text-caption text-muted-foreground">{field.help}</p> : null}
      {rows.length === 0 ? (
        <p className="rounded-[0.75rem] border border-dashed border-border-strong px-4 py-5 text-center text-label text-muted-foreground">
          ยังไม่มี{field.rowLabel}
        </p>
      ) : (
        <ol className="flex flex-col gap-3">
          {rows.map((row, index) => (
            <li key={index} className="rounded-[0.75rem] border border-border/80 bg-surface-subtle/50 p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <p className="text-label font-semibold">
                  {field.rowLabel}ที่ {index + 1}
                </p>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`ลบ${field.rowLabel}ที่ ${index + 1}`}
                  onClick={() => remove(index)}
                >
                  <Trash2 className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                </Button>
              </div>
              {cells(row, index, `${field.rowLabel}ที่ ${index + 1}`)}
            </li>
          ))}
        </ol>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          id={id}
          variant="secondary"
          size="sm"
          onClick={add}
          disabled={full}
          aria-describedby={tableError ? `${id}-error` : undefined}
        >
          <Plus className="size-4" strokeWidth={2} aria-hidden />
          เพิ่ม{field.rowLabel}
        </Button>
        {full ? <p className="text-caption text-muted-foreground">ครบจำนวนสูงสุดแล้ว</p> : null}
      </div>
      {tableError ? <FormValidationMessage id={`${id}-error`}>{tableError}</FormValidationMessage> : null}
    </div>
  );
}

/** ช่องกรอกหนึ่งช่องของแบบ ตามชนิดที่นิยามไว้ในทะเบียนแบบฟอร์ม */
export function FormFieldControl({
  baseId,
  field,
  value,
  errors,
  onChange,
}: {
  baseId: string;
  field: FormFieldDef;
  value: FormValue | undefined;
  /** ข้อความผิดพลาดตามคีย์ของช่อง (รวมช่องในตาราง) */
  errors: Record<string, string>;
  onChange: (update: FormValue | ((current: FormValue | undefined) => FormValue)) => void;
}) {
  const id = fieldDomId(baseId, field.key);
  const error = errors[field.key];

  if (field.type === 'table') {
    const rows = (Array.isArray(value) ? value : []) as FormRow[];
    return (
      <TableEditor
        baseId={baseId}
        field={field}
        rows={rows}
        errors={errors}
        onChange={(update) =>
          onChange((current) => {
            const list = (Array.isArray(current) ? current : []) as FormRow[];
            return typeof update === 'function' ? update(list) : update;
          })
        }
      />
    );
  }

  if (field.type === 'checks') {
    const selected = (Array.isArray(value) ? value : []) as string[];
    return (
      <OptionGroup id={id} field={field} error={error}>
        <div className="flex flex-col gap-2.5">
          {field.options.map((option) => (
            <label key={option.value} className="flex cursor-pointer items-start gap-2.5 text-label">
              <Checkbox
                className="mt-0.5"
                checked={selected.includes(option.value)}
                onCheckedChange={(checked) =>
                  onChange(
                    checked === true
                      ? [...selected.filter((item) => item !== option.value), option.value]
                      : selected.filter((item) => item !== option.value),
                  )
                }
              />
              {option.label}
            </label>
          ))}
        </div>
      </OptionGroup>
    );
  }

  const text = typeof value === 'string' ? value : '';

  // ตัวเลือกไม่กี่ข้อแสดงให้เห็นครบและกดได้ในครั้งเดียว ตัวเลือกจำนวนมาก (เช่น เดือน) ใช้รายการแบบเลื่อนลง
  if (field.type === 'choice' && field.options.length <= 4) {
    return (
      <OptionGroup id={id} field={field} error={error}>
        <div className="flex flex-wrap gap-2">
          {field.options.map((option) => {
            const checked = text === option.value;
            return (
              <label
                key={option.value}
                className={cn(
                  'flex min-h-10 cursor-pointer items-center rounded-control border px-4 py-2 text-label transition-colors duration-150',
                  'has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-accent/20',
                  checked
                    ? 'border-accent bg-accent-soft font-semibold text-accent'
                    : 'border-border-strong text-muted-foreground hover:text-foreground',
                )}
              >
                <input
                  type="radio"
                  name={id}
                  value={option.value}
                  checked={checked}
                  onChange={() => onChange(option.value)}
                  className="sr-only"
                />
                {option.label}
              </label>
            );
          })}
        </div>
      </OptionGroup>
    );
  }

  const hint = dateHint(field.type, text) ?? field.help;
  return (
    <FormField
      id={id}
      label={field.label}
      required={field.required}
      error={error}
      hint={hint}
      className={SPAN[field.width ?? 'full']}
    >
      <Control
        id={id}
        def={field}
        value={text}
        invalid={Boolean(error)}
        describedBy={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={onChange}
      />
    </FormField>
  );
}
