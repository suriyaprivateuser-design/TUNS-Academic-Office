'use client';

import { Search } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DataTable, type DataColumn } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { StatusBadge } from '@/components/shared/status-badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { DOCUMENT_STATUS_META, type DocumentStatus } from '@/config/reference';
import { formatThaiDateRange, formatThaiDateTime } from '@/lib/utils/thai-date';
import type { ClassLeaveListItem } from '@/services/class-leave';

type Group = 'all' | 'draft' | 'returned' | 'pending' | 'approved' | 'closed';

const GROUP_OF: Record<DocumentStatus, Exclude<Group, 'all'>> = {
  draft: 'draft',
  returned: 'returned',
  submitted: 'pending',
  pending_review: 'pending',
  in_consideration: 'pending',
  approved: 'approved',
  rejected: 'closed',
  cancelled: 'closed',
  archived: 'closed',
};

const GROUP_LABEL: Record<Group, string> = {
  all: 'ทั้งหมด',
  draft: 'ฉบับร่าง',
  returned: 'ส่งกลับแก้ไข',
  pending: 'รอพิจารณา',
  approved: 'อนุมัติแล้ว',
  closed: 'ไม่อนุมัติ/ยกเลิก',
};

const COLUMNS: DataColumn<ClassLeaveListItem>[] = [
  {
    id: 'activity',
    header: 'กิจกรรม',
    sortValue: (row) => row.activityName,
    cell: (row) => (
      <div className="min-w-48">
        <Link
          href={`/class-leave/${row.id}`}
          className="font-semibold text-foreground underline-offset-4 hover:text-accent hover:underline"
        >
          {row.activityName}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <ReferenceChip value={row.referenceNo} />
          <span>{row.activityTypeLabel}</span>
        </div>
      </div>
    ),
  },
  {
    id: 'dates',
    header: 'วันที่จัดกิจกรรม',
    sortValue: (row) => row.startDate,
    hideBelow: 'md',
    className: 'whitespace-nowrap',
    cell: (row) => (row.startDate ? formatThaiDateRange(row.startDate, row.endDate) : '–'),
  },
  {
    id: 'students',
    header: 'นักเรียน',
    align: 'right',
    sortValue: (row) => row.studentCount,
    hideBelow: 'lg',
    cell: (row) => `${row.studentCount.toLocaleString('th-TH')} คน`,
  },
  {
    id: 'owner',
    header: 'ผู้จัดทำ',
    sortValue: (row) => row.ownerName,
    hideBelow: 'lg',
    cell: (row) => row.ownerName,
  },
  {
    id: 'status',
    header: 'สถานะ',
    sortValue: (row) => DOCUMENT_STATUS_META[row.status].label,
    cell: (row) => <StatusBadge status={row.status} />,
  },
  {
    id: 'updated',
    header: 'แก้ไขล่าสุด',
    sortValue: (row) => row.updatedAt,
    hideBelow: 'xl',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (row) => formatThaiDateTime(row.updatedAt),
  },
];

export function ClassLeaveList({
  items,
  canCreate,
}: {
  items: readonly ClassLeaveListItem[];
  canCreate: boolean;
}) {
  const [group, setGroup] = useState<Group>('all');
  const [query, setQuery] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const hasOthers = items.some((item) => !item.isMine);

  const scoped = useMemo(() => (mineOnly ? items.filter((item) => item.isMine) : items), [items, mineOnly]);
  const counts = useMemo(() => {
    const result: Record<Group, number> = { all: scoped.length, draft: 0, returned: 0, pending: 0, approved: 0, closed: 0 };
    for (const item of scoped) result[GROUP_OF[item.status]] += 1;
    return result;
  }, [scoped]);
  const needle = query.trim().toLowerCase();
  const rows = useMemo(
    () =>
      scoped.filter(
        (item) =>
          (group === 'all' || GROUP_OF[item.status] === group) &&
          (!needle ||
            [item.activityName, item.referenceNo, item.ownerName, item.activityTypeLabel]
              .join(' ')
              .toLowerCase()
              .includes(needle)),
      ),
    [scoped, group, needle],
  );
  const tabs: TabItem<Group>[] = (Object.keys(GROUP_LABEL) as Group[]).map((value) => ({
    value,
    label: GROUP_LABEL[value],
    count: counts[value],
  }));

  if (items.length === 0) {
    return (
      <Card>
        <EmptyState
          illustration="empty-documents"
          title="ยังไม่มีหนังสือขอเวลาเรียน"
          description={
            canCreate
              ? 'เริ่มจากสร้างคำร้องฉบับแรก ระบบจะคำนวณคาบเรียนที่กระทบและแจ้งครูผู้สอนให้เมื่อได้รับอนุมัติ'
              : 'คำร้องที่คุณมีสิทธิ์เห็นจะแสดงที่นี่'
          }
          action={
            canCreate ? (
              <Button asChild>
                <Link href="/class-leave/new">สร้างหนังสือขอเวลาเรียน</Link>
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <div className="relative min-w-0 flex-1 basis-64 sm:max-w-md">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2 text-muted-foreground"
            strokeWidth={1.75}
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ค้นหาชื่อกิจกรรม เลขอ้างอิง หรือผู้จัดทำ"
            aria-label="ค้นหาหนังสือขอเวลาเรียน"
            className="pl-10"
          />
        </div>
        {hasOthers ? (
          <label className="flex cursor-pointer items-center gap-2.5 text-label">
            <Checkbox checked={mineOnly} onCheckedChange={(checked) => setMineOnly(checked === true)} />
            เฉพาะที่ฉันจัดทำ
          </label>
        ) : null}
      </div>

      <Card className="overflow-hidden">
        <div className="px-3 pt-1 sm:px-4">
          <Tabs label="กรองตามสถานะ" items={tabs} value={group} onChange={setGroup} className="border-b-0" />
        </div>
        <div className="border-t border-border/70">
          <DataTable
            columns={COLUMNS}
            rows={rows}
            getRowId={(row) => row.id}
            caption="รายการหนังสือขอเวลาเรียน"
            initialSort={{ id: 'updated', desc: true }}
            empty={
              <EmptyState
                compact
                illustration="empty-search"
                title={needle ? `ไม่พบรายการที่ตรงกับ “${query.trim()}”` : `ไม่มีรายการในสถานะ “${GROUP_LABEL[group]}”`}
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setGroup('all');
                    }}
                  >
                    ดูทั้งหมด
                  </Button>
                }
              />
            }
          />
        </div>
      </Card>
    </div>
  );
}
