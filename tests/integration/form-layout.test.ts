/**
 * ตำแหน่งของทุกส่วนในแบบ วก.1–วก.13 เทียบกับค่าที่บันทึกไว้ (tests/integration/form-layouts)
 *
 * ค่าที่บันทึกไว้ได้จากตัวจัดหน้าชุดนี้ หลังตรวจแบบเปล่ากับไฟล์ต้นฉบับของโรงเรียนแบบอักขระต่ออักขระแล้ว
 * (วิธีตรวจอยู่ใน docs/ACADEMIC_FORMS.md หัวข้อ “การตรวจรูปแบบกับต้นฉบับ”) การทดสอบนี้จึงกันการแก้ไขที่ทำให้
 * ตำแหน่งในแบบคลาดจากต้นฉบับโดยไม่ตั้งใจ — ถ้าตั้งใจแก้ ให้ตรวจกับต้นฉบับอีกครั้ง แล้วบันทึกค่าใหม่ด้วย `npx vitest run -u`
 *
 *   *-blank.txt   แบบเปล่า (ยังไม่กรอก): ต้องตรงกับแบบต้นฉบับทุกตำแหน่ง
 *   *-filled.txt  แบบที่กรอกข้อมูลตัวอย่างและมีผลการพิจารณา: ค่าพิมพ์บนเส้นประของช่อง
 *
 * แต่ละบรรทัดของไฟล์: T ขนาด น้ำหนัก(r/b) x เส้นฐาน [ช่องไฟ] [สี] ข้อความ · P ความหนา จุดของเส้น · R/E กรอบ/วงกลม · I ตรา
 */
import { describe, expect, it } from 'vitest';
import { ACADEMIC_FORMS, type AcademicFormDef, type FormValues } from '@/config/academic-forms';
import { SYSTEM } from '@/config/school';
import { drawAcademicForm, type FormPdfData } from '@/lib/pdf/academic-forms';
import { PdfBuilder } from '@/lib/pdf/builder';
import { drawClassLeaveForm, type ClassLeaveLetterData } from '@/lib/pdf/class-leave-letter';
import type { PdfSigner } from '@/lib/pdf/form-parts';
import { FormSheet } from '@/lib/pdf/form-sheet';
import { FORM_SAMPLES } from '../helpers/form-samples';
import { endOf, recordPdf, type Recording } from '../helpers/pdf-recorder';

const NONE: PdfSigner = { name: null, decision: null, decidedAt: null, actingName: null, comment: null };
const approved = (name: string, comment: string | null = null): PdfSigner => ({
  name,
  decision: 'approved',
  decidedAt: '2026-12-03T04:30:00Z',
  actingName: null,
  comment,
});
const SIGNED = {
  departmentHead: approved('ครูสาธิต หัวหน้ากลุ่มสาระ'),
  deputy: approved('ครูสาธิต รองผู้อำนวยการ', 'เห็นควรอนุญาต'),
  director: approved('ครูสาธิต ผู้อำนวยการ'),
};

function formData(values: FormValues, signed: boolean): FormPdfData {
  return {
    schoolName: SYSTEM.schoolNameTh,
    schoolAddress: null,
    referenceNo: 'วก-2569-0001',
    contentVersion: 1,
    statusLabel: signed ? 'อนุมัติ' : 'ฉบับร่าง',
    watermark: null,
    values,
    ownerName: 'ครูสาธิต วิทยาศาสตร์',
    signers: signed ? SIGNED : { departmentHead: NONE, deputy: NONE, director: NONE },
    approvals: null,
  };
}

const BLANK_LETTER: ClassLeaveLetterData = {
  schoolName: SYSTEM.schoolNameTh,
  referenceNo: 'CL-2569-0001',
  requestVersion: 1,
  statusLabel: 'ฉบับร่าง',
  watermark: null,
  documentDate: '',
  termLabel: null,
  activityName: '',
  activityTypeLabel: '',
  location: null,
  rationale: null,
  objective: null,
  ownerName: '',
  ownerPosition: null,
  ownerDuty: null,
  departmentName: null,
  coOwnerNames: [],
  startDate: null,
  endDate: null,
  timeRange: null,
  days: [],
  students: [],
  impacts: [],
  isDraftPreview: true,
  approvals: null,
  signers: { deputy: NONE, director: NONE },
};

