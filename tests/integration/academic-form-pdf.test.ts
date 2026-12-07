import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { ACADEMIC_FORMS, type AcademicFormDef, type FormApprovalStepDef } from '@/config/academic-forms';
import { hasFormRenderer, renderAcademicForm } from '@/lib/pdf/academic-forms';
import { ApprovalRequests } from '@/schemas/database/document';
import { findFormIssues, parseFormValues } from '@/schemas/forms/academic-forms';
import { getDocumentPdfData } from '@/services/academic-form-pdf';
import { createDocument, reopenDocument, submitDocument } from '@/services/academic-forms';
import { decideSubject } from '@/services/approval-subjects';
import { demoUserId, seedDemoData } from '@/services/demo-seed';
import { loadCurrentUser, type CurrentUser } from '@/services/identity';
import { createTestContext } from '../helpers/context';
import { FORM_SAMPLES } from '../helpers/form-samples';

type Context = ReturnType<typeof createTestContext>;

const FIXED_DATE = new Date('2026-12-01T03:00:00Z');
const PERSONAS = ['director', 'deputy', 'head-sci', 'teacher-sci', 'teacher-tha', 'staff', 'auditor'] as const;
type Persona = (typeof PERSONAS)[number];

const APPROVER: Record<FormApprovalStepDef['approver'], Persona> = {
  department_head: 'head-sci',
  deputy_director: 'deputy',
  director: 'director',
};

const GENERIC_FORMS = ACADEMIC_FORMS.filter((def) => !def.linked);
const sampleOf = (def: AcademicFormDef) => FORM_SAMPLES[def.id as keyof typeof FORM_SAMPLES];

