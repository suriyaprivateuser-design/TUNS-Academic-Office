import type { Metadata } from 'next';
import { AccessDenied } from '@/components/shared/access-denied';
import { PageHeader } from '@/components/shared/page-header';
import { ACADEMIC_FORMS } from '@/config/academic-forms';
import { FormCatalog, type CatalogEntry } from '@/features/documents/form-catalog';
import { requireUser } from '@/lib/auth/session';
import { canAuthorForm } from '@/services/academic-forms';

export const metadata: Metadata = { title: 'เลือกแบบฟอร์ม' };

export default async function NewMemoCatalogPage() {
  const user = await requireUser();
  if (!user.permissions.can('documents.memos', 'create')) {
    return <AccessDenied what="การจัดทำเอกสารตามแบบ วก." />;
  }
  const canCreateLeave = user.permissions.can('classLeave.requests', 'create');
  // ปุ่ม “จัดทำ” มีเฉพาะแบบที่ผู้ใช้จัดทำได้จริง — Server ตรวจสิทธิ์ซ้ำอีกครั้งตอนเปิดฟอร์มและตอนบันทึก
  const entries: CatalogEntry[] = ACADEMIC_FORMS.map((def) => {
    if (def.linked) {
      return {
        def,
        action: canCreateLeave
          ? { kind: 'linked', href: def.linked.path, label: def.linked.label }
          : { kind: 'unavailable', reason: 'คุณไม่มีสิทธิ์สร้างหนังสือขอเวลาเรียน' },
      };
    }
    return {
      def,
      action: canAuthorForm(user, def)
        ? { kind: 'create', href: `/documents/memos/new/${def.id}` }
        : { kind: 'unavailable', reason: 'จัดทำได้เฉพาะหัวหน้ากลุ่มสาระการเรียนรู้หรือหัวหน้างาน' },
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="เลือกแบบฟอร์ม"
        description="แบบฟอร์มของกลุ่มบริหารวิชาการ วก.1–วก.13 เลือกแบบที่ตรงกับงาน ระบบจะออกเอกสารตามแบบของโรงเรียนให้"
      />
      <FormCatalog entries={entries} />
    </div>
  );
}
