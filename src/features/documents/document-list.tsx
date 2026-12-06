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
import { Select } from '@/components/ui/select';
import { Tabs, type TabItem } from '@/components/ui/tabs';
import { DOCUMENT_STATUS_META, type DocumentStatus } from '@/config/reference';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import type { DocumentListItem } from '@/services/academic-forms';

type Group = 'all' | 'draft' | 'returned' | 'pending' | 'done' | 'closed';

// แบบที่ไม่มีขั้นตอนพิจารณา “ส่งแล้ว” คือจัดทำเสร็จ จึงอยู่กลุ่มเดียวกับ “อนุมัติ”
const GROUP_OF: Record<DocumentStatus, Exclude<Group, 'all'>> = {
  draft: 'draft',
  returned: 'returned',
  pending_review: 'pending',
  in_consideration: 'pending',
  submitted: 'done',
  approved: 'done',
  rejected: 'closed',
  cancelled: 'closed',
  archived: 'closed',
};

const GROUP_LABEL: Record<Group, string> = {
  all: 'ทั้งหมด',
  draft: 'ฉบับร่าง',
  returned: 'ส่งกลับแก้ไข',
  pending: 'รอพิจารณา',
  done: 'ส่งแล้ว/อนุมัติ',
  closed: 'ไม่อนุมัติ/ยกเลิก',
};

const COLUMNS: DataColumn<DocumentListItem>[] = [
  {
    id: 'title',
    header: 'เรื่อง',
    sortValue: (row) => row.title,
    cell: (row) => (
      <div className="min-w-48">
        <Link
          href={`/documents/memos/${row.id}`}
          className="font-semibold break-words text-foreground underline-offset-4 hover:text-accent hover:underline"
        >
          {row.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
          <ReferenceChip value={row.referenceNo} />
          <span>
            {row.formCode} {row.formTitle}
          </span>
        </div>
      </div>
    ),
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
    hideBelow: 'md',
    className: 'whitespace-nowrap text-muted-foreground',
    cell: (row) => formatThaiDateTime(row.updatedAt),
  },
];

/** รายการเอกสารตามแบบ วก. — ข้อมูลผ่านการกรองสิทธิ์ที่ Server แล้ว หน้าจอนี้ทำเฉพาะค้นหาและจัดกลุ่ม */
export function DocumentList({ items, canCreate }: { items: readonly DocumentListItem[]; canCreate: boolean }) {
  const [group, setGroup] = useState<Group>('all');
  const [query, setQuery] = useState('');
  const [formId, setFormId] = useState('');
  const [mineOnly, setMineOnly] = useState(false);
  const hasOthers = items.some((item) => !item.isMine);

  /** แบบที่มีเอกสารอยู่จริงในรายการ เรียงตามเลขแบบ */
  const forms = useMemo(() => {
    const byId = new Map<string, { id: string; code: string; title: string }>();
    for (const item of items) byId.set(item.formId, { id: item.formId, code: item.formCode, title: item.formTitle });
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }, [items]);

  const scoped = useMemo(
    () => items.filter((item) => (!mineOnly || item.isMine) && (!formId || item.formId === formId)),
    [items, mineOnly, formId],
  );
  const counts = useMemo(() => {
    const result: Record<Group, number> = { all: scoped.length, draft: 0, returned: 0, pending: 0, done: 0, closed: 0 };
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
            [item.title, item.referenceNo, item.ownerName, item.formCode, item.formTitle]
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
          title="ยังไม่มีเอกสาร"
          description={
            canCreate
              ? 'เลือกแบบฟอร์ม วก. ที่ต้องการ กรอกข้อมูล แล้วส่งเสนอพิจารณาหรือพิมพ์เป็นเอกสารตามแบบของโรงเรียนได้'
              : 'เอกสารที่คุณมีสิทธิ์เห็นจะแสดงที่นี่'
          }
          action={
            canCreate ? (
              <Button asChild>
                <Link href="/documents/memos/new">จัดทำเอกสารใหม่</Link>
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  }

  const filtered = Boolean(needle) || Boolean(formId) || mineOnly || group !== 'all';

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
            placeholder="ค้นหาเรื่อง เลขอ้างอิง แบบฟอร์ม หรือผู้จัดทำ"
            aria-label="ค้นหาเอกสาร"
            className="pl-10"
          />
        </div>
        {forms.length > 1 ? (
          <div className="min-w-0 basis-56">
            <Select value={formId} onChange={(event) => setFormId(event.target.value)} aria-label="กรองตามแบบฟอร์ม">
              <option value="">ทุกแบบฟอร์ม</option>
              {forms.map((form) => (
                <option key={form.id} value={form.id}>
                  {form.code} {form.title}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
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
            caption="รายการเอกสารตามแบบ วก."
            initialSort={{ id: 'updated', desc: true }}
            empty={
              <EmptyState
                compact
                illustration="empty-search"
                title={
                  needle
                    ? `ไม่พบเอกสารที่ตรงกับ “${query.trim()}”`
                    : group !== 'all'
                      ? `ไม่มีเอกสารในสถานะ “${GROUP_LABEL[group]}”`
                      : 'ไม่มีเอกสารตามตัวกรองที่เลือก'
                }
                action={
                  filtered ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setQuery('');
                        setFormId('');
                        setMineOnly(false);
                        setGroup('all');
                      }}
                    >
                      ดูทั้งหมด
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        </div>
      </Card>
    </div>
  );
}
