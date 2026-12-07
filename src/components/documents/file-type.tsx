import { File, FileImage, FileSpreadsheet, FileText, Presentation, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils/cn';

/** กลุ่มชนิดไฟล์ที่ใช้ทั้งระบบ (ไอคอน ป้ายชื่อ และตัวกรอง “ชนิดไฟล์”) */
export type FileKind = 'pdf' | 'word' | 'sheet' | 'slides' | 'image' | 'other';

export const FILE_KINDS: { id: FileKind; label: string }[] = [
  { id: 'pdf', label: 'PDF' },
  { id: 'word', label: 'Word' },
  { id: 'sheet', label: 'Excel' },
  { id: 'slides', label: 'PowerPoint' },
  { id: 'image', label: 'รูปภาพ' },
];

const KIND_BY_MIME: Record<string, FileKind> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'word',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'slides',
};

export function fileKindOf(mimeType: string): FileKind {
  if (mimeType.startsWith('image/')) return 'image';
  return KIND_BY_MIME[mimeType] ?? 'other';
}

/** นามสกุลไฟล์ตัวพิมพ์ใหญ่ เช่น PDF, DOCX — ใช้เป็นป้ายสั้นคู่กับไอคอน */
export function fileExtensionLabel(filename: string): string {
  const extension = filename.includes('.') ? (filename.split('.').pop() ?? '') : '';
  return extension.toUpperCase();
}

const STYLE: Record<FileKind, { icon: LucideIcon; tile: string }> = {
  pdf: { icon: FileText, tile: 'bg-rose-soft/80 text-accent' },
  word: { icon: FileText, tile: 'bg-surface-muted/70 text-primary' },
  sheet: { icon: FileSpreadsheet, tile: 'bg-surface-muted/70 text-primary' },
  slides: { icon: Presentation, tile: 'bg-surface-muted/70 text-primary' },
  image: { icon: FileImage, tile: 'bg-peach/60 text-terracotta' },
  other: { icon: File, tile: 'bg-background text-muted-foreground ring-1 ring-border ring-inset' },
};

/** ไอคอนชนิดไฟล์บนพื้นสีจาก Design Token — เป็นภาพประกอบ ชนิดไฟล์บอกด้วยข้อความข้างเคียงเสมอ */
export function FileTypeIcon({
  mimeType,
  size = 'md',
  className,
}: {
  mimeType: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const { icon: Icon, tile } = STYLE[fileKindOf(mimeType)];
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center',
        size === 'lg' ? 'size-16 rounded-[1.125rem]' : size === 'md' ? 'size-11 rounded-[0.875rem]' : 'size-9 rounded-[0.625rem]',
        tile,
        className,
      )}
    >
      <Icon className={size === 'lg' ? 'size-8' : size === 'md' ? 'size-[1.375rem]' : 'size-[1.125rem]'} strokeWidth={1.75} />
    </span>
  );
}
