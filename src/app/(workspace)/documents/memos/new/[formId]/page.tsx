import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { AccessDenied } from '@/components/shared/access-denied';
import { EmptyState } from '@/components/shared/empty-state';
import { PageHeader } from '@/components/shared/page-header';
import { Button } from '@/components/ui/button';
import { getAcademicForm } from '@/config/academic-forms';
import { FormEditor } from '@/features/documents/form-editor';
import { requireUser } from '@/lib/auth/session';
import { getDb } from '@/repositories/db';
import { emptyFormValues } from '@/schemas/forms/academic-forms';
import { canAuthorForm, getFormPrefill } from '@/services/academic-forms';
import { getCurrentTerm } from '@/services/settings';

type Props = { params: Promise<{ formId: string }> };

// ชื่อหน้ามาจากทะเบียนแบบฟอร์ม (ไม่ใช่ข้อมูลของผู้ใช้) จึงไม่ต้องตรวจสิทธิ์ก่อน
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const def = getAcademicForm((await params).formId);
  return { title: def ? `${def.code} ${def.title}` : 'จัดทำเอกสาร' };
}

export default async function NewMemoPage({ params }: Props) {
  const user = await requireUser();
  const { formId } = await params;
  if (!user.permissions.can('documents.memos', 'create')) {
    return <AccessDenied what="การจัดทำเอกสารตามแบบ วก." />;
  }
  const def = getAcademicForm(formId);
  if (!def) notFound();
  // วก.3 จัดทำผ่านระบบขอเวลาเรียน (สิทธิ์ของระบบนั้นตรวจที่หน้าปลายทาง)
  if (def.linked) redirect(def.linked.path);

  if (!canAuthorForm(user, def)) {
    return (
      <div className="rounded-card bg-surface shadow-card ring-1 ring-border/60">
        <EmptyState
          illustration="access-denied"
          title={`แบบ ${def.code} จัดทำโดยหัวหน้ากลุ่มสาระการเรียนรู้หรือหัวหน้างาน`}
          description={`${def.title} เป็นแบบที่หัวหน้ากลุ่มสาระฯ/งาน เป็นผู้รายงาน บัญชีของคุณจึงจัดทำแบบนี้ไม่ได้`}
          action={
            <Button asChild>
              <Link href="/documents/memos/new">กลับไปเลือกแบบฟอร์ม</Link>
            </Button>
          }
        />
      </div>
    );
  }

  const db = getDb();
  const [term, prefill] = await Promise.all([getCurrentTerm(db), getFormPrefill(db, user)]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={def.title} description={def.summary} />
      {!term ? (
        // เลขอ้างอิงของเอกสารผูกกับปีการศึกษาปัจจุบัน — ยังไม่ได้ตั้งค่าจึงบอกตามจริง ไม่สมมติปี (ข้อ 40)
        <div className="rounded-card bg-surface shadow-card ring-1 ring-border/60">
          <EmptyState
            illustration="setup-required"
            title="ยังไม่ได้ตั้งค่าปีการศึกษาและภาคเรียนปัจจุบัน"
            description="เอกสารทุกฉบับออกเลขอ้างอิงตามปีการศึกษาปัจจุบัน กรุณาให้ผู้ดูแลระบบตั้งค่าก่อนจึงจะจัดทำเอกสารได้"
            action={
              <Button asChild variant="secondary">
                <Link href="/documents/memos">กลับไปรายการเอกสาร</Link>
              </Button>
            }
          />
        </div>
      ) : (
        <FormEditor
          formId={def.id}
          termLabel={term.label}
          initial={{
            saved: null,
            values: emptyFormValues(def, prefill),
            returnedComment: null,
            returned: false,
            sendNow: false,
          }}
        />
      )}
    </div>
  );
}
