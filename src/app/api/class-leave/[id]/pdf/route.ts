import type { NextRequest } from 'next/server';
import { runAfterResponse } from '@/lib/after-response';
import { getCurrentUser } from '@/lib/auth/session';
import { contentDisposition, errorCodeResponse, errorResponse } from '@/lib/http';
import { renderClassLeaveLetter } from '@/lib/pdf/class-leave-letter';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { getLetterData } from '@/services/class-leave-letter';

export const dynamic = 'force-dynamic';
// pdfkit ใช้ Node API (fs, stream, zlib)
export const runtime = 'nodejs';

/**
 * หนังสือขอเวลาเรียนเป็น PDF — สร้างตามคำขอจากข้อมูลปัจจุบัน ไม่เก็บสำเนาไว้ที่ใด
 * เอกสารมีรายชื่อนักเรียนทั้งหมด: เปิดได้เฉพาะผู้ที่เห็นคำร้องแบบเต็ม และทุกการเปิดเอกสารที่ส่งแล้วถูกบันทึก
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:export`, RATE_LIMITS.export)) return errorCodeResponse('RATE_LIMITED');
  const { id } = await context.params;
  try {
    const data = await getLetterData(getDb(), user, id);
    const pdf = await renderClassLeaveLetter(data);
    const inline = request.nextUrl.searchParams.get('inline') === '1';

    if (!data.isDraftPreview) {
      // การส่งออกเอกสารที่มีข้อมูลนักเรียน: บันทึกหลังส่งคำตอบ เพื่อไม่หน่วงการเปิดเอกสาร
      const actorId = user.id;
      await runAfterResponse(async () => {
        try {
          const uow = getDb().unitOfWork({ action: 'classLeave.exportPdf', actorId });
          uow.audit({
            action: 'classLeave.exportPdf',
            category: 'export',
            resource: 'classLeave.requests',
            entityType: 'class_leave',
            entityId: id,
            summary: `เปิดหนังสือขอเวลาเรียน ${data.referenceNo} เป็น PDF`,
            metadata: { students: data.students.length, inline },
          });
          await uow.commit();
        } catch (error) {
          console.error('[classLeave.exportPdf] audit failed', error);
        }
      });
    }

    return new Response(Buffer.from(pdf), {
      status: 200,
      headers: {
        'content-type': 'application/pdf',
        'content-length': String(pdf.byteLength),
        'content-disposition': contentDisposition(
          inline ? 'inline' : 'attachment',
          `หนังสือขอเวลาเรียน-${data.referenceNo}.pdf`,
        ),
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "frame-ancestors 'self'",
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
