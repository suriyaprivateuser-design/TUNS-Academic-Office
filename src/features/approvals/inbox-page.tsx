import { AccessDenied } from '@/components/shared/access-denied';
import { PageHeader } from '@/components/shared/page-header';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { APPROVAL_ADAPTERS, adapterFor } from '@/services/approval-subjects';
import { listApprovals } from '@/services/approvals';
import { ApprovalsInbox, type InboxItem } from './approvals-inbox';

/**
 * หน้ากล่องงานอนุมัติ — ใช้ร่วมกันระหว่าง “เสนอและพิจารณาอนุมัติเอกสาร” (ทุกประเภท)
 * และ “พิจารณาขอเวลาเรียน” (เฉพาะประเภทเดียว)
 */
export async function ApprovalsInboxPage({
  title,
  description,
  subjectType,
}: {
  title: string;
  description: string;
  /** จำกัดเฉพาะเอกสารประเภทเดียว */
  subjectType?: string;
}) {
  const user = await requireUser();
  const adapters = subjectType ? APPROVAL_ADAPTERS.filter((adapter) => adapter.type === subjectType) : APPROVAL_ADAPTERS;
  const allowed =
    user.permissions.can('documents.approvals', 'view') ||
    adapters.some((adapter) => user.permissions.can(adapter.resource, 'view'));
  if (!allowed) return <AccessDenied what="กล่องงานอนุมัติ" />;

  // รายการผ่านการกรองสิทธิ์รายเอกสารที่ Server แล้ว (ผู้เสนอ ผู้พิจารณา หรือผู้มีสิทธิ์ดูตามขอบเขต)
  const items: InboxItem[] = (await listApprovals(getDb(), user, adapters, 'all')).map((item) => ({
    ...item,
    typeLabel: adapterFor(item.subjectType)?.label ?? item.subjectType,
    isMine: item.requesterId === user.id,
  }));

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={title} description={description} />
      <ApprovalsInbox items={items} />
    </div>
  );
}
