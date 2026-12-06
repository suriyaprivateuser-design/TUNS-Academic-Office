import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessDenied } from '@/components/shared/access-denied';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { DocumentList } from '@/features/documents/document-list';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { listDocuments } from '@/services/academic-forms';

export const metadata: Metadata = { title: 'บันทึกข้อความและแบบฟอร์มวิชาการ' };

export default async function MemosPage() {
  const user = await requireUser();
  if (!user.permissions.can('documents.memos', 'view')) {
    return <AccessDenied what="บันทึกข้อความและแบบฟอร์มวิชาการ" />;
  }
  // กรองตามสิทธิ์และขอบเขตของผู้ใช้ที่ Server แล้ว — หน้าจอได้เฉพาะเอกสารที่มีสิทธิ์เห็น
  const items = await listDocuments(getDb(), user);
  const canCreate = user.permissions.can('documents.memos', 'create');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="บันทึกข้อความและแบบฟอร์มวิชาการ"
        description="เอกสารตามแบบ วก. ของกลุ่มบริหารวิชาการ กรอกในระบบ ส่งเสนอพิจารณา และพิมพ์ตามแบบของโรงเรียน"
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/documents/memos/new">
                <Plus className="size-[1.125rem]" strokeWidth={2} aria-hidden />
                จัดทำเอกสารใหม่
              </Link>
            </Button>
          ) : null
        }
      />
      <DocumentList items={items} canCreate={canCreate} />
    </div>
  );
}
