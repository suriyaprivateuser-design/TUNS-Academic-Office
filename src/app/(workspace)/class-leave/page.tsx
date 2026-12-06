import { Plus } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessDenied } from '@/components/shared/access-denied';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ClassLeaveList } from '@/features/class-leave/class-leave-list';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { listRequests } from '@/services/class-leave';

export const metadata: Metadata = { title: 'หนังสือขอเวลาเรียน' };

export default async function ClassLeavePage() {
  const user = await requireUser();
  if (!user.permissions.can('classLeave.requests', 'view')) {
    return <AccessDenied what="หนังสือขอเวลาเรียน" />;
  }
  // กรองตามสิทธิ์และขอบเขตของผู้ใช้ที่ Server แล้ว — หน้าจอได้เฉพาะรายการที่มีสิทธิ์เห็น
  const items = await listRequests(getDb(), user);
  const canCreate = user.permissions.can('classLeave.requests', 'create');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="หนังสือขอเวลาเรียน"
        description="คำร้องขอเวลาเรียนให้นักเรียนเข้าร่วมกิจกรรม พร้อมสถานะการพิจารณา"
        actions={
          canCreate ? (
            <Button asChild>
              <Link href="/class-leave/new">
                <Plus className="size-[1.125rem]" strokeWidth={2} aria-hidden />
                สร้างหนังสือขอเวลาเรียน
              </Link>
            </Button>
          ) : null
        }
      />
      <ClassLeaveList items={items} canCreate={canCreate} />
    </div>
  );
}
