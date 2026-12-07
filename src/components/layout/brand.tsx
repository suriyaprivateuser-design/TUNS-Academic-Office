import Image from 'next/image';
import { SYSTEM } from '@/config/school';
import { cn } from '@/lib/utils/cn';
import crest from '../../../assets/emblems/school-crest.png';

/**
 * เครื่องหมายของระบบ: ตราโรงเรียน
 *
 * ใช้ไฟล์ตราที่ได้รับอนุญาต (assets/emblems/school-crest.png — ไฟล์เดียวกับที่พิมพ์บนเอกสารตามแบบ วก.)
 * ระบบไม่วาดหรือดัดแปลงตราเอง ที่มาของไฟล์และวิธีเปลี่ยนไฟล์อยู่ใน assets/emblems/README.md
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <Image
      src={crest}
      alt="ตราโรงเรียน"
      // ไฟล์เดียวขนาดเล็ก ส่งเป็นไฟล์ static ตามเดิม ไม่ผ่านตัวปรับขนาดภาพ
      unoptimized
      className={cn('size-10 shrink-0 object-contain', className)}
    />
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <BrandMark />
      {compact ? null : (
        <span className="min-w-0 leading-tight">
          <span className="block truncate text-label font-bold text-foreground">{SYSTEM.nameEn}</span>
          <span className="block truncate text-caption text-muted-foreground">{SYSTEM.unitNameTh}</span>
        </span>
      )}
    </span>
  );
}
