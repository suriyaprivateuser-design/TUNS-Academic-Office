/**
 * Library Service — คลังเอกสารกลาง / Document Explorer (ข้อ 17 / 07.1)
 *
 * ไฟล์จริงอยู่ใน Google Drive หน้าเว็บแสดงจาก File Registry และ Folder Registry ใน Google Sheets
 * ทุกรายการถูกกรองสิทธิ์ที่ Server ก่อนส่งออก และการดาวน์โหลดตรวจสิทธิ์อีกครั้งที่ endpoint ของไฟล์
 */
import 'server-only';
import { z } from 'zod';
import { isModuleCode, type FileAccessLevel } from '@/config/reference';
import type { DriveAdapter } from '@/lib/drive/types';
import { forbidden, notFound, validation } from '@/lib/errors';
import type { Db } from '@/repositories/db';
import { DocumentCategories, LibraryFavorites, LibraryFiles } from '@/schemas/database/knowledge';
import { Departments, Users } from '@/schemas/database/master';
import { FileRegistry, FolderRegistry } from '@/schemas/database/system';
import type { RowOf } from '@/schemas/database/types';
import { LIBRARY_EXTENSIONS, libraryUploadSchema, type LibraryUploadInput } from '@/schemas/forms/library';
import { canReadFile, isInlinePreviewable } from './files/access';
import { ROOT_KEY } from './files/paths';
import { FileRoutingService, MODULE_RESOURCE, type BeginUploadResult, type FileRow } from './files/routing';
import type { CurrentUser } from './identity';
import { getCurrentTerm } from './settings';

type FolderRow = RowOf<typeof FolderRegistry>;

export interface FolderNode {
  id: string;
  name: string;
  parentId: string | null;
  type: FolderRow['folder_type'];
  /** true = ผู้ใช้เปิดดูไฟล์ในโฟลเดอร์นี้ได้ (false = แสดงเพื่อนำทางไปยังโฟลเดอร์ลูกเท่านั้น) */
  accessible: boolean;
  fileCount: number;
  /** หมวดหมู่ของคลังเอกสารที่โฟลเดอร์นี้เป็นที่เก็บ (null = ไม่ใช่โฟลเดอร์ของหมวดหมู่) */
  categoryId: string | null;
  /** ลิงก์เปิดโฟลเดอร์ใน Google Drive — มีเฉพาะผู้ดูแลคลัง และเฉพาะเมื่อไฟล์อยู่ใน Google Drive จริง */
  driveUrl: string | null;
}

export interface ExplorerFile {
  id: string;
  documentId: string;
  title: string;
  description: string | null;
  storedFilename: string;
  originalFilename: string;
  mimeType: string;
  size: number;
  version: number;
  folderId: string | null;
  moduleCode: string;
  categoryId: string | null;
  categoryName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  accessLevel: FileAccessLevel;
  academicYear: string | null;
  semester: string | null;
  uploadedByName: string;
  uploadedAt: string;
  isMine: boolean;
  isFavorite: boolean;
  isPinned: boolean;
  isLocked: boolean;
  previewable: boolean;
  /** รหัสรายการในคลัง (null = ไฟล์ของ Module อื่นที่แสดงใน Explorer) */
  libraryId: string | null;
  libraryVersion: number | null;
  /** อัปโหลดเวอร์ชันใหม่ได้ (ผู้นำเข้าเอกสาร หรือผู้ดูแลคลัง) */
  canManage: boolean;
  /** จัดเก็บถาวรได้ (ผู้นำเข้าเอกสาร หรือผู้มีสิทธิ์จัดเก็บถาวร) */
  canArchive: boolean;
  /** ลิงก์เปิดไฟล์ใน Google Drive — มีเฉพาะผู้ดูแลคลัง และเฉพาะเมื่อไฟล์อยู่ใน Google Drive จริง */
  driveUrl: string | null;
  /** หน้าของ record ต้นทาง สำหรับไฟล์ของ Module อื่น (เช่น คำร้องขอเวลาเรียนที่ไฟล์นี้แนบอยู่) */
  recordHref: string | null;
}

