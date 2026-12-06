import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_FORMS,
  FORM_IDS,
  formFields,
  getAcademicForm,
  isFieldVisible,
  type AcademicFormDef,
  type FormValues,
} from '@/config/academic-forms';
import {
  emptyFormValues,
  findFormIssues,
  normalizeForSubmit,
  parseFormValues,
} from '@/schemas/forms/academic-forms';

function form(id: string): AcademicFormDef {
  const def = getAcademicForm(id);
  if (!def) throw new Error(`unknown form ${id}`);
  return def;
}

function parsed(def: AcademicFormDef, input: unknown): FormValues {
  const result = parseFormValues(def, input);
  if (!result.ok) throw new Error(`expected valid values: ${JSON.stringify(result.fieldErrors)}`);
  return result.values;
}

describe('academic form registry', () => {
  it('covers the 13 school forms in order, each with a unique code', () => {
    expect(ACADEMIC_FORMS.map((def) => def.id)).toEqual([...FORM_IDS]);
    expect(ACADEMIC_FORMS.map((def) => def.code)).toEqual(
      Array.from({ length: 13 }, (_, index) => `วก.${index + 1}`),
    );
    expect(ACADEMIC_FORMS.map((def) => def.no)).toEqual(Array.from({ length: 13 }, (_, index) => index + 1));
  });

  it('has unique field keys per form, and conditions that point at real fields', () => {
    for (const def of ACADEMIC_FORMS) {
      const fields = formFields(def);
      const keys = fields.map((field) => field.key);
      expect(new Set(keys).size, `${def.code} has duplicate keys`).toBe(keys.length);
      for (const field of fields) {
        if (field.showWhen) {
          const target = fields.find((item) => item.key === field.showWhen?.key);
          expect(target, `${def.code}.${field.key} depends on a missing field`).toBeDefined();
          expect(target?.type === 'choice' || target?.type === 'checks').toBe(true);
          if (target?.type === 'choice' || target?.type === 'checks') {
            expect(target.options.map((option) => option.value)).toContain(field.showWhen.equals);
          }
        }
        if (field.type === 'table') {
          const columns = field.columns.map((column) => column.key);
          expect(new Set(columns).size, `${def.code}.${field.key} has duplicate columns`).toBe(columns.length);
          if (field.fixedRows) expect(field.maxRows).toBe(field.fixedRows.length);
        }
      }
      for (const [start, end] of def.dateOrder ?? []) {
        expect(keys).toContain(start);
        expect(keys).toContain(end);
      }
    }
  });

  it('routes วก.3 to the class leave system instead of a generic form', () => {
    expect(form('wk03').linked?.path).toBe('/class-leave/new');
    expect(form('wk03').sections).toHaveLength(0);
  });

  it('keeps the names of real people out of the definitions', () => {
    // ชื่อใต้เส้นลงชื่อมาจากฐานข้อมูล — นิยามของแบบต้องไม่มีคำนำหน้าชื่อบุคคลตามด้วยชื่อ
    const source = JSON.stringify(ACADEMIC_FORMS);
    expect(source).not.toMatch(/(นางสาว|นาง|นาย)[ก-๙]{2,}\s[ก-๙]{2,}/);
  });
});

