import { ArrowRight, Lock } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FORM_GROUPS, type AcademicFormDef } from '@/config/academic-forms';

export type CatalogAction =
  /** จัดทำด้วยฟอร์มทั่วไปของระบบนี้ */
  | { kind: 'create'; href: string }
  /** แบบที่จัดทำผ่านระบบย่อยอื่น (วก.3 → ระบบขอเวลาเรียน) */
  | { kind: 'linked'; href: string; label: string }
  /** ผู้ใช้จัดทำแบบนี้ไม่ได้ — บอกเหตุผล ไม่แสดงเป็นปุ่ม */
  | { kind: 'unavailable'; reason: string };

export interface CatalogEntry {
  def: AcademicFormDef;
  action: CatalogAction;
}

const APPROVER_LABEL = {
  department_head: 'หัวหน้ากลุ่มสาระฯ/งาน',
  deputy_director: 'รองผู้อำนวยการกลุ่มบริหารวิชาการ',
  director: 'ผู้อำนวยการโรงเรียน',
} as const;

function routeText(def: AcademicFormDef): string {
  if (def.linked) return def.linked.note;
  if (def.approval.length === 0) return 'ไม่มีขั้นตอนพิจารณาในระบบ ส่งแล้วแจ้งสำนักงานวิชาการ';
  return `ผู้พิจารณา: ${def.approval.map((step) => APPROVER_LABEL[step.approver]).join(' → ')}`;
}

/** รายการแบบฟอร์ม วก. ทั้งหมด จัดกลุ่มตามลักษณะงาน — ปุ่มแสดงเฉพาะแบบที่ผู้ใช้จัดทำได้จริง */
export function FormCatalog({ entries }: { entries: readonly CatalogEntry[] }) {
  return (
    <div className="flex flex-col gap-6">
      {FORM_GROUPS.map((group) => {
        const items = entries.filter((entry) => entry.def.group === group.id);
        if (items.length === 0) return null;
        return (
          <Card key={group.id} className="overflow-hidden">
            <CardHeader className="flex-col gap-1 pb-4">
              <CardTitle>{group.label}</CardTitle>
              <CardDescription>{group.description}</CardDescription>
            </CardHeader>
            <ul className="divide-y divide-border/70 border-t border-border/70">
              {items.map(({ def, action }) => (
                <li
                  key={def.id}
                  className="flex flex-col gap-x-5 gap-y-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="flex min-w-0 flex-1 gap-4">
                    <span
                      aria-hidden
                      className="grid h-11 w-14 shrink-0 place-items-center rounded-[0.75rem] bg-accent-soft text-label font-semibold text-accent tabular-nums"
                    >
                      {def.code}
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-body font-semibold text-foreground">
                        <span className="sr-only">{def.code} </span>
                        {def.title}
                      </h3>
                      <p className="text-label text-muted-foreground">{def.summary}</p>
                      <p className="mt-1 text-caption text-muted-foreground">
                        {def.authors === 'heads' ? 'จัดทำโดยหัวหน้ากลุ่มสาระฯ/หัวหน้างาน · ' : ''}
                        {routeText(def)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 sm:max-w-64">
                    {action.kind === 'create' ? (
                      <Button asChild variant="secondary" className="w-full sm:w-auto">
                        <Link href={action.href}>
                          จัดทำ<span className="sr-only"> {def.code}</span>
                          <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
                        </Link>
                      </Button>
                    ) : action.kind === 'linked' ? (
                      <Button asChild variant="secondary" className="w-full sm:w-auto">
                        <Link href={action.href}>
                          {action.label}
                          <ArrowRight className="size-4" strokeWidth={1.75} aria-hidden />
                        </Link>
                      </Button>
                    ) : (
                      <p className="flex items-start gap-1.5 text-caption text-muted-foreground">
                        <Lock className="mt-0.5 size-3.5 shrink-0" strokeWidth={1.75} aria-hidden />
                        {action.reason}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}