export interface ExplorerData {
  folders: FolderNode[];
  rootId: string | null;
  files: ExplorerFile[];
  categories: { id: string; name: string }[];
  departments: { id: string; name: string }[];
  academicYears: string[];
  canUpload: boolean;
  /** กลุ่มสาระที่ผู้ใช้ระบุเป็นเจ้าของเอกสารได้เมื่ออัปโหลด */
  uploadDepartments: { id: string; name: string }[];
  /** true = ผู้ใช้นำเข้าได้เฉพาะในนามกลุ่มสาระของตน จึงต้องระบุกลุ่มสาระทุกครั้ง */
  uploadDepartmentRequired: boolean;
  storage: 'google-drive' | 'local';
}

/** รหัสหมวดหมู่ที่อยู่ท้าย folder_key ของโฟลเดอร์หมวดหมู่ในคลัง เช่น `…/cat:manual` */
function categoryCodeOf(folderKey: string | null | undefined): string | null {
  return /(?:^|\/)cat:([^/]+)$/.exec(folderKey ?? '')?.[1] ?? null;
}

/** หน้าของ record ต้นทางของไฟล์ที่ไม่ได้อยู่ในคลัง — เฉพาะ Module ที่เปิดใช้แล้ว */
function recordHrefOf(file: FileRow): string | null {
  return file.module_code === 'CL' && file.record_id ? `/class-leave/${file.record_id}` : null;
}

function canSeeFolder(user: CurrentUser, folder: FolderRow): boolean {
  if (folder.status === 'archived' || folder.status === 'creating') return false;
  switch (folder.access_scope) {
    case 'staff':
      return true;
    case 'system':
      return user.permissions.can('intelligence.admin', 'view');
    case 'module': {
      if (!folder.module_code) return user.permissions.can('knowledge.library', 'manage');
      return isModuleCode(folder.module_code)
        ? user.permissions.canAll(MODULE_RESOURCE[folder.module_code], 'view')
        : false;
    }
    case 'record':
      return (
        folder.owner_user_id === user.id ||
        (isModuleCode(folder.module_code ?? '')
          ? user.permissions.canAll(MODULE_RESOURCE[folder.module_code as keyof typeof MODULE_RESOURCE], 'view')
          : false)
      );
  }
}

