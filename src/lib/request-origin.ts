import 'server-only';
import { headers } from 'next/headers';
import { getAppUrl } from '@/lib/env';

/**
 * origin ของคำขอปัจจุบัน — ใช้เปิด upload session
 * (CORS ของ Google resumable upload ผูกกับ origin ที่ browser จะส่งเนื้อไฟล์มา)
 */
export async function requestOrigin(): Promise<string> {
  const store = await headers();
  const origin = store.get('origin');
  if (origin) return origin;
  const host = store.get('x-forwarded-host') ?? store.get('host');
  return host ? `${store.get('x-forwarded-proto') ?? 'https'}://${host}` : getAppUrl();
}
