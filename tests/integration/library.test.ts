import { beforeEach, describe, expect, it } from 'vitest';
import type { DriveAdapter } from '@/lib/drive/types';
import { AppError } from '@/lib/errors';
import { LibraryFavorites, LibraryFiles } from '@/schemas/database/knowledge';
import { AuditLogs, FileRegistry } from '@/schemas/database/system';
import { EMPTY_CLASS_LEAVE_DRAFT } from '@/schemas/forms/class-leave';
import { createDraft } from '@/services/class-leave';
import { beginAttachmentUpload, completeAttachmentUpload } from '@/services/class-leave-files';
import { demoStudentId, demoUserId, seedDemoData } from '@/services/demo-seed';
import { canReadFile } from '@/services/files/access';
import { loadCurrentUser, type CurrentUser } from '@/services/identity';
import {
  archiveLibraryFile,
  beginLibraryUpload,
  cancelLibraryUpload,
  completeLibraryUpload,
  getExplorer,
  listVersions,
  setLibraryFavorite,
  type LibraryUploadInput,
} from '@/services/library';
import { departmentId } from '@/services/reference-data';
import { HTML_BYTES, PDF_BYTES, PNG_BYTES, createTestContext } from '../helpers/context';

const ORIGIN = 'http://localhost:3000';
const SCI = departmentId('SCI');
const THA = departmentId('THA');

type Context = ReturnType<typeof createTestContext>;

const bytes = (text: string) => new TextEncoder().encode(`%PDF-1.7\n% ${text}\n%%EOF\n`);