/** ข้อมูลทั้งหมดของ Document Explorer สำหรับผู้ใช้หนึ่งคน (กรองสิทธิ์แล้ว) */
export async function getExplorer(db: Db, user: CurrentUser, drive: DriveAdapter): Promise<ExplorerData> {
  user.permissions.assertCan('knowledge.library', 'view');
  const [folders, files, library, favorites, categories, departments, users] = await Promise.all([
    db.repo(FolderRegistry).all(),
    db.repo(FileRegistry).all(),
    db.repo(LibraryFiles).all(),
    db.repo(LibraryFavorites).filter((f) => f.user_id === user.id && f.is_active),
    db.repo(DocumentCategories).all(),
    db.repo(Departments).all(),
    db.repo(Users).all(),
  ]);
  const nameById = new Map(users.map((u) => [u.id, u.display_name]));
  const departmentName = new Map(departments.map((d) => [d.id, d.name_th]));
  const categoryName = new Map(categories.map((c) => [c.id, c.name_th]));
  const categoryIdByCode = new Map(categories.map((c) => [c.code, c.id]));
  const libraryByDocument = new Map(library.map((entry) => [entry.document_id, entry]));
  const favoriteIds = new Set(favorites.map((f) => f.library_file_id));
  const canManageLibrary = user.permissions.can('knowledge.library', 'manage');
  const canArchiveLibrary = user.permissions.can('knowledge.library', 'archive');
  // ไฟล์ใน Drive ไม่ได้แชร์ให้ผู้ใช้ทั่วไป ลิงก์ตรงจึงให้เฉพาะผู้ดูแลคลัง ซึ่งเป็นผู้ที่เข้า Drive ของระบบได้
  const linkToDrive = drive.kind === 'google-drive' && canManageLibrary;

  const visibleFiles: ExplorerFile[] = [];
  for (const file of files) {
    if (!file.is_current || file.status !== 'active' || file.archived_at) continue;
    const entry = libraryByDocument.get(file.document_id) ?? null;
    if (entry && entry.status !== 'active') continue;
    if (!(await canReadFile(db, user, file))) continue;
    visibleFiles.push({
      id: file.id,
      documentId: file.document_id,
      title: entry?.title ?? file.title ?? file.original_filename,
      description: entry?.description ?? null,
      storedFilename: file.stored_filename,
      originalFilename: file.original_filename,
      mimeType: file.mime_type,
      size: file.file_size,
      version: file.file_version,
      folderId: file.folder_id,
      moduleCode: file.module_code,
      categoryId: entry?.category_id ?? null,
      categoryName: entry ? (categoryName.get(entry.category_id) ?? null) : null,
      departmentId: file.department_id,
      departmentName: file.department_id ? (departmentName.get(file.department_id) ?? null) : null,
      accessLevel: file.access_level,
      academicYear: entry?.academic_year ?? file.academic_year,
      semester: entry?.semester ?? file.semester,
      uploadedByName: nameById.get(file.uploaded_by) ?? 'ไม่ทราบชื่อ',
      uploadedAt: file.uploaded_at,
      isMine: file.uploaded_by === user.id,
      isFavorite: entry ? favoriteIds.has(entry.id) : false,
      isPinned: entry?.is_pinned ?? false,
      isLocked: file.is_locked,
      previewable: isInlinePreviewable(file.mime_type),
      libraryId: entry?.id ?? null,
      libraryVersion: entry?.version ?? null,
      canManage: entry !== null && (canManageLibrary || entry.owner_id === user.id),
      canArchive: entry !== null && (canArchiveLibrary || entry.owner_id === user.id),
      driveUrl:
        linkToDrive && file.drive_file_id
          ? `https://drive.google.com/file/d/${encodeURIComponent(file.drive_file_id)}/view`
          : null,
      recordHref: entry ? null : recordHrefOf(file),
    });
  }
  visibleFiles.sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.uploadedAt.localeCompare(a.uploadedAt));

  // โฟลเดอร์: แสดงโฟลเดอร์ที่เข้าถึงได้ และโฟลเดอร์แม่ของมัน (เพื่อให้โครงสร้างต่อเนื่อง)
  const byId = new Map(folders.map((folder) => [folder.id, folder]));
  const counts = new Map<string, number>();
  for (const file of visibleFiles) {
    if (file.folderId) counts.set(file.folderId, (counts.get(file.folderId) ?? 0) + 1);
  }
  const accessible = new Set(folders.filter((folder) => canSeeFolder(user, folder)).map((f) => f.id));
  // โฟลเดอร์ที่มีไฟล์ซึ่งผู้ใช้เปิดได้ ถือว่าเข้าถึงได้
  for (const id of counts.keys()) accessible.add(id);
  const shown = new Set<string>();
  for (const id of accessible) {
    let current: FolderRow | undefined = byId.get(id);
    while (current && !shown.has(current.id)) {
      shown.add(current.id);
      current = byId.get(current.parent_folder_id ?? '');
    }
  }
  const root = folders.find((folder) => folder.folder_key === ROOT_KEY) ?? null;
  const canUpload = user.permissions.can('knowledge.library', 'create');
  const uploadDepartments = canUpload
    ? departments
        .filter((d) => d.status === 'active' && canOwnFor(user, d.id))
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((d) => ({ id: d.id, name: d.name_th }))
    : [];
  return {
    rootId: root?.id ?? null,
    folders: folders
      .filter((folder) => shown.has(folder.id) && folder.id !== root?.id)
      .map((folder) => ({
        id: folder.id,
        name: folder.folder_name,
        parentId: folder.parent_folder_id === root?.id ? null : folder.parent_folder_id,
        type: folder.folder_type,
        accessible: accessible.has(folder.id),
        fileCount: counts.get(folder.id) ?? 0,
        categoryId: categoryIdByCode.get(categoryCodeOf(folder.folder_key) ?? '') ?? null,
        driveUrl:
          linkToDrive && folder.drive_folder_id
            ? `https://drive.google.com/drive/folders/${encodeURIComponent(folder.drive_folder_id)}`
            : null,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'th', { numeric: true })),
    files: visibleFiles,
    categories: categories
      .filter((c) => c.is_active)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => ({ id: c.id, name: c.name_th })),
    departments: departments
      .filter((d) => d.status === 'active')
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((d) => ({ id: d.id, name: d.name_th })),
    academicYears: Array.from(
      new Set(visibleFiles.map((file) => file.academicYear).filter((y): y is string => !!y)),
    ).sort((a, b) => b.localeCompare(a)),
    canUpload,
    uploadDepartments,
    uploadDepartmentRequired: mustNameDepartment(user, uploadDepartments.length),
    storage: drive.kind === 'google-drive' ? 'google-drive' : 'local',
  };
}

