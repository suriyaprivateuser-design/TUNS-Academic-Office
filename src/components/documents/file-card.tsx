'use client';

import { Lock, Pin, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip } from '@/components/ui/tooltip';
import { formatFileSize } from '@/features/files/upload';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateShort } from '@/lib/utils/thai-date';
import { FileTypeIcon, fileExtensionLabel } from './file-type';

export interface FileCardData {
  id: string;
  title: string;
  storedFilename: string;
  mimeType: string;
  size: number;
  version: number;
  categoryName: string | null;
  uploadedByName: string;
  uploadedAt: string;
  isFavorite: boolean;
  isPinned: boolean;
  /** true = ไม่ได้เปิดให้บุคลากรทุกคน (เฉพาะกลุ่มสาระ/ผู้เกี่ยวข้อง/จำกัด) */
  isLimited: boolean;
}

/** ปุ่มดาว “รายการโปรด” — ใช้ทั้งในการ์ด แถวของตาราง และหน้ารายละเอียด */
export function FavoriteButton({
  title,
  favorite,
  onToggle,
  className,
}: {
  title: string;
  favorite: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <Tooltip label={favorite ? 'นำออกจากรายการโปรด' : 'เพิ่มในรายการโปรด'}>
      <button
        type="button"
        aria-pressed={favorite}
        aria-label={`${favorite ? 'นำออกจาก' : 'เพิ่มใน'}รายการโปรด: ${title}`}
        onClick={onToggle}
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-control transition-[color,background-color,transform] duration-150 ease-out hover:bg-accent-soft active:scale-90',
          favorite ? 'text-accent' : 'text-muted-foreground hover:text-accent',
          className,
        )}
      >
        <Star className="size-[1.125rem]" strokeWidth={1.75} fill={favorite ? 'currentColor' : 'none'} aria-hidden />
      </button>
    </Tooltip>
  );
}

/**
 * การ์ดไฟล์ในมุมมองตาราง (FileCard — ข้อ 34): กดที่การ์ดเพื่อเปิดรายละเอียดและตัวอย่าง
 * ปุ่มดาวแสดงเฉพาะเมื่อส่ง `onToggleFavorite` (เอกสารที่ติดดาวได้)
 */
export function FileCard({
  file,
  onOpen,
  onToggleFavorite,
}: {
  file: FileCardData;
  onOpen: () => void;
  onToggleFavorite?: () => void;
}) {
  return (
    <article className="group relative flex h-full flex-col rounded-card bg-surface p-4 shadow-card ring-1 ring-border/60 transition-[box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-raised has-[h3>button:focus-visible]:ring-2 has-[h3>button:focus-visible]:ring-accent/60">
      <div className="flex items-start justify-between gap-2">
        <FileTypeIcon mimeType={file.mimeType} />
        <div className="relative z-10 flex items-center">
          {file.isPinned ? (
            <Tooltip label="เอกสารสำคัญที่ผู้ดูแลปักหมุดไว้">
              <span tabIndex={0} className="grid size-9 place-items-center rounded-control text-secondary">
                <Pin className="size-[1.125rem]" strokeWidth={1.75} aria-label="เอกสารสำคัญ" />
              </span>
            </Tooltip>
          ) : null}
          {onToggleFavorite ? (
            <FavoriteButton title={file.title} favorite={file.isFavorite} onToggle={onToggleFavorite} />
          ) : null}
        </div>
      </div>

      <h3 className="mt-3 text-label font-semibold text-foreground">
        {/* ปุ่มของชื่อเอกสารขยายเต็มการ์ด: กดตรงไหนของการ์ดก็เปิดรายละเอียด */}
        <button
          type="button"
          onClick={onOpen}
          className="line-clamp-2 text-left break-words outline-none after:absolute after:inset-0 after:rounded-card"
        >
          {file.title}
        </button>
      </h3>
      <p className="mt-0.5 truncate text-caption text-muted-foreground tabular-nums">{file.storedFilename}</p>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {file.categoryName ? <Badge tone="accent">{file.categoryName}</Badge> : null}
        {file.version > 1 ? <Badge>เวอร์ชัน {file.version}</Badge> : null}
        {file.isLimited ? (
          <Badge>
            <Lock strokeWidth={2} aria-hidden />
            จำกัดผู้เข้าถึง
          </Badge>
        ) : null}
      </div>

      <p className="mt-auto truncate pt-3 text-caption text-muted-foreground">
        {fileExtensionLabel(file.storedFilename)} · {formatFileSize(file.size)} · {formatThaiDateShort(file.uploadedAt)}
      </p>
    </article>
  );
}
