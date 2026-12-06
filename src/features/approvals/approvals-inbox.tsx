'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { DataTable, type DataColumn } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { ReferenceChip } from '@/components/shared/reference-chip';
import { ApprovalStateBadge } from '@/components/shared/status-badge';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import type { ApprovalListItem } from '@/services/approvals';

type Scope = 'awaiting' | 'mine' | 'all';

export type InboxItem = ApprovalListItem & { typeLabel: string; isMine: boolean };

const COLUMNS: DataColumn<InboxItem>[] = [
  {
    id: 'title',
    header: 'เอกสาร',
    sortValue: (row) => row.title,
    cell: (row) => (
      <div className="min-w-52">
        <Link
          href={`/documents/approvals/${row.id}`}
          className="font-semibold text-foreground underline-offset-4 hover:text-accent hover:underline"
        >
          {row.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          {row.refNo ? <ReferenceChip value={row.refNo} /> : null}
          <span>{row.typeLabel}</span>
        </div>
      </div>
    ),
  },
  {
    id: 'requester',
    header: 'ผู้เสนอ',
    sortValue: (row) => row.requesterName,
    hideBelow: 'md',
    cell: (row) => row.requesterName,
  },
  {
    id: 'step',
    header: 'ขั้นตอนปัจจุบัน',
    hideBelow: 'lg',
    cell: (row) =>
      row.status === 'pending' && row.currentStepName ? (
        <span>
          {row.currentStepName}
          <span className="block text-caption text-muted-foreground tabular-nums">
            ขั้นที่ {row.currentStep} จาก {row.totalSteps}
          </span>
        </span>
      ) : (
        <span className="text-muted-foreground">–</span>
      ),
  },
  {
    id: 'status',
    header: 'สถานะ',
    sortValue: (row) => row.status,
    cell: (row) => (
      <span className="flex flex-wrap items-center gap-1.5">
        <ApprovalStateBadge status={row.status} />
        {row.awaitingMe ? <Badge tone="accent">รอคุณ</Badge> : null}
      </span>
    ),
  },
  {
    id: 'submitted',
    header: 'ส่งเมื่อ',
    sortValue: (row) => row.submittedAt,
    hideBelow: 'sm',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (row) => formatThaiDateTime(row.submittedAt),
  },
];

const EMPTY: Record<Scope, { title: string; description: string }> = {
  awaiting: {
    title: 'ไม่มีเอกสารรอคุณพิจารณา',
    description: 'เมื่อมีเอกสารมาถึงขั้นตอนของคุณ จะแสดงที่นี่และมีการแจ้งเตือน',
  },
  mine: { title: 'คุณยังไม่ได้เสนอเอกสาร', description: 'เอกสารที่คุณส่งเสนออนุมัติจะแสดงที่นี่พร้อมขั้นตอนล่าสุด' },
  all: { title: 'ยังไม่มีเอกสารในกระบวนการอนุมัติ', description: 'เอกสารที่คุณมีสิทธิ์เห็นจะแสดงที่นี่' },
};

/** กล่องงานอนุมัติ — รายการถูกกรองตามสิทธิ์ที่ Server แล้ว แท็บเป็นเพียงมุมมองของรายการชุดเดียวกัน */
export function ApprovalsInbox({ items }: { items: readonly InboxItem[] }) {
  const awaiting = useMemo(() => items.filter((item) => item.awaitingMe), [items]);
  const mine = useMemo(() => items.filter((item) => item.isMine), [items]);
  const [scope, setScope] = useState<Scope>(() => (awaiting.length > 0 ? 'awaiting' : mine.length > 0 ? 'mine' : 'all'));
  const rows = scope === 'awaiting' ? awaiting : scope === 'mine' ? mine : items;
  const tabs: TabItem<Scope>[] = [
    { value: 'awaiting', label: 'รอฉันพิจารณา', count: awaiting.length },
    { value: 'mine', label: 'ที่ฉันเสนอ', count: mine.length },
    { value: 'all', label: 'ทั้งหมด', count: items.length },
  ];

  return (
    <Card className="overflow-hidden">
      <div className="px-3 pt-1 sm:px-4">
        <Tabs label="มุมมองของกล่องงานอนุมัติ" items={tabs} value={scope} onChange={setScope} className="border-b-0" />
      </div>
      <div className="border-t border-border/70">
        <DataTable
          // เปลี่ยนมุมมอง = เริ่มหน้าแรกใหม่
          key={scope}
          columns={COLUMNS}
          rows={rows}
          getRowId={(row) => row.id}
          caption="รายการเอกสารในกระบวนการอนุมัติ"
          initialSort={{ id: 'submitted', desc: true }}
          empty={<EmptyState illustration="empty-approvals" title={EMPTY[scope].title} description={EMPTY[scope].description} />}
        />
      </div>
    </Card>
  );
}