/** ผู้ใช้นำเข้าเอกสารในนามกลุ่มสาระนี้ได้หรือไม่ (หัวหน้ากลุ่มสาระ = เฉพาะกลุ่มของตน) */
function canOwnFor(user: CurrentUser, departmentId: string): boolean {
  return user.permissions.canOnRecord('knowledge.library', 'create', { departmentId });
}

/**
 * ผู้ที่นำเข้าได้เฉพาะในขอบเขตกลุ่มสาระของตน (ไม่ได้ดูแลทั้งคลัง) ต้องระบุกลุ่มสาระเจ้าของเอกสารทุกครั้ง
 * เพื่อให้เอกสารทุกฉบับของกลุ่มสาระค้นและตรวจสอบย้อนหลังได้ตามกลุ่มสาระ
 */
function mustNameDepartment(user: CurrentUser, ownableDepartments: number): boolean {
  return ownableDepartments > 0 && !user.permissions.canAll('knowledge.library', 'create');
}

export { LIBRARY_EXTENSIONS, libraryUploadSchema, type LibraryUploadInput };

function parseUpload(input: unknown): LibraryUploadInput {
  const parsed = libraryUploadSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] ??= issue.message;
    throw validation('ข้อมูลไม่ถูกต้อง', fieldErrors);
  }
  return parsed.data;
}

