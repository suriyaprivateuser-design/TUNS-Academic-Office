import { beforeEach, describe, expect, it } from 'vitest';
import { ApprovalRequests } from '@/schemas/database/document';
import { FileRegistry, FolderRegistry } from '@/schemas/database/system';
import { EMPTY_CLASS_LEAVE_DRAFT, type ClassLeaveDraftInput } from '@/schemas/forms/class-leave';
import { createDraft, decideClassLeave, submitRequest } from '@/services/class-leave';
import {
  MAX_ATTACHMENTS_PER_REQUEST,
  beginAttachmentUpload,
  completeAttachmentUpload,
  listAttachments,
  removeAttachment,
} from '@/services/class-leave-files';
import { demoStudentId, demoUserId, seedDemoData } from '@/services/demo-seed';
import { canReadFile } from '@/services/files/access';
import { loadCurrentUser, type CurrentUser } from '@/services/identity';
import { departmentId } from '@/services/reference-data';
import { HTML_BYTES, PDF_BYTES, PNG_BYTES, createTestContext } from '../helpers/context';

const ORIGIN = 'http://localhost:3000';
const MONDAY = '2026-12-07';
const CHAIN = ['head-sci', 'staff', 'academic-head', 'deputy', 'director'];

type Context = ReturnType<typeof createTestContext>;

