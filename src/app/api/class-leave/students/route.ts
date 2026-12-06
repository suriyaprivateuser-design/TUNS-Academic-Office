import type { NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/session';
import { errorCodeResponse, errorResponse, jsonResponse } from '@/lib/http';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { searchStudents } from '@/services/class-leave';

export const dynamic = 'force-dynamic';

const MAX_IDS = 1000;

/**
 * ค้นหานักเรียนสำหรับ Student Picker
 * กรองและจำกัดจำนวนที่ Server เสมอ — browser ไม่เคยได้รับรายชื่อทั้งโรงเรียน (ข้อ 40)
 */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:search`, RATE_LIMITS.search)) return errorCodeResponse('RATE_LIMITED');
  try {
    const params = request.nextUrl.searchParams;
    const level = Number(params.get('level'));
    const result = await searchStudents(getDb(), user, {
      q: (params.get('q') ?? '').slice(0, 80),
      classroomIds: params.getAll('classroomId').slice(0, 60),
      level: Number.isInteger(level) && level >= 1 && level <= 6 ? level : null,
      program: params.get('program')?.slice(0, 80) || null,
      limit: Number(params.get('limit')) || undefined,
    });
    return jsonResponse(result);
  } catch (error) {
    return errorResponse(error);
  }
}

/** โหลดข้อมูลนักเรียนตามรหัสภายในที่เลือกไว้แล้ว (ใช้ตอนเปิดฉบับร่างเดิม) — ส่งเป็น POST เพราะรายการยาวได้ */
export async function POST(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:search`, RATE_LIMITS.search)) return errorCodeResponse('RATE_LIMITED');
  try {
    const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
    const ids = Array.isArray(body?.ids) ? body.ids.slice(0, MAX_IDS).map((id) => String(id).slice(0, 64)) : [];
    if (ids.length === 0) return jsonResponse({ students: [], total: 0 });
    return jsonResponse(await searchStudents(getDb(), user, { ids, limit: MAX_IDS }));
  } catch (error) {
    return errorResponse(error);
  }
}
