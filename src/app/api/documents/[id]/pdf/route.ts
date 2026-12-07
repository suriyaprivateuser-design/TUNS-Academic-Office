import type { NextRequest } from 'next/server';
import { runAfterResponse } from '@/lib/after-response';
import { getCurrentUser } from '@/lib/auth/session';
import { contentDisposition, errorCodeResponse, errorResponse } from '@/lib/http';
import { renderAcademicForm } from '@/lib/pdf/academic-forms';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { getDocumentPdfData } from '@/services/academic-form-pdf';

export const dynamic = 'force-dynamic';
// pdfkit ใช้ Node API (fs, stream, zlib)
export const runtime = 'nodejs';

/**
 * เอกสารตามแบบ วก. เป็น PDF — สร้างตามคำขอจากข้อมูลปัจจุบัน ไม่เก็บสำเนาไว้ที่ใด
 * เปิดได้เฉพาะผู้ที่เห็นเอกสารและมีสิทธิ์ส่งออก ทุกการเปิดเอกสารที่ส่งแล้วถูกบันทึกใน Audit Log
 */
export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:export`, RATE_LIMITS.export)) return errorCodeResponse('RATE_LIMITED');
  const { id } = await context.params;
  try {
    const { def, data, isDraftPreview } = await getDocumentPdfData(getDb(), user, id);
    const pdf = await renderAcademicForm(def, data);
    const inline = request.nextUrl.searchParams.get('inline') === '1';

    if (!isDraftPreview) {
      // บันทึกหลังส่งคำตอบ เพื่อไม่หน่วงการเปิดเอกสาร
      const actorId = user.id;
      await runAfterResponse(async () => {
        try {
          const uow = getDb().unitOfWork({ action: 'documents.exportPdf', actorId });
          uow.audit({
            action: 'documents.exportPdf',
            category: 'export',
            resource: 'documents.memos',
            entityType: def.id,
            entityId: id,
            summary: `เปิด ${def.code} ${data.referenceNo} เป็น PDF`,
            metadata: { inline, version: data.contentVersion },
          });
          await uow.commit();
        } catch (error) {
          console.error('[documents.exportPdf] audit failed', error);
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
          `${def.code}-${data.referenceNo}.pdf`,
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