const FILLED_LETTER: ClassLeaveLetterData = {
  ...BLANK_LETTER,
  statusLabel: 'อนุมัติ',
  documentDate: '2026-12-01',
  activityName: 'ค่ายวิทยาศาสตร์ (สาธิต)',
  activityTypeLabel: 'ค่าย',
  location: 'หอประชุมโรงเรียน (สาธิต)',
  ownerName: 'ครูสาธิต วิทยาศาสตร์',
  ownerPosition: 'ครู',
  ownerDuty: { kind: 'teacher', unitName: 'วิทยาศาสตร์และเทคโนโลยี' },
  startDate: '2026-12-07',
  endDate: '2026-12-08',
  timeRange: { start: '08:30', end: '16:30' },
  students: Array.from({ length: 12 }, (_, index) => ({
    code: String(index + 1).padStart(5, '0'),
    name: `นักเรียนสาธิต ลำดับที่${index + 1} นามสกุลสมมติ`,
    classroomName: `ม.${4 + (index % 3)}/${1 + (index % 5)}`,
    studentNo: index + 1,
  })),
  isDraftPreview: false,
  signers: { deputy: SIGNED.deputy, director: SIGNED.director },
};

function draw(render: (sheet: FormSheet) => void): { pdf: PdfBuilder; rec: Recording; sheet: FormSheet } {
  const pdf = new PdfBuilder({ title: 'layout', creationDate: new Date(0) });
  const rec = recordPdf(pdf);
  const sheet = new FormSheet(pdf);
  render(sheet);
  return { pdf, rec, sheet };
}

const GENERIC = ACADEMIC_FORMS.filter((def) => !def.linked);
const sampleOf = (def: AcademicFormDef) => FORM_SAMPLES[def.id as keyof typeof FORM_SAMPLES];
const layoutFile = (id: string, kind: 'blank' | 'filled') => `./form-layouts/${id}-${kind}.txt`;

/** ไม่มีข้อความใดอยู่นอกกระดาษ */
function expectInsidePaper(pdf: PdfBuilder, rec: Recording): void {
  for (const item of rec.texts) {
    const landscape = rec.pages[item.page - 1]?.landscape === true;
    const width = landscape ? 841.89 : 595.28;
    const height = landscape ? 595.28 : 841.89;
    expect(item.x, item.text).toBeGreaterThanOrEqual(10);
    expect(endOf(pdf, item), item.text).toBeLessThanOrEqual(width - 10);
    expect(item.y, item.text).toBeGreaterThan(10);
    expect(item.y, item.text).toBeLessThan(height - 18);
  }
}