describe('class leave attachments', () => {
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
    activityName: 'แข่งขันตอบปัญหาวิทยาศาสตร์',
    rationale: 'ได้รับหนังสือเชิญจากหน่วยงานจัดการแข่งขัน',
    location: 'หอประชุม',
    departmentId: departmentId('SCI'),
    studentIds: [demoStudentId(4, 1, 1), demoStudentId(5, 2, 1)],
    days: [{ date: MONDAY, mode: 'periods', periodNos: [1, 2] }],
    formStep: 5,
  };

  async function upload(key: string, filename = 'หนังสือเชิญ.pdf', data: Uint8Array = PDF_BYTES) {
    const begun = await beginAttachmentUpload(
      ctx.db,
      ctx.drive,
      as(key),
      requestId,
      { filename, size: data.byteLength, title: 'หนังสือเชิญ' },
      ORIGIN,
    );
    await ctx.drive.receiveSessionUpload(begun.uploadUrl.split('/').pop() as string, data);
    return { begun, view: await completeAttachmentUpload(ctx.db, ctx.drive, as(key), begun.fileId) };
  }

  async function approveAll() {
    const submitted = await submitRequest(ctx.db, as('teacher-sci'), requestId, 1);
    for (const key of CHAIN) {
      const approval = await ctx.db.repo(ApprovalRequests).byId(submitted.approvalRequestId);
      if (!approval || approval.status !== 'pending') break;
      await decideClassLeave(ctx.db, as(key), {
        requestId: approval.id,
        decision: 'approve',
        expectedVersion: approval.version,
      });
    }
  }

  beforeEach(async () => {
    ctx = createTestContext();
    await seedDemoData(ctx.db, { samples: false });
    for (const key of [...CHAIN, 'teacher-sci', 'teacher-tha', 'teacher-soc', 'auditor']) {
      const user = await loadCurrentUser(ctx.db, demoUserId(key));
      if (!user) throw new Error(`persona ${key} was not seeded`);
      users[key] = user;
    }
    requestId = (await createDraft(ctx.db, as('teacher-sci'), draft)).id;
  });

  it('routes the file to the record folder with a standard name and records verified metadata', async () => {
    const { begun, view } = await upload('teacher-sci');
    expect(begun.target).toBe('app');
    expect(begun.storedFilename).toMatch(/^TUNS-CL-2569-0001-A01-v01\.pdf$/);
    expect(view).toMatchObject({ filename: 'หนังสือเชิญ.pdf', mimeType: 'application/pdf', previewable: true });

    const file = await ctx.db.repo(FileRegistry).byId(begun.fileId);
    expect(file).toMatchObject({
      module_code: 'CL',
      document_type: 'attachment',
      record_id: requestId,
      reference_id: 'CL-2569-0001',
      access_level: 'record',
      upload_status: 'verified',
      status: 'active',
      is_current: true,
      file_size: PDF_BYTES.byteLength,
    });
    const folder = await ctx.db.repo(FolderRegistry).byId(file?.folder_id);
    expect(folder?.folder_name).toBe('02_เอกสารประกอบ');
    expect(folder?.access_scope).toBe('record');

    const second = await upload('teacher-sci', 'กำหนดการ.png', PNG_BYTES);
    expect(second.begun.storedFilename).toMatch(/^TUNS-CL-2569-0001-A02-v01\.png$/);
    expect((await listAttachments(ctx.db, as('teacher-sci'), requestId)).map((item) => item.filename)).toEqual([
      'หนังสือเชิญ.pdf',
      'กำหนดการ.png',
    ]);
  });

  it('refuses people who cannot edit the request, without revealing that it exists', async () => {
    await expect(
      beginAttachmentUpload(ctx.db, ctx.drive, as('teacher-tha'), requestId, { filename: 'a.pdf', size: 10 }, ORIGIN),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const { begun } = await upload('teacher-sci');
    expect(await listAttachments(ctx.db, as('teacher-tha'), requestId)).toEqual([]);
    const file = await ctx.db.repo(FileRegistry).byId(begun.fileId);
    if (!file) throw new Error('file row missing');
    expect(await canReadFile(ctx.db, as('teacher-tha'), file)).toBe(false);
    expect(await canReadFile(ctx.db, as('teacher-sci'), file)).toBe(true);
    await expect(removeAttachment(ctx.db, ctx.drive, as('teacher-tha'), begun.fileId)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('rejects disallowed types and files whose content does not match the extension', async () => {
    await expect(
      beginAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), requestId, { filename: 'run.exe', size: 10 }, ORIGIN),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
    await expect(
      beginAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), requestId, { filename: 'page.html', size: 10 }, ORIGIN),
    ).rejects.toMatchObject({ code: 'VALIDATION' });

    // ไฟล์ HTML ที่ตั้งชื่อเป็น .pdf: ตรวจจากเนื้อไฟล์จริง ไม่เชื่อนามสกุล
    const begun = await beginAttachmentUpload(
      ctx.db,
      ctx.drive,
      as('teacher-sci'),
      requestId,
      { filename: 'ปลอม.pdf', size: HTML_BYTES.byteLength },
      ORIGIN,
    );
    await ctx.drive.receiveSessionUpload(begun.uploadUrl.split('/').pop() as string, HTML_BYTES);
    await expect(completeAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), begun.fileId)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect(await ctx.db.repo(FileRegistry).byId(begun.fileId)).toMatchObject({ upload_status: 'failed', status: 'void' });
    expect(await listAttachments(ctx.db, as('teacher-sci'), requestId)).toEqual([]);
  });

  it('never reports success before the bytes are actually stored', async () => {
    const begun = await beginAttachmentUpload(
      ctx.db,
      ctx.drive,
      as('teacher-sci'),
      requestId,
      { filename: 'ยังไม่ส่ง.pdf', size: PDF_BYTES.byteLength },
      ORIGIN,
    );
    await expect(completeAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), begun.fileId)).rejects.toMatchObject({
      code: 'VALIDATION',
    });
    expect((await ctx.db.repo(FileRegistry).byId(begun.fileId))?.upload_status).toBe('pending');
    expect(await listAttachments(ctx.db, as('teacher-sci'), requestId)).toEqual([]);
  });

  it('removes an attachment from the request without deleting the stored file', async () => {
    const { begun } = await upload('teacher-sci');
    const before = await ctx.db.repo(FileRegistry).byId(begun.fileId);
    await removeAttachment(ctx.db, ctx.drive, as('teacher-sci'), begun.fileId);
    const after = await ctx.db.repo(FileRegistry).byId(begun.fileId);
    expect(after).toMatchObject({ status: 'void', is_current: false });
    expect(await listAttachments(ctx.db, as('teacher-sci'), requestId)).toEqual([]);
    if (!after) throw new Error('file row missing');
    expect(await canReadFile(ctx.db, as('teacher-sci'), after)).toBe(false);
    // ไฟล์ใน Drive ยังอยู่ ไม่ถูกลบและไม่ถูกย้ายลงถังขยะ
    const item = await ctx.drive.getItem(before?.drive_file_id ?? '');
    expect(item).toMatchObject({ trashed: false });
  });

  it('limits the number of attachments per request', async () => {
    for (let index = 0; index < MAX_ATTACHMENTS_PER_REQUEST; index += 1) {
      await upload('teacher-sci', `ไฟล์-${index + 1}.pdf`);
    }
    await expect(
      beginAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), requestId, { filename: 'เกิน.pdf', size: 10 }, ORIGIN),
    ).rejects.toMatchObject({ code: 'VALIDATION' });
  });

  it('locks attachments once the request is submitted; approvers can read, notified teachers cannot', async () => {
    const { begun } = await upload('teacher-sci');
    await approveAll();
    const file = await ctx.db.repo(FileRegistry).byId(begun.fileId);
    if (!file) throw new Error('file row missing');

    await expect(
      beginAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), requestId, { filename: 'เพิ่ม.pdf', size: 10 }, ORIGIN),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(removeAttachment(ctx.db, ctx.drive, as('teacher-sci'), begun.fileId)).rejects.toMatchObject({
      code: 'CONFLICT',
    });

    expect(await canReadFile(ctx.db, as('director'), file)).toBe(true);
    expect(await canReadFile(ctx.db, as('head-sci'), file)).toBe(true);
    expect(await canReadFile(ctx.db, as('auditor'), file)).toBe(true);
    // ครูผู้สอนที่ได้รับแจ้งเห็นเฉพาะนักเรียนและคาบของตนในหน้าจอ ไม่ได้สิทธิ์เปิดไฟล์แนบของคำร้อง
    expect(await canReadFile(ctx.db, as('teacher-soc'), file)).toBe(false);
    expect(await listAttachments(ctx.db, as('teacher-soc'), requestId)).toEqual([]);
  });
});
