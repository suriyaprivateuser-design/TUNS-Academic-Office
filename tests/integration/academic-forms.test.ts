import { beforeEach, describe, expect, it } from 'vitest';
import { ACADEMIC_FORMS, getAcademicForm, type FormValues } from '@/config/academic-forms';
import {
  ApprovalRequests,
  ApprovalSteps,
  ApprovalWorkflows,
  DocumentTypes,
  DocumentVersions,
  Documents,
} from '@/schemas/database/document';
import { Notifications } from '@/schemas/database/system';
import { emptyFormValues } from '@/schemas/forms/academic-forms';
import {
  cancelDocument,
  createDocument,
  getDocument,
  getFormPrefill,
  listDocuments,
  reopenDocument,
  saveDocument,
  submitDocument,
} from '@/services/academic-forms';
import { APPROVAL_ADAPTERS, cancelSubject, decideSubject, subjectPath } from '@/services/approval-subjects';
import { listApprovals } from '@/services/approvals';
import { demoUserId, seedDemoData } from '@/services/demo-seed';
import { getFormSigners } from '@/services/form-signers';
import { loadCurrentUser, type CurrentUser } from '@/services/identity';
import { departmentId, formWorkflowId } from '@/services/reference-data';
import { createTestContext } from '../helpers/context';

type Context = ReturnType<typeof createTestContext>;

const PERSONAS = [
  'director',
  'deputy',
  'academic-head',
  'staff',
  'head-sci',
  'teacher-sci',
  'teacher-tha',
  'auditor',
] as const;

const EXCHANGE = {
  requesterName: 'ครูสาธิต วิทยาศาสตร์',
  departmentName: 'วิทยาศาสตร์และเทคโนโลยี',
  reason: 'official',
  topic: 'อบรมการจัดการเรียนรู้เชิงรุก',
  place: 'สำนักงานเขตพื้นที่การศึกษา (สาธิต)',
  startDate: '2026-12-14',
  endDate: '2026-12-15',
  totalDays: '2',
  exchanges: [
    {
      fromCourse: 'ว31101 วิทยาศาสตร์',
      fromDate: '2026-12-14',
      fromPeriod: '2',
      fromClass: 'ม.4/1',
      fromPlace: 'ห้อง 421',
      toCourse: 'ท31101 ภาษาไทย',
      toDate: '2026-12-16',
      toPeriod: '5',
      toClass: 'ม.4/1',
      toPlace: 'ห้อง 421',
      partnerName: 'ครูสาธิต ภาษาไทย',
      note: '',
    },
  ],
  duties: [],
};

