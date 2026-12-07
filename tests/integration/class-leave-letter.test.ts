import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { renderClassLeaveLetter } from '@/lib/pdf/class-leave-letter';
import { ApprovalRequests } from '@/schemas/database/document';
import { UserRoles } from '@/schemas/database/master';
import { EMPTY_CLASS_LEAVE_DRAFT, type ClassLeaveDraftInput } from '@/schemas/forms/class-leave';
import { createDraft, decideClassLeave, submitRequest } from '@/services/class-leave';
import { getLetterData } from '@/services/class-leave-letter';
import { demoStudentId, demoUserId, seedDemoData } from '@/services/demo-seed';
import { loadCurrentUser, type CurrentUser } from '@/services/identity';
import { departmentId } from '@/services/reference-data';
import { createTestContext } from '../helpers/context';

const MONDAY = '2026-12-07';
const TUESDAY = '2026-12-08';
const CHAIN = ['head-sci', 'staff', 'academic-head', 'deputy', 'director'];
const FIXED_DATE = new Date('2026-12-01T03:00:00Z');

type Context = ReturnType<typeof createTestContext>;

/** จำนวนหน้าของไฟล์ PDF (นับ object ชนิด Page ซึ่งไม่ถูกบีบอัด) */
function pageCount(pdf: Uint8Array): number {
  return (Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b(?!s)/g) ?? []).length;
}

