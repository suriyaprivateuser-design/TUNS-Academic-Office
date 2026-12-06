import type { Metadata } from 'next';
import { ApprovalsInboxPage } from '@/features/approvals/inbox-page';

export const metadata: Metadata = { title: 'เสนอและพิจารณาอนุมัติเอกสาร' };

export default function DocumentApprovalsPage() {
  return (
    <ApprovalsInboxPage
      title="เสนอและพิจารณาอนุมัติเอกสาร"
      description="เอกสารที่รอคุณพิจารณา เอกสารที่คุณเสนอ และสถานะของแต่ละขั้นตอน"
    />
  );
}
