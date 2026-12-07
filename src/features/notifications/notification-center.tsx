'use client';

import { CheckCheck, ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { toast } from 'sonner';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { NOTIFICATION_TYPES, notificationTypeLabel } from '@/config/reference';
import { markNotificationsReadAction } from '@/features/shell/actions';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import type { NotificationView } from '@/services/notifications';

interface Filters {
  unreadOnly: boolean;
  type: string;
}

function hrefFor(pathname: string, filters: Filters, page = 1): string {
  const query = new URLSearchParams();
  if (filters.unreadOnly) query.set('show', 'unread');
  if (filters.type) query.set('type', filters.type);
  if (page > 1) query.set('page', String(page));
  const text = query.toString();
  return text ? `${pathname}?${text}` : pathname;
}

export function NotificationCenter({
  items,
  total,
  unread,
  filters,
  page,
  pages,
  canMarkRead,
}: {
  items: readonly NotificationView[];
  total: number;
  unread: number;
  filters: Filters;
  page: number;
  pages: number;
  canMarkRead: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const filtered = filters.unreadOnly || filters.type !== '';

  const go = (next: Filters) => router.push(hrefFor(pathname, next));

  const mark = (target: { ids: string[] } | 'all') =>
    startTransition(async () => {
      const result = await markNotificationsReadAction(target);
      if (!result.ok) {
        toast.error(result.error.message);
        return;
      }
      if (target === 'all') toast.success('ทำเครื่องหมายอ่านแล้วทั้งหมด');
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="การแจ้งเตือน"
        description="ประวัติการแจ้งเตือนทั้งหมดของคุณ เปิดรายการเพื่อไปยังเอกสารหรืองานที่เกี่ยวข้อง"
        actions={
          canMarkRead ? (
            <Button variant="secondary" onClick={() => mark('all')} disabled={unread === 0 || pending}>
              <CheckCheck className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              อ่านแล้วทั้งหมด
            </Button>
          ) : null
        }
      />

      <Card className="flex flex-col gap-0 p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 px-4 py-3 sm:px-5">
          <div role="group" aria-label="สถานะการอ่าน" className="flex rounded-control bg-surface-subtle p-0.5">
            {[
              { value: false, label: 'ทั้งหมด' },
              { value: true, label: `ยังไม่อ่าน ${unread}` },
            ].map((option) => (
              <button
                key={String(option.value)}
                type="button"
                aria-pressed={filters.unreadOnly === option.value}
                onClick={() => go({ ...filters, unreadOnly: option.value })}
                className={cn(
                  'h-9 rounded-[0.5rem] px-3.5 text-label transition-colors duration-150',
                  filters.unreadOnly === option.value
                    ? 'bg-surface font-semibold text-foreground shadow-card'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {option.label}
              </button>
            ))}
          </div>
          <Select
            aria-label="กรองตามประเภท"
            value={filters.type}
            onChange={(event) => go({ ...filters, type: event.target.value })}
            className="w-full sm:w-64"
          >
            <option value="">ทุกประเภท</option>
            {NOTIFICATION_TYPES.map((type) => (
              <option key={type.id} value={type.id}>
                {type.label}
              </option>
            ))}
          </Select>
        </div>

        {items.length === 0 ? (
          <EmptyState
            illustration="empty-notifications"
            title={filtered ? 'ไม่พบการแจ้งเตือนตามที่เลือก' : 'ยังไม่มีการแจ้งเตือน'}
            description={
              filtered
                ? 'ลองเปลี่ยนตัวกรอง หรือดูการแจ้งเตือนทั้งหมด'
                : 'เมื่อมีเอกสารรอพิจารณา ผลการอนุมัติ หรือคำขอเวลาเรียนที่เกี่ยวข้องกับคุณ จะแจ้งให้ทราบที่นี่'
            }
            action={
              filtered ? (
                <Button variant="secondary" onClick={() => go({ unreadOnly: false, type: '' })}>
                  ดูการแจ้งเตือนทั้งหมด
                </Button>
              ) : null
            }
          />
        ) : (
          <ul aria-label="รายการการแจ้งเตือน">
            {items.map((item) => (
              <li
                key={item.id}
                className={cn(
                  'flex items-start gap-3 border-b border-border/60 px-4 py-3.5 last:border-b-0 sm:px-5',
                  !item.isRead && 'bg-accent-soft/40',
                )}
              >
                <span
                  aria-hidden
                  className={cn('mt-2 size-2 shrink-0 rounded-full', item.isRead ? 'bg-transparent' : 'bg-accent')}
                />
                <div className="min-w-0 flex-1">
                  {item.linkPath ? (
                    <Link
                      href={item.linkPath}
                      onClick={() => {
                        if (!item.isRead && canMarkRead) void markNotificationsReadAction({ ids: [item.id] });
                      }}
                      className={cn(
                        'text-label hover:underline',
                        item.isRead ? 'text-foreground' : 'font-semibold text-foreground',
                      )}
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <p className={cn('text-label', !item.isRead && 'font-semibold')}>{item.title}</p>
                  )}
                  {item.body ? <p className="text-caption break-words text-muted-foreground">{item.body}</p> : null}
                  <p className="text-caption text-muted-foreground">
                    {notificationTypeLabel(item.type)} · {formatThaiDateTime(item.createdAt)}
                    {item.isRead ? '' : ' · ยังไม่อ่าน'}
                  </p>
                </div>
                {!item.isRead && canMarkRead ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => mark({ ids: [item.id] })}
                    aria-label={`ทำเครื่องหมายว่าอ่านแล้ว: ${item.title}`}
                  >
                    อ่านแล้ว
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {pages > 1 ? (
          <nav
            aria-label="เลือกหน้า"
            className="flex items-center justify-between gap-3 border-t border-border/70 px-4 py-3 text-caption text-muted-foreground sm:px-5"
          >
            <span>
              หน้า {page} / {pages} · ทั้งหมด {total} รายการ
            </span>
            <span className="flex gap-1">
              <Button asChild variant="ghost" size="sm" aria-disabled={page <= 1}>
                <Link href={hrefFor(pathname, filters, page - 1)}>
                  <ChevronLeft className="size-4" aria-hidden />
                  ก่อนหน้า
                </Link>
              </Button>
              <Button asChild variant="ghost" size="sm" aria-disabled={page >= pages}>
                <Link href={hrefFor(pathname, filters, page + 1)}>
                  ถัดไป
                  <ChevronRight className="size-4" aria-hidden />
                </Link>
              </Button>
            </span>
          </nav>
        ) : null}
      </Card>

      <p className="text-caption text-muted-foreground">
        การแจ้งเตือนแสดงในระบบเท่านั้น ยังไม่ส่งทางอีเมล (ยังไม่ได้ตั้งค่าบริการอีเมลของโรงเรียน) และไม่มีรายชื่อนักเรียนในข้อความแจ้งเตือน
      </p>
    </div>
  );
}