describe('form values', () => {
  it('starts a new form from the author profile', () => {
    const values = emptyFormValues(form('wk01'), {
      displayName: 'ครูทดสอบ ระบบ',
      departmentName: 'วิทยาศาสตร์และเทคโนโลยี',
    });
    expect(values).toMatchObject({
      requesterName: 'ครูทดสอบ ระบบ',
      departmentName: 'วิทยาศาสตร์และเทคโนโลยี',
      reason: '',
      duties: [],
    });
    expect(values.exchanges).toHaveLength(1);
    // ช่องเลือกรับค่าเริ่มต้นเฉพาะค่าที่เป็นตัวเลือกจริง
    expect(emptyFormValues(form('wk06'), { semester: '2' }).semester).toBe('2');
    expect(emptyFormValues(form('wk06'), { semester: '9' }).semester).toBe('');
    expect(emptyFormValues(form('wk13')).participants).toHaveLength(4);
  });

  it('keeps values as text, strips unknown keys and control characters', () => {
    const values = parsed(form('wk07'), {
      competition: '  การแข่งขัน\u0007ทักษะวิชาการ  ',
      budgetAmount: '1,250.50',
      memoNo: '007/2569',
      injected: '=HYPERLINK("https://example.invalid")',
    });
    expect(values.competition).toBe('การแข่งขันทักษะวิชาการ');
    expect(values.budgetAmount).toBe('1250.50');
    expect(values.memoNo).toBe('007/2569');
    expect(values).not.toHaveProperty('injected');
    expect(values.details).toBe('');
  });

  it('rejects values of the wrong shape with a message per field', () => {
    const result = parseFormValues(form('wk01'), {
      reason: 'holiday',
      startDate: '2026-02-30',
      totalDays: '1.55',
      requesterName: 'ก'.repeat(301),
      exchanges: [{ fromDate: '07/12/2569' }],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(Object.keys(result.fieldErrors).sort()).toEqual(
      ['exchanges.0.fromDate', 'reason', 'requesterName', 'startDate', 'totalDays'].sort(),
    );
  });

  it('limits the number of table rows and normalises fixed tables', () => {
    const tooMany = parseFormValues(form('wk01'), { exchanges: Array.from({ length: 21 }, () => ({})) });
    expect(tooMany.ok).toBe(false);
    const fixed = parsed(form('wk13'), { budget: [{ plan: '1000', actual: '900.50' }] });
    expect(fixed.budget).toHaveLength(5);
    expect((fixed.budget as Record<string, string>[])[0]).toEqual({ plan: '1000', actual: '900.50' });
  });

  it('reports what is missing before a form can be submitted', () => {
    const def = form('wk01');
    const empty = parsed(def, {});
    const issues = findFormIssues(def, empty);
    expect(issues.map((issue) => issue.field)).toEqual([
      'requesterName',
      'departmentName',
      'reason',
      'startDate',
      'endDate',
      'totalDays',
      'exchanges',
    ]);
    // “เรื่อง” บังคับเฉพาะเมื่อเลือกไปราชการ
    const official = parsed(def, { reason: 'official' });
    expect(findFormIssues(def, official).map((issue) => issue.field)).toContain('topic');
    const leave = parsed(def, { reason: 'leave' });
    expect(findFormIssues(def, leave).map((issue) => issue.field)).not.toContain('topic');
  });

  it('checks required columns of filled rows and the order of dates', () => {
    const def = form('wk01');
    const values = parsed(def, {
      requesterName: 'ครูทดสอบ ระบบ',
      departmentName: 'ภาษาไทย',
      reason: 'leave',
      startDate: '2026-12-10',
      endDate: '2026-12-09',
      totalDays: '1',
      exchanges: [{}, { fromCourse: 'ท31101 ภาษาไทย', fromDate: '2026-12-10' }],
    });
    expect(findFormIssues(def, values)).toEqual([
      { field: 'exchanges.1.partnerName', message: 'กรุณากรอกชื่อครูผู้รับแลกเปลี่ยน (รายการแลกเปลี่ยนที่ 2)' },
      { field: 'endDate', message: 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม' },
    ]);
  });

  it('drops empty rows and values of hidden fields from the submitted copy', () => {
    const def = form('wk01');
    const values = parsed(def, {
      reason: 'leave',
      topic: 'ค่าที่ค้างจากตอนเลือกไปราชการ',
      exchanges: [{}, { fromCourse: 'ท31101', fromDate: '2026-12-10', partnerName: 'ครูอีกท่าน' }, {}],
    });
    const topic = formFields(def).find((field) => field.key === 'topic');
    expect(topic && isFieldVisible(topic, values)).toBe(false);
    const submitted = normalizeForSubmit(def, values);
    expect(submitted.topic).toBe('');
    expect(submitted.exchanges).toHaveLength(1);
  });

  it('shows the topic blocks of วก.12 only for the topics being reported', () => {
    const def = form('wk12');
    const values = parsed(def, { topics: ['midterm'], teacherTotal: '12' });
    const visible = formFields(def)
      .filter((field) => isFieldVisible(field, values))
      .map((field) => field.key);
    expect(visible).toContain('midtermComplete');
    expect(visible).not.toContain('attendanceComplete');
    expect(visible).not.toContain('month');
    expect(findFormIssues(def, values).map((issue) => issue.field)).toEqual(
      expect.arrayContaining(['midtermComplete', 'midtermIncomplete']),
    );
  });

  it('builds a document subject from the entered values', () => {
    expect(form('wk02').subject(parsed(form('wk02'), { purpose: 'students', activity: 'ค่ายวิทยาศาสตร์' }))).toBe(
      'ขออนุญาตพานักเรียนไปนอกสถานศึกษา ค่ายวิทยาศาสตร์',
    );
    expect(form('wk09').subject(parsed(form('wk09'), { unitName: 'ภาษาไทย', month: '12', year: '2569' }))).toBe(
      'บันทึกการสอนแทน ภาษาไทย เดือนธันวาคม 2569',
    );
    expect(form('wk07').subject(parsed(form('wk07'), { competition: 'ตอบปัญหาคณิตศาสตร์' }))).toBe(
      'ขออนุญาตส่งนักเรียนเข้าร่วมการแข่งขัน ตอบปัญหาคณิตศาสตร์ และอนุมัติงบประมาณ',
    );
  });
});
