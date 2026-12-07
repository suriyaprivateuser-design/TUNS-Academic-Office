'use server';

import { revalidatePath } from 'next/cache';
import { runAction, type ActionResult } from '@/lib/actions';
import { requireUserOrThrow } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { requestOrigin } from '@/lib/request-origin';
import { RATE_LIMITS } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import type { BeginUploadResult } from '@/services/files/routing';
import {
  archiveLibraryFile,
  beginLibraryUpload,
  cancelLibraryUpload,
  completeLibraryUpload,
  listVersions,
  setLibraryFavorite,
  type FileVersion,
} from '@/services/library';

/**
 * Server Actions ของคลังเอกสารกลาง — ทุก action ตรวจ session แล้วให้ service ตรวจสิทธิ์และข้อมูลนำเข้าเอง
 * (หน้าจอซ่อนปุ่มตามสิทธิ์เพื่อความสะดวกเท่านั้น ไม่ใช่การควบคุมสิทธิ์)
 */

/** ขั้นที่ 1 ของการอัปโหลด: ตรวจสิทธิ์และข้อมูล จองทะเบียนไฟล์ แล้วเปิดช่องทางส่งเนื้อไฟล์ */
export async function beginLibraryUploadAction(input: unknown): Promise<ActionResult<BeginUploadResult>> {
  const user = await requireUserOrThrow().catch(() => null);
  return runAction(
    async () => {
      const current = user ?? (await requireUserOrThrow());
      return beginLibraryUpload(getDb(), getDrive(), current, input, await requestOrigin());
    },
    user ? { rateLimit: { key: `${user.id}:upload`, rule: RATE_LIMITS.upload } } : {},
  );
}

export interface StoredLibraryFile {
  libraryId: string;
  version: number;
  /** true = มีเอกสารอื่นในคลังที่เนื้อไฟล์เหมือนกันทุกไบต์ */
  duplicate: boolean;
}

/** ขั้นที่ 3: ยืนยันว่าไฟล์ถูกจัดเก็บจริงและลงทะเบียนในคลัง — หน้าจอแสดง “จัดเก็บแล้ว” ได้ต่อเมื่อ action นี้คืน ok */
export async function completeLibraryUploadAction(
  fileId: string,
  details: { description?: string },
): Promise<ActionResult<StoredLibraryFile>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    const stored = await completeLibraryUpload(getDb(), getDrive(), user, String(fileId), {
      description: typeof details?.description === 'string' ? details.description : undefined,
    });
    revalidatePath('/library');
    return { libraryId: stored.libraryId, version: stored.version, duplicate: stored.duplicateOf !== null };
  });
}

export async function cancelLibraryUploadAction(fileId: string): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await cancelLibraryUpload(getDb(), getDrive(), user, String(fileId));
  });
}

export async function setLibraryFavoriteAction(libraryId: string, favorite: boolean): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await setLibraryFavorite(getDb(), user, String(libraryId), favorite === true);
    revalidatePath('/library');
  });
}

export async function archiveLibraryFileAction(libraryId: string, expectedVersion: number): Promise<ActionResult> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    await archiveLibraryFile(getDb(), user, String(libraryId), Number(expectedVersion));
    revalidatePath('/library');
  });
}

export async function listVersionsAction(fileId: string): Promise<ActionResult<FileVersion[]>> {
  return runAction(async () => {
    const user = await requireUserOrThrow();
    return listVersions(getDb(), user, String(fileId));
  });
}
