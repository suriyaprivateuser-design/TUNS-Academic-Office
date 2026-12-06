import type { Metadata } from 'next';
import { ApprovalsInboxPage } from '@/features/approvals/inbox-page';
import { classLeaveAdapter } from '@/services/class-leave';

export const metadata: Metadata = { title: 'พิจารณาขอเวลาเรียน' };

export default function ClassLeaveApprovalsPage() {
  return (
    <ApprovalsInboxPage
      title="พิจารณาขอเวลาเรียน"
      description="หนังสือขอเวลาเรียนที่รอคุณพิจารณา และรายการที่คุณเสนอ"
      subjectType={classLeaveAdapter.type}
    />
  );
}