describe('academic forms (วก.)', () => {
  let ctx: Context;
  const users: Record<string, CurrentUser> = {};
  const as = (key: (typeof PERSONAS)[number]) => {
    const user = users[key];
    if (!user) throw new Error(`unknown persona ${key}`);
    return user;
  };

  async function decideAs(key: (typeof PERSONAS)[number], requestId: string, decision: 'approve' | 'return' | 'reject', comment?: string) {
    const request = await ctx.db.repo(ApprovalRequests).byId(requestId);
    if (!request) throw new Error('approval request not found');
    return decideSubject(ctx.db, as(key), { requestId, decision, comment, expectedVersion: request.version });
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

  describe('reference data', () => {
    it('registers a document type for every form that is prepared in this module', async () => {
      const types = await ctx.db.repo(DocumentTypes).all();
      const ids = types.map((type) => type.id);
      for (const def of ACADEMIC_FORMS) {
        if (def.linked) expect(ids).not.toContain(def.id);
        else expect(ids).toContain(def.id);
      }
      expect(types.find((type) => type.id === 'wk08')).toMatchObject({ requires_approval: false, default_workflow_id: null });
      expect(types.find((type) => type.id === 'wk01')).toMatchObject({ requires_approval: true });
    });

    it('seeds one workflow per form, following the signature boxes of the paper form', async () => {
      const [workflows, steps] = await Promise.all([
        ctx.db.repo(ApprovalWorkflows).all(),
        ctx.db.repo(ApprovalSteps).all(),
      ]);
      const stepsOf = (formId: string) =>
        steps
          .filter((step) => step.workflow_id === formWorkflowId({ id: formId as never }))
          .sort((a, b) => a.step_order - b.step_order)
          .map((step) => [step.approver_type, step.approver_ref, step.on_missing]);
      for (const formId of ['wk01', 'wk02', 'wk04', 'wk06', 'wk09', 'wk10']) {
        expect(workflows.find((workflow) => workflow.subject_type === formId)).toMatchObject({
          is_default: true,
          is_active: true,
          is_demo: false,
        });
        expect(stepsOf(formId)).toEqual([
          ['requester_department_head', null, 'skip'],
          ['role', 'deputy_director', 'skip'],
          ['role', 'director', 'block'],
        ]);
      }
      // วก.7 มีช่องของรองผู้อำนวยการกลุ่มบริหารวิชาการช่องเดียวที่ระบบรองรับ
      expect(stepsOf('wk07')).toEqual([['role', 'deputy_director', 'block']]);
      for (const formId of ['wk05', 'wk08', 'wk11', 'wk12', 'wk13']) {
        expect(workflows.some((workflow) => workflow.subject_type === formId)).toBe(false);
      }
      expect(APPROVAL_ADAPTERS.map((adapter) => adapter.type)).toEqual([
        'class_leave',
        'wk01',
        'wk02',
        'wk04',
        'wk06',
        'wk07',
        'wk09',
        'wk10',
      ]);
    });
  });

  describe('drafts', () => {
    it('numbers documents per form and academic year', async () => {
      const first = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      const second = await createDocument(ctx.db, as('teacher-sci'), 'wk01', {});
      const other = await createDocument(ctx.db, as('teacher-sci'), 'wk07', {});
      expect(first.referenceNo).toBe('WK01-2569-0001');
      expect(second.referenceNo).toBe('WK01-2569-0002');
      expect(other.referenceNo).toBe('WK07-2569-0001');
      const row = await ctx.db.repo(Documents).byId(first.id);
      expect(row).toMatchObject({
        document_type_id: 'wk01',
        status: 'draft',
        owner_id: as('teacher-sci').id,
        department_id: departmentId('SCI'),
        title: 'ขอแลกเปลี่ยนคาบสอน เพื่อไปราชการ เรื่อง อบรมการจัดการเรียนรู้เชิงรุก',
      });
    });

    it('creates a single document when the same request is retried', async () => {
      const first = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE, 'retry-key');
      const second = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE, 'retry-key');
      expect(second).toEqual(first);
      expect(await ctx.db.repo(Documents).all()).toHaveLength(1);
    });

    it('prefills a new form from the author account and the current term', async () => {
      const prefill = await getFormPrefill(ctx.db, as('teacher-sci'), new Date('2026-12-06T03:00:00Z'));
      expect(prefill).toMatchObject({
        displayName: as('teacher-sci').displayName,
        academicYear: '2569',
        today: '2026-12-06',
        thisMonth: '12',
        thisYear: '2569',
      });
      const def = getAcademicForm('wk09');
      if (!def) throw new Error('wk09 missing');
      expect(emptyFormValues(def, prefill)).toMatchObject({ month: '12', year: '2569' });
    });

    it('rejects values of the wrong shape and stale saves', async () => {
      await expect(
        createDocument(ctx.db, as('teacher-sci'), 'wk01', { startDate: 'tomorrow' }),
      ).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { startDate: expect.any(String) } });
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk01', {});
      const saved = await saveDocument(ctx.db, as('teacher-sci'), created.id, EXCHANGE, 1);
      expect(saved.version).toBe(2);
      // อีกแท็บหนึ่งยังถือเวอร์ชันเดิม → ไม่เขียนทับ
      await expect(saveDocument(ctx.db, as('teacher-sci'), created.id, {}, 1)).rejects.toMatchObject({ code: 'CONFLICT' });
    });

    it('lets only heads prepare the forms that report on their teachers, and routes วก.3 to class leave', async () => {
      await expect(createDocument(ctx.db, as('teacher-sci'), 'wk11', {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(createDocument(ctx.db, as('teacher-sci'), 'wk12', {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(createDocument(ctx.db, as('head-sci'), 'wk11', {})).resolves.toMatchObject({
        referenceNo: 'WK11-2569-0001',
      });
      await expect(createDocument(ctx.db, as('teacher-sci'), 'wk03', {})).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(createDocument(ctx.db, as('teacher-sci'), 'wk99', {})).rejects.toMatchObject({ code: 'NOT_FOUND' });
      // ผู้ตรวจสอบ (อ่านอย่างเดียว) สร้างเอกสารไม่ได้
      await expect(createDocument(ctx.db, as('auditor'), 'wk01', {})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });
  });

  describe('submission and consideration', () => {
    it('refuses to submit an incomplete form and says what is missing', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk01', { ...EXCHANGE, topic: '', exchanges: [] });
      await expect(submitDocument(ctx.db, as('teacher-sci'), created.id, 1)).rejects.toMatchObject({
        code: 'VALIDATION',
        fieldErrors: { topic: 'กรุณากรอกเรื่อง', exchanges: 'กรุณาเพิ่มรายการแลกเปลี่ยนอย่างน้อย 1 รายการ' },
      });
      expect((await ctx.db.repo(Documents).byId(created.id))?.status).toBe('draft');
      expect(await ctx.db.repo(DocumentVersions).all()).toHaveLength(0);
    });

    it('takes วก.1 through the head, the deputy and the director', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      const outcome = await submitDocument(ctx.db, as('teacher-sci'), created.id, 1);
      expect(outcome).toMatchObject({ status: 'pending_review', contentVersion: 1 });
      expect(outcome.waitingAt).toBe('หัวหน้ากลุ่มสาระฯ/งาน ตรวจสอบ');
      const requestId = outcome.approvalRequestId as string;

      // อยู่ในรายการรอพิจารณาของหัวหน้ากลุ่มสาระ และยังไม่ถึงผู้อำนวยการ
      const awaiting = async (key: (typeof PERSONAS)[number]) =>
        (await listApprovals(ctx.db, as(key), APPROVAL_ADAPTERS, 'awaiting_me')).map((item) => item.id);
      expect(await awaiting('head-sci')).toEqual([requestId]);
      expect(await awaiting('director')).toEqual([]);
      expect(subjectPath('wk01', created.id)).toBe(`/documents/memos/${created.id}`);

      // แก้ไขระหว่างรอพิจารณาไม่ได้
      const pending = await ctx.db.repo(Documents).byId(created.id);
      await expect(
        saveDocument(ctx.db, as('teacher-sci'), created.id, EXCHANGE, pending?.version ?? 0),
      ).rejects.toMatchObject({ code: 'CONFLICT' });
      // ผู้ที่ไม่ใช่ผู้พิจารณาของขั้นนี้ตัดสินไม่ได้
      await expect(decideAs('director', requestId, 'approve')).rejects.toMatchObject({ code: 'FORBIDDEN' });

      expect((await decideAs('head-sci', requestId, 'approve', 'ข้อมูลถูกต้อง')).subjectStatus).toBe('in_consideration');
      expect((await decideAs('deputy', requestId, 'approve')).subjectStatus).toBe('in_consideration');
      const final = await decideAs('director', requestId, 'approve');
      expect(final).toMatchObject({ subjectStatus: 'approved', finalApproval: true });

      expect((await ctx.db.repo(Documents).byId(created.id))?.status).toBe('approved');
      const versions = await ctx.db.repo(DocumentVersions).filter((version) => version.document_id === created.id);
      expect(versions.map((version) => [version.version_no, version.status])).toEqual([[1, 'approved']]);

      const signers = await getFormSigners(ctx.db, { departmentId: departmentId('SCI'), approvalRequestId: requestId });
      expect(signers.departmentHead).toMatchObject({
        name: as('head-sci').displayName,
        decision: 'approved',
        comment: 'ข้อมูลถูกต้อง',
      });
      expect(signers.deputy).toMatchObject({ name: as('deputy').displayName, decision: 'approved' });
      expect(signers.director).toMatchObject({ name: as('director').displayName, decision: 'approved' });
    });

    it('returns a document for correction and reconsiders it as a new version', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      const first = await submitDocument(ctx.db, as('teacher-sci'), created.id, 1);
      await decideAs('head-sci', first.approvalRequestId as string, 'return', 'กรุณาระบุสถานที่ให้ครบ');

      const returned = await getDocument(ctx.db, as('teacher-sci'), created.id);
      expect(returned.item.status).toBe('returned');
      expect(returned.returnedComment).toBe('กรุณาระบุสถานที่ให้ครบ');
      expect(returned).toMatchObject({ canEdit: true, canSubmit: true });

      const saved = await saveDocument(
        ctx.db,
        as('teacher-sci'),
        created.id,
        { ...EXCHANGE, place: 'ศูนย์ประชุม (สาธิต)' },
        returned.item.version,
      );
      const second = await submitDocument(ctx.db, as('teacher-sci'), created.id, saved.version);
      expect(second.contentVersion).toBe(2);
      expect(second.approvalRequestId).not.toBe(first.approvalRequestId);
      const versions = await ctx.db.repo(DocumentVersions).filter((version) => version.document_id === created.id);
      expect(versions.map((version) => [version.version_no, version.status]).sort()).toEqual([
        [1, 'superseded'],
        [2, 'submitted'],
      ]);
      // สำเนาของเวอร์ชันแรกยังเป็นเนื้อหาเดิม
      expect((versions.find((version) => version.version_no === 1)?.form_data as FormValues).place).toBe(EXCHANGE.place);
    });

    it('skips the head step when the head is the requester', async () => {
      const created = await createDocument(ctx.db, as('head-sci'), 'wk01', EXCHANGE);
      const outcome = await submitDocument(ctx.db, as('head-sci'), created.id, 1);
      expect(outcome.status).toBe('in_consideration');
      const request = await ctx.db.repo(ApprovalRequests).byId(outcome.approvalRequestId as string);
      expect(request?.steps[0]).toMatchObject({ state: 'skipped', skippedReason: 'ผู้เสนอเป็นผู้พิจารณาในขั้นตอนนี้' });
      expect(request?.steps[1]).toMatchObject({ state: 'current', approverRef: 'deputy_director' });
    });

    it('sends วก.7 to the academic deputy only', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk07', {
        memoDate: '2026-12-06',
        competition: 'ตอบปัญหาวิทยาศาสตร์ (สาธิต)',
        unitName: 'วิทยาศาสตร์และเทคโนโลยี',
        details: 'แข่งขันวันที่ 20 ธันวาคม 2569 นักเรียน 3 คน ครูผู้ควบคุม 1 คน',
        budgetAmount: '1,500',
        requesterName: 'ครูสาธิต วิทยาศาสตร์',
        position: 'ครู',
      });
      const outcome = await submitDocument(ctx.db, as('teacher-sci'), created.id, 1);
      expect(outcome).toMatchObject({ status: 'in_consideration', waitingAt: 'รองผู้อำนวยการกลุ่มบริหารวิชาการพิจารณา' });
      const final = await decideAs('deputy', outcome.approvalRequestId as string, 'approve');
      expect(final).toMatchObject({ subjectStatus: 'approved', finalApproval: true });
      expect((await ctx.db.repo(Documents).byId(created.id))?.form_data).toMatchObject({ budgetAmount: '1500' });
    });

    it('finishes forms without consideration boxes on submission and tells the academic office', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk08', {
        unitName: 'วิทยาศาสตร์และเทคโนโลยี',
        semester: '2',
        academicYear: '2569',
        courses: [{ level: 'ม.4', code: 'ว31101', name: 'วิทยาศาสตร์', hoursPerWeek: '3', rooms: '4' }],
      });
      const outcome = await submitDocument(ctx.db, as('teacher-sci'), created.id, 1);
      expect(outcome).toEqual({ status: 'submitted', approvalRequestId: null, waitingAt: null, contentVersion: 1 });
      expect(await ctx.db.repo(ApprovalRequests).all()).toHaveLength(0);
      const notices = await ctx.db.repo(Notifications).filter((notice) => notice.entity_id === created.id);
      expect(notices.map((notice) => notice.user_id)).toEqual([as('staff').id]);
      expect(notices[0]).toMatchObject({ type: 'new_document', link_path: `/documents/memos/${created.id}` });
      // ข้อความแจ้งเตือนไม่มีเนื้อหาของตารางในเอกสาร
      expect(JSON.stringify(notices[0])).not.toContain('ว31101');

      const detail = await getDocument(ctx.db, as('teacher-sci'), created.id);
      expect(detail).toMatchObject({ canEdit: false, canReopen: true, canCancel: true, approval: null });
      expect(detail.submittedAt).toMatch(/^\d{4}-/);
    });
  });

  describe('cancelling and reopening', () => {
    it('cancels a draft directly and a pending document through its approval request', async () => {
      const draft = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      await cancelDocument(ctx.db, as('teacher-sci'), draft.id, '');
      expect((await ctx.db.repo(Documents).byId(draft.id))?.status).toBe('cancelled');

      const pending = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      const outcome = await submitDocument(ctx.db, as('teacher-sci'), pending.id, 1);
      await expect(cancelDocument(ctx.db, as('teacher-sci'), pending.id, '')).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        cancelSubject(ctx.db, as('teacher-sci'), { requestId: outcome.approvalRequestId as string, reason: 'เลื่อนกำหนดการ' }),
      ).resolves.toEqual({ subjectType: 'wk01', subjectId: pending.id });
      expect((await ctx.db.repo(Documents).byId(pending.id))?.status).toBe('cancelled');
      expect((await ctx.db.repo(ApprovalRequests).byId(outcome.approvalRequestId as string))?.status).toBe('cancelled');
    });

    it('reopens a finished document as a draft, keeping the considered version', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk07', {
        memoDate: '2026-12-06',
        competition: 'ตอบปัญหาวิทยาศาสตร์ (สาธิต)',
        unitName: 'วิทยาศาสตร์และเทคโนโลยี',
        details: 'รายละเอียดการแข่งขัน',
        budgetAmount: '900',
        requesterName: 'ครูสาธิต วิทยาศาสตร์',
        position: 'ครู',
      });
      const outcome = await submitDocument(ctx.db, as('teacher-sci'), created.id, 1);
      await expect(reopenDocument(ctx.db, as('teacher-sci'), created.id, 'แก้ไขงบประมาณ')).rejects.toMatchObject({
        code: 'CONFLICT',
      });
      await decideAs('deputy', outcome.approvalRequestId as string, 'approve');
      await expect(reopenDocument(ctx.db, as('teacher-sci'), created.id, '')).rejects.toMatchObject({ code: 'VALIDATION' });
      await reopenDocument(ctx.db, as('teacher-sci'), created.id, 'แก้ไขงบประมาณ');
      const reopened = await getDocument(ctx.db, as('teacher-sci'), created.id);
      expect(reopened.item.status).toBe('draft');
      expect(reopened.canEdit).toBe(true);
      const versions = await ctx.db.repo(DocumentVersions).filter((version) => version.document_id === created.id);
      expect(versions.map((version) => version.status)).toEqual(['approved']);
    });
  });

  describe('access', () => {
    it('shows a document to its owner, the head of the department, the office, executives and its approvers only', async () => {
      const created = await createDocument(ctx.db, as('teacher-sci'), 'wk01', EXCHANGE);
      await expect(getDocument(ctx.db, as('teacher-tha'), created.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(saveDocument(ctx.db, as('teacher-tha'), created.id, {}, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      await expect(submitDocument(ctx.db, as('teacher-tha'), created.id, 1)).rejects.toMatchObject({ code: 'NOT_FOUND' });

      for (const key of ['teacher-sci', 'head-sci', 'staff', 'director', 'deputy', 'auditor'] as const) {
        await expect(getDocument(ctx.db, as(key), created.id), key).resolves.toMatchObject({
          item: { referenceNo: 'WK01-2569-0001' },
        });
      }
      // เห็นได้ แต่แก้ไขหรือส่งแทนเจ้าของไม่ได้
      const forHead = await getDocument(ctx.db, as('head-sci'), created.id);
      expect(forHead).toMatchObject({ canEdit: false, canSubmit: false, canCancel: false });
      await expect(saveDocument(ctx.db, as('head-sci'), created.id, {}, 1)).rejects.toMatchObject({ code: 'FORBIDDEN' });

      const list = async (key: (typeof PERSONAS)[number]) => (await listDocuments(ctx.db, as(key))).map((item) => item.id);
      expect(await list('teacher-sci')).toEqual([created.id]);
      expect(await list('teacher-tha')).toEqual([]);
      expect(await list('head-sci')).toEqual([created.id]);
      expect(await list('staff')).toEqual([created.id]);
    });

    it('does not expose other document types through the forms module', async () => {
      const uow = ctx.db.unitOfWork({ action: 'test.otherDocument', actorId: null });
      const other = ctx.db.repo(Documents).insert({
        reference_no: 'MEMO-2569-0001',
        document_type_id: 'general_memo',
        title: 'เอกสารประเภทอื่น',
        academic_year_id: 'AY2569',
        semester_id: null,
        department_id: null,
        unit_id: null,
        owner_id: as('teacher-sci').id,
        status: 'draft',
        current_version: 1,
        official_number: null,
        official_date: null,
        urgency: 'normal',
        secrecy: 'normal',
        form_data: {},
        template_id: null,
        template_version: null,
        source_type: null,
        source_id: null,
        approval_request_id: null,
      });
      uow.add(other);
      await uow.commit();
      await expect(getDocument(ctx.db, as('teacher-sci'), other.id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
      expect(await listDocuments(ctx.db, as('teacher-sci'))).toEqual([]);
    });
  });
});