/** เริ่มอัปโหลดเอกสารเข้าคลัง: ระบบเลือกโฟลเดอร์และตั้งชื่อไฟล์ให้ ผู้ใช้ไม่ต้องจัดการเอง */
export async function beginLibraryUpload(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  input: unknown,
  origin: string,
): Promise<BeginUploadResult> {
  const data = parseUpload(input);

  let documentId: string | null = null;
  let categoryId = data.categoryId;
  let accessLevel: LibraryUploadInput['accessLevel'] = data.accessLevel;
  let ownerDepartmentId = data.departmentId;
  if (data.libraryId) {
    const entry = await db.repo(LibraryFiles).byId(data.libraryId);
    if (!entry || entry.status !== 'active') throw notFound('ไม่พบเอกสารเดิม');
    if (!user.permissions.can('knowledge.library', 'manage') && entry.owner_id !== user.id) {
      throw forbidden('คุณไม่มีสิทธิ์อัปโหลดเวอร์ชันใหม่ของเอกสารนี้');
    }
    documentId = entry.document_id;
    // เวอร์ชันใหม่อยู่ในหมวดและระดับการเข้าถึงเดิมของเอกสารเสมอ ไม่รับค่าจากคำขอ
    categoryId = entry.category_id;
    accessLevel = entry.access_level;
    ownerDepartmentId = entry.department_id;
  } else {
    user.permissions.assertCan('knowledge.library', 'create');
    if (accessLevel === 'department' && !ownerDepartmentId) {
      throw validation('กรุณาเลือกกลุ่มสาระ', { departmentId: 'กรุณาเลือกกลุ่มสาระ' });
    }
    if (ownerDepartmentId) {
      const department = await db.repo(Departments).byId(ownerDepartmentId);
      if (department?.status !== 'active') {
        throw validation('ไม่พบกลุ่มสาระที่เลือก', { departmentId: 'ไม่พบกลุ่มสาระที่เลือก' });
      }
      if (!canOwnFor(user, ownerDepartmentId)) {
        throw forbidden('คุณนำเข้าเอกสารในนามกลุ่มสาระนี้ไม่ได้');
      }
    } else {
      const ownable = await db.repo(Departments).filter((d) => d.status === 'active' && canOwnFor(user, d.id));
      if (mustNameDepartment(user, ownable.length)) {
        throw validation('กรุณาเลือกกลุ่มสาระเจ้าของเอกสาร', { departmentId: 'กรุณาเลือกกลุ่มสาระเจ้าของเอกสาร' });
      }
    }
  }
  const category = await db.repo(DocumentCategories).byId(categoryId);
  if (!category?.is_active) throw validation('ไม่พบหมวดหมู่ที่เลือก', { categoryId: 'ไม่พบหมวดหมู่ที่เลือก' });

  const term = await getCurrentTerm(db);
  if (!term) throw validation('ยังไม่ได้ตั้งค่าปีการศึกษาปัจจุบัน กรุณาติดต่อผู้ดูแลระบบ');

  const sequenceKey = `LIB-${term.year}`;
  let referenceId = '{{seq:lib:4}}';
  let academicYear = term.year;
  if (documentId) {
    // เวอร์ชันใหม่ใช้ปีและเลขอ้างอิงเดิมของเอกสาร
    const previous = await db
      .repo(FileRegistry)
      .find((file) => file.document_id === documentId && file.status !== 'void');
    const match = /^TUNS-LIB-(\d{4})-(.+)-v\d{2}\./.exec(previous?.stored_filename ?? '');
    if (match?.[1] && match[2]) {
      academicYear = match[1];
      referenceId = match[2];
    }
  }
  return new FileRoutingService(db, drive).begin(
    user.id,
    {
      route: {
        moduleCode: 'LIB',
        documentType: 'library',
        academicYear,
        semester: term.semester,
        category: { key: category.code, name: category.folder_name },
      },
      filename: data.filename,
      size: data.size,
      title: data.title,
      documentId,
      departmentId: ownerDepartmentId,
      accessLevel: accessLevel as FileAccessLevel,
      referenceId,
      sequence: referenceId.includes('{{seq:') ? { name: 'lib', key: sequenceKey } : undefined,
      // SVG ต้องผ่านการตรวจที่ Server จึงไม่รับผ่านช่องทางนี้
      policy: { allowedExtensions: [...LIBRARY_EXTENSIONS] },
    },
    origin,
  );
}

/** ผู้ใช้ยกเลิกการอัปโหลดที่ยังไม่เสร็จ (เฉพาะรายการของตนเอง) */
export async function cancelLibraryUpload(db: Db, drive: DriveAdapter, user: CurrentUser, fileId: string) {
  await new FileRoutingService(db, drive).cancel(user.id, fileId);
}

const completeSchema = z.object({ description: z.string().trim().max(500).optional() });