describe('class leave letter', () => {
  let ctx: Context;
  let requestId: string;
  const users: Record<string, CurrentUser> = {};
  const as = (key: string) => {
    const user = users[key];
    if (!user) throw new Error(`unknown persona ${key}`);
    return user;
  };

  const draft: ClassLeaveDraftInput = {
    ...EMPTY_CLASS_LEAVE_DRAFT,
    activityName: 'การแข่งขันตอบปัญหาวิทยาศาสตร์ ระดับเขตพื้นที่การศึกษา',
    objective: 'ส่งเสริมทักษะกระบวนการทางวิทยาศาสตร์ของนักเรียน',
    rationale: 'ได้รับหนังสือเชิญจากหน่วยงานจัดการแข่งขัน และเป็นกิจกรรมตามแผนปฏิบัติการของกลุ่มสาระการเรียนรู้',
    location: 'หอประชุมโรงเรียน (สาธิต)',
    departmentId: departmentId('SCI'),
    studentIds: [
      ...Array.from({ length: 15 }, (_, index) => demoStudentId(4, 1, index + 1)),
      ...Array.from({ length: 15 }, (_, index) => demoStudentId(5, 2, index + 1)),
      ...Array.from({ length: 15 }, (_, index) => demoStudentId(6, 1, index + 1)),
    ],
    days: [
      { date: MONDAY, mode: 'periods', periodNos: [1, 2, 3], note: 'ออกเดินทาง 07.30 น.' },
      { date: TUESDAY, mode: 'half_day_am', periodNos: [] },
    ],
    formStep: 5,
  };

  async function approveAll() {
    const submitted = await submitRequest(ctx.db, as('teacher-sci'), requestId, 1);
    for (const key of CHAIN) {
      const approval = await ctx.db.repo(ApprovalRequests).byId(submitted.approvalRequestId);
      if (!approval || approval.status !== 'pending') break;
      await decideClassLeave(ctx.db, as(key), {
        requestId: approval.id,
        decision: 'approve',
        comment: key === 'head-sci' ? 'เห็นควรอนุญาต' : undefined,
        expectedVersion: approval.version,
      });
    }
  }

  beforeEach(async () => {
    ctx = createTestContext();
    await seedDemoData(ctx.db, { samples: false });
    for (const key of [...CHAIN, 'teacher-sci', 'teacher-tha', 'teacher-soc']) {
      const user = await loadCurrentUser(ctx.db, demoUserId(key));
      if (!user) throw new Error(`persona ${key} was not seeded`);
      users[key] = user;
    }
    requestId = (await createDraft(ctx.db, as('teacher-sci'), draft)).id;
  });

  it('describes a draft from its current content, marked as a draft', async () => {
    const data = await getLetterData(ctx.db, as('teacher-sci'), requestId, FIXED_DATE);
    expect(data).toMatchObject({
      referenceNo: 'CL-2569-0001',
      statusLabel: 'ฉบับร่าง',
      watermark: 'ฉบับร่าง',
      documentDate: '2026-12-01',
      approvals: null,
      startDate: MONDAY,
      endDate: TUESDAY,
    });
    expect(data.students).toHaveLength(45);
    // รหัสนักเรียนเป็นข้อความ ศูนย์นำหน้าต้องอยู่ครบ
    expect(data.students[0]?.code).toMatch(/^0\d{4}$/);
    expect(data.days.map((day) => day.modeLabel)).toEqual(['รายคาบ', 'ครึ่งวันเช้า']);
    expect(data.days[0]).toMatchObject({ periods: '1, 2, 3', note: 'ออกเดินทาง 07.30 น.' });
    expect(data.days[1]?.periods).not.toBe('–');
    expect(data.impacts.length).toBeGreaterThan(0);
    // ช่องของแบบ วก.3: หน้าที่ของผู้ขอ ช่วงเวลา และช่องพิจารณาที่ยังว่าง
    expect(data.ownerDuty).toMatchObject({ kind: 'teacher', unitName: expect.stringMatching(/วิทยาศาสตร์/) });
    expect(data.timeRange?.start).toMatch(/^\d{2}:\d{2}$/);
    expect((data.timeRange?.start ?? '') < (data.timeRange?.end ?? '')).toBe(true);
    expect(data.signers.deputy).toMatchObject({ decision: null, decidedAt: null });
    expect(data.signers.director).toMatchObject({ decision: null, decidedAt: null });
  });

  it('prints the name of an office holder only when exactly one person holds the office', async () => {
    const before = await getLetterData(ctx.db, as('teacher-sci'), requestId, FIXED_DATE);
    expect(before.signers.director.name).toBe(as('director').displayName);
    expect(before.signers.deputy.name).toBe(as('deputy').displayName);

    // มีรองผู้อำนวยการกลุ่มบริหารวิชาการสองคน → ระบบไม่เดาว่าใครลงนาม เว้นให้กรอกเอง
    const uow = ctx.db.unitOfWork({ action: 'test.addDeputy', actorId: null });
    uow.add(
      ctx.db.repo(UserRoles).insert({
        user_id: as('academic-head').id,
        role_id: 'deputy_director',
        department_id: null,
        unit_id: null,
        status: 'active',
      }),
    );
    await uow.commit();
    const after = await getLetterData(ctx.db, as('teacher-sci'), requestId, FIXED_DATE);
    expect(after.signers.deputy.name).toBeNull();
    expect(after.signers.director.name).toBe(as('director').displayName);
  });

  it('renders a multi-page PDF with embedded fonts', async () => {
    const data = await getLetterData(ctx.db, as('teacher-sci'), requestId, FIXED_DATE);
    const pdf = await renderClassLeaveLetter(data, { creationDate: FIXED_DATE });
    const text = Buffer.from(pdf).toString('latin1');
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(3);
    expect(text).toContain('/FontFile2');
    expect(text).not.toContain('Helvetica');
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-draft.pdf`, pdf);
  });

  it('prints a request that is waiting for consideration without a watermark, for signing on the form', async () => {
    const submitted = await submitRequest(ctx.db, as('teacher-sci'), requestId, 1);
    const first = await ctx.db.repo(ApprovalRequests).byId(submitted.approvalRequestId);
    if (!first) throw new Error('no approval request');
    await decideClassLeave(ctx.db, as('head-sci'), {
      requestId: first.id,
      decision: 'approve',
      expectedVersion: first.version,
    });
    const data = await getLetterData(ctx.db, as('teacher-sci'), requestId, FIXED_DATE);
    // ฉบับที่ส่งเสนอแล้ว: หน้าแบบเหมือนแบบของโรงเรียน (ไม่มีลายน้ำ) สถานะอยู่ที่บรรทัดอ้างอิงขอบล่าง
    expect(data.watermark).toBeNull();
    expect(data.isDraftPreview).toBe(false);
    expect(['รอตรวจสอบ', 'อยู่ระหว่างพิจารณา']).toContain(data.statusLabel);
    // ช่องของรองผู้อำนวยการและผู้อำนวยการยังไม่มีผลการพิจารณา — เว้นไว้ให้ลงนามบนแบบ
    expect(data.signers.deputy).toMatchObject({ name: as('deputy').displayName, decision: null, decidedAt: null });
    expect(data.signers.director).toMatchObject({ name: as('director').displayName, decision: null, decidedAt: null });
    expect(data.approvals?.map((entry) => entry.actionLabel)).toEqual(['ส่งเสนอ', 'อนุมัติ/ผ่าน']);
  });

  it('uses the submitted snapshot and the approval record once approved, without a watermark', async () => {
    await approveAll();
    const data = await getLetterData(ctx.db, as('director'), requestId, FIXED_DATE);
    expect(data.statusLabel).toBe('อนุมัติ');
    expect(data.watermark).toBeNull();
    expect(data.students).toHaveLength(45);
    expect(data.approvals?.map((entry) => entry.actionLabel)).toEqual([
      'ส่งเสนอ',
      'อนุมัติ/ผ่าน',
      'อนุมัติ/ผ่าน',
      'อนุมัติ/ผ่าน',
      'อนุมัติ/ผ่าน',
      'อนุมัติ/ผ่าน',
    ]);
    expect(data.approvals?.[1]).toMatchObject({ comment: 'เห็นควรอนุญาต' });
    // ช่องพิจารณาในแบบ วก.3 มาจากขั้นของรองผู้อำนวยการและผู้อำนวยการ พร้อมวันเวลาที่บันทึกในระบบ
    expect(data.signers.deputy).toMatchObject({ decision: 'approved', name: as('deputy').displayName, actingName: null });
    expect(data.signers.director).toMatchObject({ decision: 'approved', name: as('director').displayName });
    expect(data.signers.director.decidedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    const pdf = await renderClassLeaveLetter(data, { creationDate: FIXED_DATE });
    expect(pageCount(pdf)).toBeGreaterThanOrEqual(3);
    if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}-approved.pdf`, pdf);
  });

  it('is refused to unrelated staff and to teachers who were only notified', async () => {
    await expect(getLetterData(ctx.db, as('teacher-tha'), requestId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await approveAll();
    // ครูผู้สอนที่ได้รับแจ้งเห็นเฉพาะส่วนของตนในหน้าจอ ไม่ได้หนังสือฉบับเต็มที่มีรายชื่อนักเรียนทั้งหมด
    await expect(getLetterData(ctx.db, as('teacher-soc'), requestId)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(getLetterData(ctx.db, as('head-sci'), requestId)).resolves.toMatchObject({ watermark: null });
  });
});