describe('layout of the school forms', () => {
  it('covers all thirteen forms', () => {
    expect([...GENERIC.map((def) => def.id), 'wk03'].sort()).toEqual(
      Array.from({ length: 13 }, (_, index) => `wk${String(index + 1).padStart(2, '0')}`),
    );
  });

  it.each(GENERIC.map((def) => [def.code, def] as const))('%s blank form matches the verified layout', async (_code, def) => {
    const { pdf, rec, sheet } = draw((page) => drawAcademicForm(page, def, formData({}, false)));
    expectInsidePaper(pdf, rec);
    expect(sheet.overflow).toEqual([]);
    await expect(`${rec.log.join('\n')}\n`).toMatchFileSnapshot(layoutFile(def.id, 'blank'));
  });

  it.each(GENERIC.map((def) => [def.code, def] as const))(
    '%s prints the sample values on the dotted lines of the form',
    async (_code, def) => {
      const blank = draw((page) => drawAcademicForm(page, def, formData({}, false)));
      const { pdf, rec, sheet } = draw((page) => drawAcademicForm(page, def, formData(sampleOf(def), true)));
      expectInsidePaper(pdf, rec);
      // ข้อมูลตัวอย่างพอดีกับแบบ: จำนวนหน้าเท่าแบบเปล่า และไม่มีข้อความที่ต้องไปพิมพ์ในใบต่อ
      expect(rec.pages).toEqual(blank.rec.pages);
      expect(sheet.overflow).toEqual([]);
      // ตรา เส้นตาราง และกรอบของแบบ ไม่เปลี่ยนเมื่อกรอกข้อมูล (เครื่องหมายถูก/เส้นขีดฆ่าเป็นส่วนที่เพิ่ม)
      expect(rec.emblems).toEqual(blank.rec.emblems);
      await expect(`${rec.log.join('\n')}\n`).toMatchFileSnapshot(layoutFile(def.id, 'filled'));
    },
  );

  it('วก.3 blank form matches the verified layout', async () => {
    const { pdf, rec, sheet } = draw((page) => drawClassLeaveForm(page, BLANK_LETTER));
    expectInsidePaper(pdf, rec);
    expect(sheet.overflow).toEqual([]);
    expect(rec.pages).toHaveLength(2);
    await expect(`${rec.log.join('\n')}\n`).toMatchFileSnapshot(layoutFile('wk03', 'blank'));
  });

  it('วก.3 prints the request on the dotted lines of the form', async () => {
    const { pdf, rec, sheet } = draw((page) => drawClassLeaveForm(page, FILLED_LETTER));
    expectInsidePaper(pdf, rec);
    expect(sheet.overflow).toEqual([]);
    expect(rec.pages).toHaveLength(2);
    await expect(`${rec.log.join('\n')}\n`).toMatchFileSnapshot(layoutFile('wk03', 'filled'));
  });

  it('วก.3 continues a long list of students on numbered pages under a repeated table header', () => {
    const students = Array.from({ length: 96 }, (_, index) => ({
      code: String(index + 1).padStart(5, '0'),
      name: `นักเรียนสาธิต ลำดับที่${index + 1} นามสกุลสมมติ`,
      classroomName: `ม.${4 + (index % 3)}/${1 + (index % 5)}`,
      studentNo: (index % 40) + 1,
    }));
    const { pdf, rec } = draw((page) => drawClassLeaveForm(page, { ...FILLED_LETTER, students }));
    expectInsidePaper(pdf, rec);
    expect(rec.pages.length).toBeGreaterThan(3);
    const pageNumbers = rec.texts.filter((item) => /^\(หน้า \d+\)$/.test(item.text)).map((item) => [item.page, item.text]);
    expect(pageNumbers).toEqual(rec.pages.map((_, index) => [index + 1, `(หน้า ${index + 1})`]));
    // หัวตารางซ้ำทุกหน้าของรายชื่อ และรายชื่อครบตามลำดับ
    const headers = rec.texts.filter((item) => item.text === 'รายชื่อนักเรียน').map((item) => item.page);
    expect(headers).toEqual(rec.pages.slice(1).map((_, index) => index + 2));
    const names = rec.texts.filter((item) => item.text.startsWith('นักเรียนสาธิต ลำดับที่')).map((item) => item.text);
    expect(names).toEqual(students.map((student) => student.name));
    // ช่องลงนามท้ายรายชื่ออยู่หน้าสุดท้าย
    const last = rec.texts.filter((item) => item.text === 'ลงชื่อ').at(-1);
    expect(last?.page).toBe(rec.pages.length);
  });

  it('never prints a name under a signature line unless the system knows it', () => {
    for (const def of GENERIC) {
      const { rec } = draw((page) => drawAcademicForm(page, def, formData({}, false)));
      // แบบเปล่า: ในวงเล็บใต้เส้นลงชื่อมีเพียงเส้นประ (ไม่มีชื่อบุคคลในโค้ดของตัวจัดหน้า)
      for (const item of rec.texts) {
        expect(item.text, def.code).not.toMatch(/^\(?\s*(นาย|นางสาว|นาง|ว่าที่)[ก-๙]/u);
      }
    }
  });
});