describe('central document library', () => {
  let ctx: Context;
  const users: Record<string, CurrentUser> = {};
  const as = (key: string) => {
    const user = users[key];
    if (!user) throw new Error(`unknown persona ${key}`);
    return user;
  };

  const input = (overrides: Partial<LibraryUploadInput> = {}): LibraryUploadInput => ({
    filename: 'คู่มือการวัดผล.pdf',
    size: PDF_BYTES.byteLength,
    title: 'คู่มือการวัดและประเมินผล',
    description: '',
    categoryId: 'libcat-manuals',
    accessLevel: 'staff',
    departmentId: null,
    libraryId: null,
    ...overrides,
  });

  /** อัปโหลดครบทั้งสามขั้น: เปิด session → ส่งเนื้อไฟล์ → ยืนยันและลงทะเบียนในคลัง */
  async function upload(key: string, overrides: Partial<LibraryUploadInput> = {}, data: Uint8Array = PDF_BYTES) {
    const payload = input({ size: data.byteLength, ...overrides });
    const begun = await beginLibraryUpload(ctx.db, ctx.drive, as(key), payload, ORIGIN);
    await ctx.drive.receiveSessionUpload(begun.uploadUrl.split('/').pop() as string, data);
    const done = await completeLibraryUpload(ctx.db, ctx.drive, as(key), begun.fileId, payload);
    return { begun, ...done };
  }

  const explorer = (key: string, drive: DriveAdapter = ctx.drive) => getExplorer(ctx.db, as(key), drive);
  const titles = async (key: string) => (await explorer(key)).files.map((file) => file.title);
  const readable = async (key: string, fileId: string) => {
    const file = await ctx.db.repo(FileRegistry).byId(fileId);
    if (!file) throw new Error('file row not found');
    return canReadFile(ctx.db, as(key), file);
  };

  beforeEach(async () => {
    ctx = createTestContext();
    await seedDemoData(ctx.db, { samples: false });
    for (const key of ['admin', 'director', 'academic-head', 'staff', 'head-sci', 'unit-head', 'teacher-sci', 'teacher-tha', 'auditor']) {
      users[key] = (await loadCurrentUser(ctx.db, demoUserId(key))) as CurrentUser;
    }
  });

  describe('uploading', () => {
    it('routes the file to the category folder, names it by the standard and registers it', async () => {
      const { begun, libraryId, version, duplicateOf } = await upload('staff');
      expect(begun.storedFilename).toBe('TUNS-LIB-2569-0001-v01.pdf');
      expect(version).toBe(1);
      expect(duplicateOf).toBeNull();

      const entry = await ctx.db.repo(LibraryFiles).byId(libraryId);
      expect(entry).toMatchObject({
        title: 'คู่มือการวัดและประเมินผล',
        category_id: 'libcat-manuals',
        academic_year: '2569',
        semester: '2',
        access_level: 'staff',
        owner_id: demoUserId('staff'),
        current_version: 1,
        status: 'active',
      });

      const view = await explorer('teacher-tha');
      expect(view.storage).toBe('local');
      expect(view.canUpload).toBe(false);
      const file = view.files.find((item) => item.libraryId === libraryId);
      expect(file).toMatchObject({
        title: 'คู่มือการวัดและประเมินผล',
        storedFilename: 'TUNS-LIB-2569-0001-v01.pdf',
        originalFilename: 'คู่มือการวัดผล.pdf',
        categoryName: 'คู่มือ',
        academicYear: '2569',
        semester: '2',
        version: 1,
        previewable: true,
        isMine: false,
        canManage: false,
        canArchive: false,
        driveUrl: null,
      });
      // โฟลเดอร์ปลายทาง: 03_คลังเอกสารกลาง › คู่มือ
      const folder = view.folders.find((item) => item.id === file?.folderId);
      const parent = view.folders.find((item) => item.id === folder?.parentId);
      expect(folder).toMatchObject({ name: 'คู่มือ', accessible: true, fileCount: 1, categoryId: 'libcat-manuals' });
      expect(parent).toMatchObject({ name: '03_คลังเอกสารกลาง', parentId: null, categoryId: null });

      const audit = await ctx.db.repo(AuditLogs).filter((row) => row.action === 'library.add');
      expect(audit).toHaveLength(1);
      expect(audit[0]?.entity_id).toBe(libraryId);
    });

    it('numbers documents in sequence within the academic year', async () => {
      await upload('staff');
      const second = await upload('staff', { title: 'ระเบียบการวัดผล', categoryId: 'libcat-regulations' }, bytes('second'));
      expect(second.begun.storedFilename).toBe('TUNS-LIB-2569-0002-v01.pdf');
    });

    it('does not list a document until its bytes are stored and verified', async () => {
      const payload = input();
      const begun = await beginLibraryUpload(ctx.db, ctx.drive, as('staff'), payload, ORIGIN);
      await expect(completeLibraryUpload(ctx.db, ctx.drive, as('staff'), begun.fileId, payload)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(await ctx.db.repo(LibraryFiles).count()).toBe(0);
      expect(await titles('staff')).toEqual([]);
    });

    it('rejects a file whose content does not match its extension, and lists nothing', async () => {
      const payload = input({ size: HTML_BYTES.byteLength });
      const begun = await beginLibraryUpload(ctx.db, ctx.drive, as('staff'), payload, ORIGIN);
      await ctx.drive.receiveSessionUpload(begun.uploadUrl.split('/').pop() as string, HTML_BYTES);
      await expect(completeLibraryUpload(ctx.db, ctx.drive, as('staff'), begun.fileId, payload)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      expect(await ctx.db.repo(LibraryFiles).count()).toBe(0);
    });

    it('accepts only the listed file types', async () => {
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ filename: 'macro.docm' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ filename: 'logo.svg' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });

    it('requires a title and a real category', async () => {
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ title: ' ' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { title: expect.any(String) } });
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ categoryId: 'libcat-nope' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { categoryId: expect.any(String) } });
    });

    it('lets a cancelled upload go: nothing is registered and it cannot be completed later', async () => {
      const payload = input();
      const begun = await beginLibraryUpload(ctx.db, ctx.drive, as('staff'), payload, ORIGIN);
      await cancelLibraryUpload(ctx.db, ctx.drive, as('staff'), begun.fileId);
      await expect(completeLibraryUpload(ctx.db, ctx.drive, as('staff'), begun.fileId, payload)).rejects.toMatchObject({
        code: 'VALIDATION',
      });
      // ผู้อื่นยกเลิกการอัปโหลดของคนอื่นไม่ได้
      const other = await beginLibraryUpload(ctx.db, ctx.drive, as('staff'), payload, ORIGIN);
      await expect(cancelLibraryUpload(ctx.db, ctx.drive, as('academic-head'), other.fileId)).rejects.toMatchObject({
        code: 'FORBIDDEN',
      });
    });

    it('flags a file whose bytes equal a document already in the library', async () => {
      const first = await upload('staff');
      const second = await upload('academic-head', { title: 'คู่มือ (สำเนา)' });
      expect(second.duplicateOf).toBe(first.begun.fileId);
      expect((await upload('staff', { title: 'อีกฉบับ' }, bytes('different'))).duplicateOf).toBeNull();
    });
  });

  describe('who may add documents', () => {
    it('refuses teachers and auditors', async () => {
      for (const key of ['teacher-sci', 'auditor', 'director']) {
        await expect(beginLibraryUpload(ctx.db, ctx.drive, as(key), input(), ORIGIN)).rejects.toMatchObject({
          code: 'FORBIDDEN',
        });
        expect((await explorer(key)).canUpload).toBe(false);
      }
    });

    it('lets a department head add documents for the own department only', async () => {
      const view = await explorer('head-sci');
      expect(view.canUpload).toBe(true);
      expect(view.uploadDepartments.map((department) => department.id)).toEqual([SCI]);

      await upload('head-sci', { accessLevel: 'department', departmentId: SCI });
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('head-sci'), input({ accessLevel: 'department', departmentId: THA }), ORIGIN),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      // ผู้ที่ดูแลทั้งคลังเลือกกลุ่มสาระใดก็ได้
      expect((await explorer('staff')).uploadDepartments.length).toBeGreaterThan(1);
      await upload('staff', { accessLevel: 'department', departmentId: THA, title: 'เอกสารภาษาไทย' }, bytes('tha'));
    });

    it('makes a department head name the own department on every document', async () => {
      expect((await explorer('head-sci')).uploadDepartmentRequired).toBe(true);
      // เอกสารระดับ “บุคลากรทุกคน” ของหัวหน้ากลุ่มสาระ ก็ต้องระบุว่าเป็นของกลุ่มสาระใด
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('head-sci'), input({ departmentId: null }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { departmentId: expect.any(String) } });
      const { libraryId } = await upload('head-sci', { departmentId: SCI });
      expect(await ctx.db.repo(LibraryFiles).byId(libraryId)).toMatchObject({
        department_id: SCI,
        access_level: 'staff',
      });

      // ผู้ดูแลทั้งคลัง และหัวหน้างาน (ไม่มีกลุ่มสาระให้ระบุ) นำเข้าโดยไม่ระบุกลุ่มสาระได้
      for (const key of ['staff', 'unit-head']) {
        const view = await explorer(key);
        expect(view.canUpload, key).toBe(true);
        expect(view.uploadDepartmentRequired, key).toBe(false);
      }
      expect((await explorer('unit-head')).uploadDepartments).toEqual([]);
      await upload('unit-head', { departmentId: null, title: 'แนวปฏิบัติของงาน' }, bytes('unit'));
      await upload('staff', { departmentId: null, title: 'ประกาศของสำนักงาน' }, bytes('office'));
    });

    it('requires a department for a department-only document', async () => {
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ accessLevel: 'department' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { departmentId: expect.any(String) } });
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('staff'), input({ accessLevel: 'department', departmentId: 'dept-nope' }), ORIGIN),
      ).rejects.toMatchObject({ code: 'VALIDATION' });
    });
  });

  describe('who may open a document', () => {
    it('opens a staff-wide document to everyone who signs in', async () => {
      const { begun } = await upload('staff');
      for (const key of ['teacher-sci', 'teacher-tha', 'director', 'auditor']) {
        expect(await readable(key, begun.fileId), key).toBe(true);
        expect(await titles(key), key).toEqual(['คู่มือการวัดและประเมินผล']);
      }
    });

    it('keeps a department-only document inside that department and the library managers', async () => {
      const { begun } = await upload('head-sci', { accessLevel: 'department', departmentId: SCI });
      const expected: Record<string, boolean> = {
        'head-sci': true, // ผู้นำเข้า
        'teacher-sci': true, // ครูในกลุ่มสาระเดียวกัน
        staff: true, // ผู้ดูแลคลัง
        admin: true,
        'teacher-tha': false,
        'unit-head': false,
        director: false,
        'academic-head': false,
        auditor: false,
      };
      for (const [key, allowed] of Object.entries(expected)) {
        expect(await readable(key, begun.fileId), key).toBe(allowed);
        expect((await titles(key)).length, key).toBe(allowed ? 1 : 0);
      }
    });

    it('keeps a restricted document to its owner and the library managers', async () => {
      const { begun } = await upload('academic-head', { accessLevel: 'restricted' });
      const expected: Record<string, boolean> = {
        'academic-head': true,
        staff: true,
        admin: true,
        'teacher-sci': false,
        'head-sci': false,
        director: false,
        auditor: false,
      };
      for (const [key, allowed] of Object.entries(expected)) {
        expect(await readable(key, begun.fileId), key).toBe(allowed);
        expect((await titles(key)).length, key).toBe(allowed ? 1 : 0);
      }
    });

    it('shows files of other modules only to those who may open them, with their folders', async () => {
      const draft = await createDraft(
        ctx.db,
        as('teacher-sci'),
        {
          ...EMPTY_CLASS_LEAVE_DRAFT,
          activityName: 'แข่งขันตอบปัญหาวิทยาศาสตร์',
          departmentId: SCI,
          studentIds: [demoStudentId(4, 1, 1)],
        },
        'library-test-draft',
      );
      const begun = await beginAttachmentUpload(
        ctx.db,
        ctx.drive,
        as('teacher-sci'),
        draft.id,
        { filename: 'หนังสือเชิญ.png', size: PNG_BYTES.byteLength, title: 'หนังสือเชิญ' },
        ORIGIN,
      );
      await ctx.drive.receiveSessionUpload(begun.uploadUrl.split('/').pop() as string, PNG_BYTES);
      await completeAttachmentUpload(ctx.db, ctx.drive, as('teacher-sci'), begun.fileId);

      const mine = await explorer('teacher-sci');
      const file = mine.files.find((item) => item.id === begun.fileId);
      expect(file).toMatchObject({ libraryId: null, moduleCode: 'CL', isMine: true, canManage: false, canArchive: false });
      expect(file?.recordHref).toBe(`/class-leave/${draft.id}`);
      // โซ่โฟลเดอร์ครบตั้งแต่ระดับบนสุดถึงโฟลเดอร์ของไฟล์
      const byId = new Map(mine.folders.map((folder) => [folder.id, folder]));
      const chain: string[] = [];
      for (let current = byId.get(file?.folderId ?? ''); current; current = byId.get(current.parentId ?? '')) {
        chain.unshift(current.name);
      }
      expect(chain[0]).toBe('01_ปีการศึกษา');
      expect(chain.at(-1)).toBe('02_เอกสารประกอบ');

      const other = await explorer('teacher-tha');
      expect(other.files).toEqual([]);
      expect(other.folders).toEqual([]);
    });
  });

  describe('versions', () => {
    it('adds a new version under the same reference and keeps the earlier file as history', async () => {
      const first = await upload('staff');
      const second = await upload(
        'staff',
        { libraryId: first.libraryId, title: 'คู่มือการวัดและประเมินผล (ปรับปรุง)', filename: 'ฉบับแก้ไข.pdf' },
        bytes('v2'),
      );
      expect(second.libraryId).toBe(first.libraryId);
      expect(second.version).toBe(2);
      expect(second.begun.storedFilename).toBe('TUNS-LIB-2569-0001-v02.pdf');

      const view = await explorer('teacher-sci');
      expect(view.files).toHaveLength(1);
      expect(view.files[0]).toMatchObject({ id: second.begun.fileId, version: 2, title: 'คู่มือการวัดและประเมินผล (ปรับปรุง)' });

      const versions = await listVersions(ctx.db, as('teacher-sci'), second.begun.fileId);
      expect(versions.map((item) => [item.version, item.isCurrent, item.storedFilename])).toEqual([
        [2, true, 'TUNS-LIB-2569-0001-v02.pdf'],
        [1, false, 'TUNS-LIB-2569-0001-v01.pdf'],
      ]);
      // ไฟล์เวอร์ชันก่อนยังเปิดได้และยังอยู่ในพื้นที่จัดเก็บ (ไม่ถูกเขียนทับ)
      expect(await readable('teacher-sci', first.begun.fileId)).toBe(true);
      const earlier = await ctx.db.repo(FileRegistry).byId(first.begun.fileId);
      expect(earlier).toMatchObject({ status: 'superseded', is_current: false });
      expect((await ctx.drive.getItem(earlier?.drive_file_id ?? ''))?.trashed).toBe(false);
    });

    it('lets only the owner or a library manager add a version', async () => {
      const { libraryId } = await upload('academic-head');
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('head-sci'), input({ libraryId }), ORIGIN),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(
        beginLibraryUpload(ctx.db, ctx.drive, as('teacher-sci'), input({ libraryId }), ORIGIN),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await upload('staff', { libraryId }, bytes('by manager'))).version).toBe(2);
    });

    it('keeps the category and the access level of the document, whatever the request says', async () => {
      const first = await upload('head-sci', { accessLevel: 'department', departmentId: SCI });
      const second = await upload(
        'head-sci',
        { libraryId: first.libraryId, accessLevel: 'staff', departmentId: null, categoryId: 'libcat-forms' },
        bytes('v2'),
      );
      const entry = await ctx.db.repo(LibraryFiles).byId(first.libraryId);
      expect(entry).toMatchObject({ access_level: 'department', department_id: SCI, category_id: 'libcat-manuals' });
      const file = await ctx.db.repo(FileRegistry).byId(second.begun.fileId);
      expect(file).toMatchObject({ access_level: 'department', department_id: SCI });
      expect(await readable('teacher-tha', second.begun.fileId)).toBe(false);
    });

    it('does not reveal the versions of a document the user cannot open', async () => {
      const { begun } = await upload('staff', { accessLevel: 'restricted' });
      await expect(listVersions(ctx.db, as('teacher-sci'), begun.fileId)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    });
  });

  describe('favourites', () => {
    it('is personal and can be switched off again', async () => {
      const { libraryId } = await upload('staff');
      await setLibraryFavorite(ctx.db, as('teacher-sci'), libraryId, true);
      await setLibraryFavorite(ctx.db, as('teacher-sci'), libraryId, true); // กดซ้ำไม่สร้างแถวซ้ำ
      expect(await ctx.db.repo(LibraryFavorites).count()).toBe(1);
      expect((await explorer('teacher-sci')).files[0]?.isFavorite).toBe(true);
      expect((await explorer('teacher-tha')).files[0]?.isFavorite).toBe(false);

      await setLibraryFavorite(ctx.db, as('teacher-sci'), libraryId, false);
      expect((await explorer('teacher-sci')).files[0]?.isFavorite).toBe(false);
    });

    it('cannot be used to probe documents the user cannot open', async () => {
      const { libraryId } = await upload('staff', { accessLevel: 'restricted' });
      await expect(setLibraryFavorite(ctx.db, as('teacher-sci'), libraryId, true)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });

  describe('archiving', () => {
    it('hides the document from the library but deletes nothing', async () => {
      const { libraryId, begun } = await upload('staff');
      const entry = await ctx.db.repo(LibraryFiles).byId(libraryId);
      await archiveLibraryFile(ctx.db, as('staff'), libraryId, entry?.version ?? 0);

      expect(await titles('teacher-sci')).toEqual([]);
      expect(await titles('staff')).toEqual([]);
      const archived = await ctx.db.repo(LibraryFiles).byId(libraryId);
      expect(archived).toMatchObject({ status: 'archived', archived_by: demoUserId('staff') });
      const file = await ctx.db.repo(FileRegistry).byId(begun.fileId);
      expect((await ctx.drive.getItem(file?.drive_file_id ?? ''))?.trashed).toBe(false);
      expect(await ctx.db.repo(AuditLogs).filter((row) => row.action === 'library.archive')).toHaveLength(1);
    });

    it('closes every version to everyone but its uploader and the library managers', async () => {
      const first = await upload('academic-head');
      const second = await upload('academic-head', { libraryId: first.libraryId }, bytes('v2'));
      const versions = [first.begun.fileId, second.begun.fileId];
      for (const fileId of versions) expect(await readable('teacher-sci', fileId)).toBe(true);

      const entry = await ctx.db.repo(LibraryFiles).byId(first.libraryId);
      await archiveLibraryFile(ctx.db, as('staff'), first.libraryId, entry?.version ?? 0);

      // ลิงก์ตรงเดิมของทุกเวอร์ชันต้องใช้ไม่ได้อีกสำหรับผู้ที่เคยเปิดได้ในฐานะบุคลากรทั่วไป
      for (const fileId of versions) {
        expect(await ctx.db.repo(FileRegistry).byId(fileId)).toMatchObject({
          status: 'archived',
          archived_by: demoUserId('staff'),
        });
        expect(await readable('teacher-sci', fileId)).toBe(false);
        expect(await readable('director', fileId)).toBe(false);
        expect(await readable('academic-head', fileId)).toBe(true); // ผู้นำเข้า
        expect(await readable('staff', fileId)).toBe(true); // ผู้ดูแลคลัง
        expect(await readable('admin', fileId)).toBe(true);
      }
      await expect(listVersions(ctx.db, as('teacher-sci'), second.begun.fileId)).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
      const kept = await listVersions(ctx.db, as('staff'), second.begun.fileId);
      expect(kept.map((item) => [item.version, item.isCurrent])).toEqual([
        [2, true],
        [1, false],
      ]);
    });

    it('does not count an archived document as a duplicate of a new upload', async () => {
      const original = await upload('staff', {}, bytes('same content'));
      expect((await upload('staff', { title: 'สำเนาที่นำเข้าซ้ำ' }, bytes('same content'))).duplicateOf).toBe(
        original.begun.fileId,
      );

      const entry = await ctx.db.repo(LibraryFiles).byId(original.libraryId);
      await archiveLibraryFile(ctx.db, as('staff'), original.libraryId, entry?.version ?? 0);
      const copies = await ctx.db.repo(LibraryFiles).filter((row) => row.status === 'active');
      for (const copy of copies) await archiveLibraryFile(ctx.db, as('staff'), copy.id, copy.version);

      // เอกสารที่จัดเก็บถาวรแล้วไม่ได้ “อยู่ในคลัง” — นำเข้าเนื้อหาเดิมอีกครั้งได้โดยไม่ถูกเตือนว่าซ้ำ
      expect((await upload('staff', { title: 'นำกลับเข้าคลัง' }, bytes('same content'))).duplicateOf).toBeNull();
    });

    it('is allowed for the owner and for those with the archive permission only', async () => {
      const owned = await upload('academic-head');
      const entry = await ctx.db.repo(LibraryFiles).byId(owned.libraryId);
      await expect(
        archiveLibraryFile(ctx.db, as('teacher-sci'), owned.libraryId, entry?.version ?? 0),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect((await explorer('academic-head')).files[0]).toMatchObject({ canArchive: true, canManage: true });
      expect((await explorer('staff')).files[0]).toMatchObject({ canArchive: true, canManage: true });
      await archiveLibraryFile(ctx.db, as('academic-head'), owned.libraryId, entry?.version ?? 0);
    });

    it('refuses when the document changed since the user loaded it', async () => {
      const { libraryId } = await upload('staff');
      const entry = await ctx.db.repo(LibraryFiles).byId(libraryId);
      await upload('staff', { libraryId }, bytes('v2'));
      const error = await archiveLibraryFile(ctx.db, as('staff'), libraryId, entry?.version ?? 0).catch((e) => e);
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('CONFLICT');
    });
  });

  describe('links to Google Drive', () => {
    it('are given only to library managers, and only when the files really are in Google Drive', async () => {
      await upload('staff');
      const google = { kind: 'google-drive' } as DriveAdapter;
      const manager = await explorer('staff', google);
      expect(manager.storage).toBe('google-drive');
      expect(manager.files[0]?.driveUrl).toMatch(/^https:\/\/drive\.google\.com\/file\/d\/[^/]+\/view$/);
      expect(manager.folders.every((folder) => folder.driveUrl?.startsWith('https://drive.google.com/drive/folders/'))).toBe(true);

      const teacher = await explorer('teacher-sci', google);
      expect(teacher.files[0]?.driveUrl).toBeNull();
      expect(teacher.folders.every((folder) => folder.driveUrl === null)).toBe(true);

      const local = await explorer('staff');
      expect(local.files[0]?.driveUrl).toBeNull();
    });
  });
});
