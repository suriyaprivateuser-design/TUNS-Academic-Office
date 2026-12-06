import type { Metadata } from 'next';
import Link from 'next/link';
import { AccessDenied } from '@/components/shared/access-denied';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { ClassLeaveForm } from '@/features/class-leave/class-leave-form';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { EMPTY_CLASS_LEAVE_DRAFT } from '@/schemas/forms/class-leave';
import { getFormOptions } from '@/services/class-leave-form';

export const metadata: Metadata = { title: 'สร้างหนังสือขอเวลาเรียน' };

export default async function NewClassLeavePage() {
  const user = await requireUser();
  if (!user.permissions.can('classLeave.requests', 'create')) {
    return <AccessDenied what="การสร้างหนังสือขอเวลาเรียน" />;
  }
  const options = await getFormOptions(getDb(), user);
  const canConfigure = user.permissions.can('intelligence.admin', 'manage');

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="สร้างหนังสือขอเวลาเรียน"
        description="กรอกทีละขั้น ระบบบันทึกฉบับร่างให้ระหว่างทาง และคำนวณคาบเรียนที่กระทบจากตารางเรียน"
      />
      {!options.termLabel || options.classrooms.length === 0 ? (
        // ไม่มีข้อมูลตั้งต้นจริง → บอกตามจริงว่ายังใช้งานไม่ได้ ไม่ใส่ข้อมูลสมมติ (ข้อ 40)
        <div className="rounded-card bg-surface shadow-card ring-1 ring-border/60">
          <EmptyState
            illustration="setup-required"
            title={!options.termLabel ? 'ยังไม่ได้ตั้งค่าปีการศึกษาและภาคเรียนปัจจุบัน' : 'ยังไม่มีข้อมูลนักเรียนของปีการศึกษานี้'}
            description="แบบฟอร์มนี้ใช้ข้อมูลปีการศึกษา ห้องเรียน และรายชื่อนักเรียนจากฐานข้อมูลกลาง กรุณาให้ผู้ดูแลระบบตั้งค่าและนำเข้าข้อมูลก่อน"
            action={
              canConfigure ? (
                <Button asChild>
                  <Link href="/settings/setup">ไปที่การตั้งค่าระบบ</Link>
                </Button>
              ) : (
                <Button asChild variant="secondary">
                  <Link href="/class-leave">กลับไปรายการหนังสือขอเวลาเรียน</Link>
                </Button>
              )
            }
          />
        </div>
      ) : (
        <ClassLeaveForm
          options={options}
          initial={{
            saved: null,
            draft: { ...EMPTY_CLASS_LEAVE_DRAFT, departmentId: options.defaultDepartmentId },
            students: [],
            coOwners: [],
            attachments: [],
            returnedComment: null,
            step: 1,
          }}
        />
      )}
    </div>
  );
}