/**
 * ยืนยันการอัปโหลดและลงทะเบียนเอกสารในคลัง — ถึงขั้นนี้จึงถือว่า “อัปโหลดสำเร็จ”
 *
 * หมวดหมู่ ระดับการเข้าถึง กลุ่มสาระ และชื่อเอกสาร ใช้ค่าที่ตรวจและบันทึกไว้ตอนเริ่มอัปโหลด (แถวของไฟล์และโฟลเดอร์ปลายทาง)
 * ไม่รับจากคำขอนี้อีก — คำขอยืนยันจึงเปลี่ยนสิ่งที่ตรวจสิทธิ์ไปแล้วไม่ได้
 */
export async function completeLibraryUpload(
  db: Db,
  drive: DriveAdapter,
  user: CurrentUser,
  fileId: string,
  input: unknown,
): Promise<{ libraryId: string; duplicateOf: string | null; version: number }> {
  const details = completeSchema.safeParse(input);
  if (!details.success) throw validation('คำอธิบายยาวเกิน 500 ตัวอักษร', { description: 'ยาวเกิน 500 ตัวอักษร' });
  const description = details.data.description || null;

  const { file, duplicateOf } = await new FileRoutingService(db, drive).complete(user.id, fileId);
  if (file.module_code !== 'LIB') throw notFound('ไม่พบรายการอัปโหลด');
  const title = file.title ?? file.original_filename;
  const repo = db.repo(LibraryFiles);
  const existing = await repo.find((entry) => entry.document_id === file.document_id);
  const uow = db.unitOfWork({ action: 'library.register', actorId: user.id, idempotencyKey: fileId });
  let libraryId: string;
  if (existing) {
    libraryId = existing.id;
    // เรียกซ้ำหลังลงทะเบียนแล้ว (เช่น เครือข่ายส่งซ้ำ) ไม่ต้องเขียนอะไรอีก
    if (existing.current_file_id === file.id) {
      return { libraryId, duplicateOf, version: file.file_version };
    }
    uow.add(
      repo.update(existing.id, {
        current_file_id: file.id,
        current_version: file.file_version,
        title,
        description,
      }),
    );
  } else {
    // หมวดหมู่ = หมวดของโฟลเดอร์ปลายทางที่ระบบเลือกไว้ตอนเริ่มอัปโหลด
    const folder = file.folder_id ? await db.repo(FolderRegistry).byId(file.folder_id) : null;
    const categoryCode = categoryCodeOf(folder?.folder_key);
    const category = categoryCode
      ? await db.repo(DocumentCategories).find((row) => row.code === categoryCode)
      : null;
    if (!category) throw notFound('ไม่พบหมวดหมู่ของเอกสารนี้');
    const created = repo.insert({
      document_id: file.document_id,
      current_file_id: file.id,
      title,
      description,
      category_id: category.id,
      academic_year: file.academic_year,
      semester: file.semester,
      department_id: file.department_id,
      access_level: file.access_level === 'record' ? 'restricted' : file.access_level,
      owner_id: user.id,
      is_pinned: false,
      current_version: file.file_version,
      status: 'active',
    });
    libraryId = created.id;
    uow.add(created);
  }
  uow.audit({
    action: existing ? 'library.newVersion' : 'library.add',
    category: existing ? 'update' : 'create',
    resource: 'knowledge.library',
    entityType: 'library_file',
    entityId: libraryId,
    summary: `${existing ? 'เพิ่มเวอร์ชันใหม่ของ' : 'นำเข้า'}เอกสาร “${title}” (${file.stored_filename})`,
  });
  await uow.commit();
  return { libraryId, duplicateOf, version: file.file_version };
}

