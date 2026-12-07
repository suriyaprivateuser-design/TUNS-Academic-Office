import { Download } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { formatFileSize } from '@/features/files/upload';
import { formatThaiDateTime } from '@/lib/utils/thai-date';

export interface DocumentVersion {
  fileId: string;
  version: number;
  storedFilename: string;
  size: number;
  uploadedByName: string;
  uploadedAt: string;
  isCurrent: boolean;
}

/**
 * ประวัติเวอร์ชันของเอกสาร (VersionHistory — ข้อ 34)
 * ทุกเวอร์ชันยังอยู่ในพื้นที่จัดเก็บและดาวน์โหลดได้ตามสิทธิ์ — ระบบไม่เขียนทับไฟล์เดิม (ข้อ 23)
 */
export function VersionHistory({
  versions,
  error,
}: {
  /** null = กำลังโหลด */
  versions: readonly DocumentVersion[] | null;
  error?: string | null;
}) {
  if (error) {
    return (
      <p role="alert" className="text-caption font-medium text-danger">
        โหลดประวัติเวอร์ชันไม่สำเร็จ: {error}
      </p>
    );
  }
  if (!versions) {
    return (
      <div className="flex flex-col gap-2" role="status" aria-label="กำลังโหลดประวัติเวอร์ชัน">
        <Skeleton className="h-12 rounded-input" />
        <Skeleton className="h-12 rounded-input" />
      </div>
    );
  }
  return (
    <ol className="flex flex-col divide-y divide-border/60 rounded-input border border-border" aria-label="ประวัติเวอร์ชัน">
      {versions.map((item) => (
        <li key={item.fileId} className="flex items-center gap-3 px-3.5 py-2.5">
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-label font-medium">
              เวอร์ชัน {item.version}
              {item.isCurrent ? <Badge tone="accent">ปัจจุบัน</Badge> : null}
            </p>
            {/* จอแคบ: ชื่อผู้นำเข้าอยู่บรรทัดของตัวเอง เพื่อให้วันเวลาและขนาดไม่ถูกตัดทิ้ง */}
            <p className="text-caption text-muted-foreground">
              <span className="block truncate sm:inline">{item.uploadedByName}</span>
              <span className="hidden sm:inline"> · </span>
              <span className="whitespace-nowrap">
                {formatThaiDateTime(item.uploadedAt)} · {formatFileSize(item.size)}
              </span>
            </p>
          </div>
          <Button asChild variant="ghost" size="icon-sm">
            <a href={`/api/files/${item.fileId}`} download aria-label={`ดาวน์โหลดเวอร์ชัน ${item.version} (${item.storedFilename})`}>
              <Download className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
            </a>
          </Button>
        </li>
      ))}
    </ol>
  );
}
