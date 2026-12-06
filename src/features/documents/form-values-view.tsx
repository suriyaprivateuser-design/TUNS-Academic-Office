import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import {
  isFieldVisible,
  optionLabel,
  type AcademicFormDef,
  type FormFieldDef,
  type FormRow,
  type FormValues,
  type TableColumnDef,
  type TableFieldDef,
} from '@/config/academic-forms';
import { cn } from '@/lib/utils/cn';
import { formatDecimal } from '@/lib/utils/decimal';
import { formatThaiDate, formatThaiDateShort } from '@/lib/utils/thai-date';
import { isRowEmpty } from '@/schemas/forms/academic-forms';

const SPAN = { full: 'sm:col-span-6', half: 'sm:col-span-3', third: 'sm:col-span-2' } as const;

function cellText(column: TableColumnDef, value: string | undefined): string {
  if (!value) return '';
  switch (column.type) {
    case 'date':
      return formatThaiDateShort(value);
    case 'number':
      return formatDecimal(value, column.decimals ?? 0);
    case 'choice':
      return optionLabel(column.options ?? [], value) || value;
    default:
      return value;
  }
}

function ValuesTable({ field, rows }: { field: TableFieldDef; rows: FormRow[] }) {
  const fixed = field.fixedRows;
  const shown = fixed
    ? fixed.map((item, index) => ({ label: item.label, row: rows[index] ?? {} }))
    : rows.filter((row) => !isRowEmpty(row)).map((row, index) => ({ label: String(index + 1), row }));
  if (shown.length === 0) return <p className="text-label text-muted-foreground">ไม่มี{field.rowLabel}</p>;
  return (
    <div className="overflow-hidden rounded-[0.75rem] border border-border/70">
      <Table>
        <caption className="sr-only">{field.label}</caption>
        <TableHeader>
          <TableRow>
            <TableHead className={fixed ? undefined : 'w-12 text-right'}>{fixed ? 'รายการ' : 'ที่'}</TableHead>
            {field.columns.map((column) => (
              <TableHead key={column.key} className={column.type === 'number' ? 'text-right' : undefined}>
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <tbody>
          {shown.map(({ label, row }, index) => (
            <TableRow key={index}>
              <TableCell className={cn('align-top', fixed ? 'font-medium' : 'text-right text-muted-foreground tabular-nums')}>
                {label}
              </TableCell>
              {field.columns.map((column) => (
                <TableCell
                  key={column.key}
                  className={cn(
                    'align-top whitespace-pre-line',
                    column.type === 'number' && 'text-right tabular-nums',
                    column.type === 'date' && 'whitespace-nowrap',
                    (column.type === 'text' || column.type === 'longtext') && 'min-w-32 break-words',
                  )}
                >
                  {cellText(column, row[column.key]) || <span className="text-muted-foreground">–</span>}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </tbody>
      </Table>
    </div>
  );
}

function FieldValue({ field, values }: { field: Exclude<FormFieldDef, TableFieldDef>; values: FormValues }): ReactNode {
  const raw = values[field.key];
  if (field.type === 'checks') {
    const selected = (Array.isArray(raw) ? raw : []) as string[];
    const labels = field.options.filter((option) => selected.includes(option.value));
    if (labels.length === 0) return '–';
    return (
      <ul className="flex flex-col gap-1">
        {labels.map((option) => (
          <li key={option.value} className="flex items-start gap-2">
            <Check className="mt-1 size-4 shrink-0 text-success" strokeWidth={2} aria-hidden />
            {option.label}
          </li>
        ))}
      </ul>
    );
  }
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value) return '–';
  switch (field.type) {
    case 'date':
      return formatThaiDate(value);
    case 'time':
      return `${value.replace(':', '.')} น.`;
    case 'number':
      return `${formatDecimal(value, field.decimals ?? 0)}${field.unit ? ` ${field.unit}` : ''}`;
    case 'choice':
      return optionLabel(field.options, value) || value;
    default:
      return value;
  }
}

/**
 * เนื้อหาของเอกสารตามแบบ วก. แบบอ่านอย่างเดียว — ใช้ทั้งหน้ารายละเอียดและหน้าพิจารณาอนุมัติ
 * แสดงตามนิยามของแบบ: ช่องที่ถูกซ่อนตามเงื่อนไขของแบบไม่แสดง ช่องที่เว้นว่างแสดง “–”
 */
export function FormValuesView({ def, values }: { def: AcademicFormDef; values: FormValues }) {
  return (
    <div className="flex flex-col gap-6">
      {def.sections.map((section) => {
        const fields = section.fields.filter((field) => isFieldVisible(field, values));
        if (fields.length === 0) return null;
        return (
          <Card key={section.title}>
            <CardHeader>
              <CardTitle>{section.title}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-6">
                {fields.map((field) =>
                  field.type === 'table' ? (
                    <div key={field.key} className="flex min-w-0 flex-col gap-1.5 sm:col-span-6">
                      <dt className="text-caption text-muted-foreground">{field.label}</dt>
                      <dd>
                        <ValuesTable field={field} rows={(Array.isArray(values[field.key]) ? values[field.key] : []) as FormRow[]} />
                      </dd>
                    </div>
                  ) : (
                    <div key={field.key} className={cn('min-w-0', SPAN[field.width ?? 'full'])}>
                      <dt className="text-caption text-muted-foreground">{field.label}</dt>
                      <dd className="text-body whitespace-pre-line break-words">
                        <FieldValue field={field} values={values} />
                      </dd>
                    </div>
                  ),
                )}
              </dl>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
