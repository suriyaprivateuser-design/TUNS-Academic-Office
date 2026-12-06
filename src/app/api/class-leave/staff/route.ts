import type { NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/session';
import { errorCodeResponse, errorResponse, jsonResponse } from '@/lib/http';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { searchStaff } from '@/services/class-leave-form';

export const dynamic = 'force-dynamic';

/** ค้นหาบุคลากรเพื่อเพิ่มเป็นผู้ร่วมรับผิดชอบกิจกรรม (ผลลัพธ์จำนวนจำกัด) */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:search`, RATE_LIMITS.search)) return errorCodeResponse('RATE_LIMITED');
  try {
    const query = (request.nextUrl.searchParams.get('q') ?? '').slice(0, 80);
    return jsonResponse({ staff: await searchStaff(getDb(), user, query) });
  } catch (error) {
    return errorResponse(error);
  }
}
