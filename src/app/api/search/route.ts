import type { NextRequest } from 'next/server';
import { getCurrentUser } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { errorCodeResponse, errorResponse, jsonResponse } from '@/lib/http';
import { RATE_LIMITS, checkRateLimit } from '@/lib/security/rate-limit';
import { getDb } from '@/repositories/db';
import { globalSearch } from '@/services/search';

export const dynamic = 'force-dynamic';

/** Global Search — ผลลัพธ์ถูกกรองตามสิทธิ์ของผู้ใช้ที่ฝั่ง Server ก่อนส่งกลับ */
export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return errorCodeResponse('UNAUTHENTICATED');
  if (!checkRateLimit(`${user.id}:search`, RATE_LIMITS.search)) return errorCodeResponse('RATE_LIMITED');
  try {
    const query = request.nextUrl.searchParams.get('q') ?? '';
    return jsonResponse({ groups: await globalSearch(getDb(), getDrive(), user, query) });
  } catch (error) {
    return errorResponse(error);
  }
}
