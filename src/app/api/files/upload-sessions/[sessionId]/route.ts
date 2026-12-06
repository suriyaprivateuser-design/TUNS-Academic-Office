import type { NextRequest } from 'next/server';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from '@/config/reference';
import { getCurrentUser } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { isLocalUploadReceiver } from '@/lib/drive/types';
import { errorCodeResponse, errorResponse, isSameOrigin, jsonResponse } from '@/lib/http';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { FileRegistry } from '@/schemas/database/system';

export const dynamic = 'force-dynamic';

/**
 * รับเนื้อไฟล์ของ upload session — ใช้เฉพาะที่เก็บไฟล์ local (Development/ทดสอบ)
 * เมื่อเชื่อม Google Drive เบราว์เซอร์ส่งไฟล์ตรงไปยัง resumable session ของ Google จึงไม่ผ่าน route นี้
 *
 * ผู้ส่งต้องเข้าสู่ระบบ และต้องเป็นเจ้าของ session (ผู้ที่จองแถวใน File Registry) เท่านั้น
 * หลังรับไฟล์ ผู้เรียกยังต้องเรียก “ยืนยันการอัปโหลด” ซึ่งตรวจขนาดและเนื้อไฟล์จริงอีกครั้ง
 */
export async function PUT(request: NextRequest, context: { params: Promise<{ sessionId: string }> }) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!isSameOrigin(request)) return errorCodeResponse('FORBIDDEN');
  if (!checkRateLimit(`${user.id}:upload`, RATE_LIMITS.upload)) return errorCodeResponse('RATE_LIMITED');

  const drive = getDrive();
  if (!isLocalUploadReceiver(drive)) return errorCodeResponse('NOT_FOUND');
  const { sessionId } = await context.params;
  const session = await drive.peekSession(sessionId);
  const file = session?.fileId ? await getDb().repo(FileRegistry).byId(session.fileId) : null;
  // ไม่แยก “ไม่มี session” กับ “ไม่ใช่เจ้าของ” เพื่อไม่ให้เดารหัส session ได้
  if (!session || !file || file.uploaded_by !== user.id) return errorCodeResponse('NOT_FOUND');

  const declared = Number(request.headers.get('content-length'));
  if (session.size > DEFAULT_MAX_FILE_SIZE_BYTES || (Number.isFinite(declared) && declared > session.size)) {
    return errorCodeResponse('VALIDATION', 'ไฟล์มีขนาดเกินที่แจ้งไว้');
  }
  try {
    const data = new Uint8Array(await request.arrayBuffer());
    if (data.byteLength !== session.size) {
      return errorCodeResponse('VALIDATION', 'ขนาดไฟล์ที่ได้รับไม่ตรงกับที่แจ้งไว้ กรุณาอัปโหลดใหม่');
    }
    await drive.receiveSessionUpload(sessionId, data);
    return jsonResponse({ received: data.byteLength });
  } catch (error) {
    return errorResponse(error);
  }
}