/** จำนวนหน้าของไฟล์ PDF (นับ object ชนิด Page ซึ่งไม่ถูกบีบอัด) */
function pageCount(pdf: Uint8Array): number {
  return (Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;
}

function expectValidPdf(pdf: Uint8Array): void {
  const text = Buffer.from(pdf).toString('latin1');
  expect(text.startsWith('%PDF-')).toBe(true);
  expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
  // ฟอนต์ไทยฝังในไฟล์ และไม่มีฟอนต์มาตรฐานที่ไม่มีอักษรไทย
  expect(text).toContain('/FontFile2');
  expect(text).not.toContain('Helvetica');
}

describe('academic form documents as PDF', () => {
  let ctx: Context;
  const users: Record<string, CurrentUser> = {};
  const as = (key: Persona) => {
    const user = users[key];
    if (!user) throw new Error(`unknown persona ${key}`);
    return user;
  };
  const authorOf = (def: AcademicFormDef): Persona => (def.authors === 'heads' ? 'head-sci' : 'teacher-sci');

  /** สร้าง ส่ง และพิจารณาอนุมัติครบทุกขั้นตามช่องลงนามของแบบ */
  async function finish(def: AcademicFormDef): Promise<string> {
    const author = as(authorOf(def));
    const created = await createDocument(ctx.db, author, def.id, sampleOf(def));
    const submitted = await submitDocument(ctx.db, author, created.id, 1);
    for (const step of def.approval) {
      const request = await ctx.db.repo(ApprovalRequests).byId(submitted.approvalRequestId);
      if (!request || request.status !== 'pending') break;
      await decideSubject(ctx.db, as(APPROVER[step.approver]), {
        requestId: request.id,
        decision: 'approve',
        comment: step.approver === 'deputy_director' ? 'เห็นควรอนุญาต' : undefined,
        expectedVersion: request.version,
      });
    }
    return created.id;
  }

  beforeEach(async () => {
    ctx = createTestContext();
    await seedDemoData(ctx.db, { samples: false });
    for (const key of PERSONAS) {
      const user = await loadCurrentUser(ctx.db, demoUserId(key));
      if (!user) throw new Error(`persona ${key} was not seeded`);
      users[key] = user;
    }
  });

  it('has a page layout and a complete sample for every form prepared in this module', () => {
    expect(GENERIC_FORMS.map((def) => def.id)).toHaveLength(12);
    for (const def of GENERIC_FORMS) {
      expect(hasFormRenderer(def.id), def.code).toBe(true);
      const parsed = parseFormValues(def, sampleOf(def));
      expect(parsed.ok, def.code).toBe(true);
      if (parsed.ok) expect(findFormIssues(def, parsed.values), def.code).toEqual([]);
    }
    // วก.3 ออกจากคำร้องขอเวลาเรียน ไม่ผ่านตัวจัดหน้าของฟอร์มทั่วไป
    expect(hasFormRenderer('wk03')).toBe(false);
  });

  it.each(GENERIC_FORMS.map((def) => [def.code, def] as const))(
    'renders %s as a watermarked draft from the values being edited',
    async (_code, def) => {
      const author = as(authorOf(def));
      const created = await createDocument(ctx.db, author, def.id, sampleOf(def));
      const { data, isDraftPreview } = await getDocumentPdfData(ctx.db, author, created.id);
      expect(isDraftPreview).toBe(true);
      expect(data).toMatchObject({
        referenceNo: created.referenceNo,
        statusLabel: 'ฉบับร่าง',
        watermark: 'ฉบับร่าง',
        approvals: null,
        ownerName: author.displayName,
      });
      // ยังไม่ส่ง: ช่องลงนามมีเพียงชื่อผู้ดำรงตำแหน่ง ไม่มีผลการพิจารณา
      expect(data.signers.director).toMatchObject({ name: as('director').displayName, decision: null, decidedAt: null });
      const pdf = await renderAcademicForm(def, data, { creationDate: FIXED_DATE });
      expectValidPdf(pdf);
      expect(pageCount(pdf)).toBeGreaterThanOrEqual(1);
      if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-${def.id}-draft.pdf`, pdf);
    },
  );

  it.each(GENERIC_FORMS.map((def) => [def.code, def] as const))(
    'renders %s without a watermark once the document is finished',
    async (_code, def) => {
      const id = await finish(def);
      const reader = as(def.approval.length > 0 ? 'director' : authorOf(def));
      const { data, isDraftPreview } = await getDocumentPdfData(ctx.db, reader, id);
      expect(isDraftPreview).toBe(false);
      expect(data.watermark).toBeNull();
      if (def.approval.length > 0) {
        expect(data.statusLabel).toBe('อนุมัติ');
        // ส่งเสนอ 1 รายการ + ผลของแต่ละขั้นตามช่องลงนามของแบบ
        expect(data.approvals?.map((entry) => entry.actionLabel)).toEqual([
          'ส่งเสนอ',
          ...def.approval.map(() => 'อนุมัติ/ผ่าน'),
        ]);
        expect(data.signers.deputy).toMatchObject({
          name: as('deputy').displayName,
          decision: 'approved',
          comment: 'เห็นควรอนุญาต',
        });
        for (const step of def.approval) {
          const box =
            step.approver === 'department_head'
              ? data.signers.departmentHead
              : step.approver === 'deputy_director'
                ? data.signers.deputy
                : data.signers.director;
          expect(box, `${def.code} ${step.approver}`).toMatchObject({
            name: as(APPROVER[step.approver]).displayName,
            decision: 'approved',
          });
        }
      } else {
        expect(data.statusLabel).toBe('ส่งเอกสารแล้ว');
        expect(data.approvals).toBeNull();
      }
      const pdf = await renderAcademicForm(def, data, { creationDate: FIXED_DATE });
      expectValidPdf(pdf);
      // แบบที่ผ่านการพิจารณามีหน้า “ข้อมูลประกอบ” ต่อท้าย
      expect(pageCount(pdf)).toBeGreaterThanOrEqual(def.approval.length > 0 ? 2 : 1);
      if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-${def.id}-final.pdf`, pdf);
    },
  );

  it('prints a document that is waiting for consideration without a watermark, for signing on the form', async () => {
    const def = GENERIC_FORMS.find((item) => item.id === 'wk02');
    if (!def) throw new Error('wk02 is not registered');
    const author = as('teacher-sci');
    const created = await createDocument(ctx.db, author, def.id, sampleOf(def));
    const submitted = await submitDocument(ctx.db, author, created.id, 1);
    const first = await ctx.db.repo(ApprovalRequests).byId(submitted.approvalRequestId);
    if (!first) throw new Error('no approval request');
    await decideSubject(ctx.db, as('head-sci'), { requestId: first.id, decision: 'approve', expectedVersion: first.version });

    const { data, isDraftPreview } = await getDocumentPdfData(ctx.db, author, created.id);
    // ฉบับที่ส่งเสนอแล้ว: หน้าแบบเหมือนแบบของโรงเรียน (ไม่มีลายน้ำ) สถานะอยู่ที่บรรทัดอ้างอิงขอบล่าง
    expect(isDraftPreview).toBe(false);
    expect(data.watermark).toBeNull();
    expect(['รอตรวจสอบ', 'อยู่ระหว่างพิจารณา']).toContain(data.statusLabel);
    // ผลที่บันทึกแล้วพิมพ์ในช่องของขั้นนั้น ขั้นที่ยังไม่พิจารณาเว้นว่างไว้ให้ลงนาม
    expect(data.signers.departmentHead).toMatchObject({ name: as('head-sci').displayName, decision: 'approved' });
    expect(data.signers.deputy).toMatchObject({ name: as('deputy').displayName, decision: null, decidedAt: null });
    expect(data.signers.director).toMatchObject({ name: as('director').displayName, decision: null, decidedAt: null });
    expect(data.approvals?.map((entry) => entry.actionLabel)).toEqual(['ส่งเสนอ', 'อนุมัติ/ผ่าน']);
    const pdf = await renderAcademicForm(def, data, { creationDate: FIXED_DATE });
    expectValidPdf(pdf);
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-${def.id}-pending.pdf`, pdf);
  });

  it('renders an empty draft as a blank form to fill in by hand', async () => {
    for (const def of GENERIC_FORMS) {
      const author = as(authorOf(def));
      const created = await createDocument(ctx.db, author, def.id, {});
      const { data } = await getDocumentPdfData(ctx.db, author, created.id);
      const pdf = await renderAcademicForm(def, data, { creationDate: FIXED_DATE });
      expectValidPdf(pdf);
      if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-${def.id}-blank.pdf`, pdf);
    }
  });

  it('does not carry the decisions of an earlier round onto a document reopened for editing', async () => {
    const def = GENERIC_FORMS.find((item) => item.id === 'wk02');
    if (!def) throw new Error('wk02 is not registered');
    const id = await finish(def);
    await reopenDocument(ctx.db, as('teacher-sci'), id, 'แก้ไขวันที่เดินทาง');
    const { data, isDraftPreview } = await getDocumentPdfData(ctx.db, as('teacher-sci'), id);
    expect(isDraftPreview).toBe(true);
    expect(data).toMatchObject({ statusLabel: 'ฉบับร่าง', watermark: 'ฉบับร่าง', approvals: null });
    for (const box of [data.signers.departmentHead, data.signers.deputy, data.signers.director]) {
      expect(box).toMatchObject({ decision: null, decidedAt: null, comment: null });
    }
    // ชื่อใต้เส้นลงชื่อยังมาจากผู้ดำรงตำแหน่งในฐานข้อมูล
    expect(data.signers.deputy.name).toBe(as('deputy').displayName);
  });

  it('is limited to people who may see the document and export it', async () => {
    const memo = GENERIC_FORMS.find((item) => item.id === 'wk12');
    const courses = GENERIC_FORMS.find((item) => item.id === 'wk08');
    if (!memo || !courses) throw new Error('forms are not registered');
    const memoId = await finish(memo);
    const coursesId = await finish(courses);

    // ครูต่างกลุ่มสาระไม่เห็นเอกสาร — ไม่บอกว่ามีเอกสารนี้อยู่
    await expect(getDocumentPdfData(ctx.db, as('teacher-tha'), coursesId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // ผู้ตรวจสอบดูได้แต่ไม่มีสิทธิ์ส่งออกเอกสาร
    await expect(getDocumentPdfData(ctx.db, as('auditor'), coursesId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    // ผู้บริหาร (ผู้รับบันทึก “เพื่อโปรดทราบ”) หัวหน้ากลุ่มสาระฯ ของผู้จัดทำ และสำนักงานวิชาการ เปิดเอกสารได้
    await expect(getDocumentPdfData(ctx.db, as('director'), memoId)).resolves.toMatchObject({ isDraftPreview: false });
    await expect(getDocumentPdfData(ctx.db, as('head-sci'), coursesId)).resolves.toMatchObject({ isDraftPreview: false });
    await expect(getDocumentPdfData(ctx.db, as('staff'), coursesId)).resolves.toMatchObject({ isDraftPreview: false });
  });
});
