import type { Metadata } from 'next';
import { AccessDenied } from '@/components/shared/access-denied';
import { NOTIFICATION_TYPES } from '@/config/reference';
import { NotificationCenter } from '@/features/notifications/notification-center';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { listNotifications } from '@/services/notifications';

export const metadata: Metadata = { title: 'การแจ้งเตือน' };

const PAGE_SIZE = 20;

/**
 * ศูนย์การแจ้งเตือน (01.3) — ประวัติการแจ้งเตือนทั้งหมดของผู้ใช้ กรองตามประเภทและสถานะการอ่าน
 * ข้อมูลกรองที่ Server: ผู้ใช้เห็นเฉพาะการแจ้งเตือนของตนเองเท่านั้น
 */
export default async function NotificationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  if (!user.permissions.can('dashboard.notifications', 'view')) {
    return <AccessDenied what="ศูนย์การแจ้งเตือน" />;
  }
  const params = await searchParams;
  const pick = (key: string) => (typeof params[key] === 'string' ? (params[key] as string) : '');
  const unreadOnly = pick('show') === 'unread';
  const type = NOTIFICATION_TYPES.some((item) => item.id === pick('type')) ? pick('type') : '';
  const page = Math.max(1, Math.floor(Number(pick('page')) || 1));

  const result = await listNotifications(getDb(), user.id, {
    unreadOnly,
    type: type || null,
    limit: PAGE_SIZE,
    offset: (page - 1) * PAGE_SIZE,
  });
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE));

  return (
    <NotificationCenter
      items={result.items}
      total={result.total}
      unread={result.unread}
      filters={{ unreadOnly, type }}
      page={Math.min(page, pages)}
      pages={pages}
      canMarkRead={user.permissions.can('dashboard.notifications', 'edit')}
    />
  );
}