async function loadEntry(db: Db, user: CurrentUser, libraryId: string) {
  const entry = await db.repo(LibraryFiles).byId(libraryId);
  const file = entry ? await db.repo(FileRegistry).byId(entry.current_file_id) : null;
  // ผู้ที่เปิดไฟล์ไม่ได้ จะได้ "ไม่พบ" เหมือนรหัสที่ไม่มีอยู่จริง
  if (!entry || !file || !(await canReadFile(db, user, file))) throw notFound('ไม่พบเอกสาร');
  return { entry, file };
}

export async function setLibraryFavorite(db: Db, user: CurrentUser, libraryId: string, favorite: boolean) {
  await loadEntry(db, user, libraryId);
  const repo = db.repo(LibraryFavorites);
  const existing = await repo.find((f) => f.user_id === user.id && f.library_file_id === libraryId);
  if (existing?.is_active === favorite || (!existing && !favorite)) return;
  const uow = db.unitOfWork({ action: 'library.favorite', actorId: user.id });
  uow.add(
    existing
      ? repo.update(existing.id, { is_active: favorite })
      : repo.insert({ user_id: user.id, library_file_id: libraryId, is_active: true }),
  );
  await uow.commit();
}

/**
 * จัดเก็บถาวร: ซ่อนจากคลัง ไฟล์ใน Google Drive ยังอยู่ครบ (ระบบไม่ลบไฟล์)
 *
 * ไฟล์ทุกเวอร์ชันของเอกสารถูกทำเครื่องหมายจัดเก็บถาวรใน File Registry ไปพร้อมกัน เพื่อให้ลิงก์ตรงของไฟล์
 * ที่เคยส่งต่อกันไว้ใช้ไม่ได้อีก (ดู `canReadFile`) — เหลือเพียงผู้นำเข้าและผู้ดูแลคลังที่ยังเปิดได้
 */
export async function archiveLibraryFile(db: Db, user: CurrentUser, libraryId: string, expectedVersion: number) {
  const { entry } = await loadEntry(db, user, libraryId);
  if (!user.permissions.can('knowledge.library', 'archive') && entry.owner_id !== user.id) throw forbidden();
  const files = db.repo(FileRegistry);
  const versions = await files.filter(
    (row) => row.document_id === entry.document_id && row.status !== 'void' && row.status !== 'archived',
  );
  const uow = db.unitOfWork({ action: 'library.archive', actorId: user.id });
  const archived = { status: 'archived', archived_at: uow.now, archived_by: user.id } as const;
  uow.add(db.repo(LibraryFiles).update(libraryId, archived, expectedVersion));
  for (const row of versions) uow.add(files.update(row.id, archived));
  uow.audit({
    action: 'library.archive',
    category: 'archive',
    resource: 'knowledge.library',
    entityType: 'library_file',
    entityId: libraryId,
    summary: `จัดเก็บถาวรเอกสาร “${entry.title}”`,
  });
  await uow.commit();
}

export interface FileVersion {
  fileId: string;
  version: number;
  storedFilename: string;
  size: number;
  uploadedByName: string;
  uploadedAt: string;
  isCurrent: boolean;
}

export async function listVersions(db: Db, user: CurrentUser, fileId: string): Promise<FileVersion[]> {
  const file = await db.repo(FileRegistry).byId(fileId);
  if (!file || !(await canReadFile(db, user, file))) throw notFound('ไม่พบเอกสาร');
  const [versions, users] = await Promise.all([
    db
      .repo(FileRegistry)
      .filter((row) => row.document_id === file.document_id && row.upload_status === 'verified'),
    db.repo(Users).all(),
  ]);
  const nameById = new Map(users.map((u) => [u.id, u.display_name]));
  return versions
    .sort((a, b) => b.file_version - a.file_version)
    .map((row) => ({
      fileId: row.id,
      version: row.file_version,
      storedFilename: row.stored_filename,
      size: row.file_size,
      uploadedByName: nameById.get(row.uploaded_by) ?? 'ไม่ทราบชื่อ',
      uploadedAt: row.uploaded_at,
      isCurrent: row.is_current,
    }));
}

export type { FileRow };
