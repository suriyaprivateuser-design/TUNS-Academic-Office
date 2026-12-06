import { after, type NextRequest } from 'next/server';
import { isModuleCode } from '@/config/reference';
import { getCurrentUser } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { contentDisposition, errorCodeResponse, errorResponse } from '@/lib/http';
import { getStorage } from '@/lib/storage';
import { Db, getDb } from '@/repositories/db';
import { FileRegistry } from '@/schemas/database/system';
import { canReadFile, isInlinePreviewable } from '@/services/files/access';
import { MODULE_RESOURCE } from '@/services/files/routing';

export const dynamic = 'force-dynamic';

/**
 * เปิดดู/ดาวน์โหลดไฟล์ — ทางเดียวที่ผู้ใช้เข้าถึงไฟล์ในพื้นที่จัดเก็บ (ข้อ 30)
 *
 * ตรวจ session และสิทธิ์ต่อไฟล์ทุกครั้ง ไฟล์ใน Drive ไม่ถูกแชร์เป็นสาธารณะและไม่มีลิงก์ตรงส่งให้ browser
 * `?inline=1` แสดงในเบราว์เซอร์ได้เฉพาะ PDF/รูปภาพ ชนิดอื่นถูกบังคับให้ดาวน์โหลดเสมอ
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  const { id } = await context.params;
  try {
    const db = getDb();
    const file = await db.repo(FileRegistry).byId(id);
    // ไม่แยก “ไม่มีไฟล์” กับ “ไม่มีสิทธิ์” เพื่อไม่ให้ใช้ตรวจว่ารหัสไฟล์ใดมีอยู่จริง
    if (!file || !file.drive_file_id || !(await canReadFile(db, user, file))) {
      return errorCodeResponse('NOT_FOUND', 'ไม่พบไฟล์');
    }
    const inline = request.nextUrl.searchParams.get('inline') === '1' && isInlinePreviewable(file.mime_type);
    const download = await getDrive().download(file.drive_file_id);

    if (!inline) {
      // บันทึกการดาวน์โหลดหลังส่งคำตอบ เพื่อไม่หน่วงการเริ่มดาวน์โหลด
      const actorId = user.id;
      after(async () => {
        try {
          const auditDb = new Db(getStorage());
          const uow = auditDb.unitOfWork({ action: 'files.download', actorId });
          uow.audit({
            action: 'files.download',
            category: 'file',
            resource: isModuleCode(file.module_code) ? MODULE_RESOURCE[file.module_code] : 'system',
            entityType: 'file',
            entityId: file.id,
            summary: `ดาวน์โหลดไฟล์ ${file.stored_filename}`,
            metadata: { moduleCode: file.module_code, recordId: file.record_id },
          });
          await uow.commit();
        } catch (error) {
          console.error('[files.download] audit failed', error);
        }
      });
    }

    const headers = new Headers({
      'content-type': inline || file.mime_type !== 'image/svg+xml' ? file.mime_type : 'application/octet-stream',
      'content-disposition': contentDisposition(inline ? 'inline' : 'attachment', file.original_filename),
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      // รูปภาพถูกกักไว้ใน sandbox (ไม่มีสคริปต์ ไม่เข้าถึง cookie ของระบบ)
      // PDF ใช้ตัวแสดงผลของเบราว์เซอร์ซึ่งทำงานใน sandbox ของตัวเองอยู่แล้ว และแสดงไม่ได้ถ้าใส่ sandbox ซ้อน
      'content-security-policy':
        file.mime_type === 'application/pdf'
          ? "frame-ancestors 'self'"
          : "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; sandbox",
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex',
    });
    if (download.size !== null) headers.set('content-length', String(download.size));
    return new Response(download.body, { status: 200, headers });
  } catch (error) {
    return errorResponse(error);
  }
}
