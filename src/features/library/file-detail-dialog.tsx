'use client';

import { Archive, ArrowUpRight, Download, FolderOpen, History, Lock, Upload } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { DocumentPreview } from '@/components/documents/document-preview';
import { FavoriteButton } from '@/components/documents/file-card';
import { FILE_KINDS, fileExtensionLabel, fileKindOf } from '@/components/documents/file-type';
import { VersionHistory } from '@/components/documents/version-history';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FILE_ACCESS_LEVELS } from '@/config/reference';
import { formatFileSize } from '@/features/files/upload';
import { formatThaiDateTime } from '@/lib/utils/thai-date';
import type { ExplorerFile, FileVersion } from '@/services/library';
import { listVersionsAction } from './actions';

const ACCESS_LABEL: Record<string, string> = Object.fromEntries(
  FILE_ACCESS_LEVELS.map((level) => [level.id, level.label]),
);

function kindLabel(file: ExplorerFile): string {
  const kind = FILE_KINDS.find((item) => item.id === fileKindOf(file.mimeType))?.label;
  const extension = fileExtensionLabel(file.storedFilename);
  return kind && kind.toUpperCase() !== extension ? `${kind} (${extension})` : extension || 'ไม่ทราบชนิด';
}

/** ประวัติเวอร์ชัน โหลดเมื่อเปิดรายละเอียด — ผู้เรียกใส่ key = รหัสไฟล์ เพื่อเริ่มโหลดใหม่เมื่อเอกสารมีเวอร์ชันใหม่ */
function Versions({ fileId }: { fileId: string }) {
  const [versions, setVersions] = useState<FileVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void listVersionsAction(fileId).then((result) => {
      if (!active) return;
      if (result.ok) setVersions(result.data);
      else setError(result.error.message);
    });
    return () => {
      active = false;
    };
  }, [fileId]);
  return <VersionHistory versions={versions} error={error} />;
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 py-1.5">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-label break-words">{children}</dd>
    </div>
  );
}

/**
 * รายละเอียดเอกสาร: ตัวอย่าง ข้อมูลของไฟล์ ประวัติเวอร์ชัน และการกระทำตามสิทธิ์
 * ปุ่มที่แสดงมาจากสิทธิ์ที่ Server คำนวณมากับข้อมูล และ Server ตรวจสิทธิ์ซ้ำทุกครั้งที่กด
 */
export function FileDetailDialog({
  file,
  folderPath,
  onClose,
  onToggleFavorite,
  onUploadVersion,
  onArchive,
  onOpenFolder,
}: {
  /** null = ปิด */
  file: ExplorerFile | null;
  /** ชื่อโฟลเดอร์จากระดับบนสุดถึงโฟลเดอร์ของไฟล์ */
  folderPath: readonly string[];
  onClose: () => void;
  onToggleFavorite: (file: ExplorerFile) => void;
  onUploadVersion: (file: ExplorerFile) => void;
  onArchive: (file: ExplorerFile) => void;
  onOpenFolder: (folderId: string) => void;
}) {
  return (
    <Dialog open={file !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      {file ? (
        <DialogContent
          size="xl"
          className="sm:max-w-5xl"
          // โฟกัสที่ตัวหน้าต่างแทนปุ่มแรก: ปุ่มแรกคือปุ่มดาวซึ่งมีคำอธิบายลอย ถ้าปล่อยให้รับโฟกัสเอง
          // คำอธิบายจะเปิดทับหัวเรื่องทันที และการกด Esc ครั้งแรกจะปิดได้เพียงคำอธิบายนั้น
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
          }}
        >
          <DialogHeader className="flex-row items-start gap-2">
            <div className="min-w-0 flex-1">
              <DialogTitle className="break-words">{file.title}</DialogTitle>
              <DialogDescription className="break-words">
                {file.description ?? (file.libraryId ? 'ไม่มีคำอธิบาย' : 'ไฟล์ที่จัดเก็บโดยระบบงานอื่น')}
              </DialogDescription>
            </div>
            {file.libraryId ? (
              <FavoriteButton
                title={file.title}
                favorite={file.isFavorite}
                onToggle={() => onToggleFavorite(file)}
              />
            ) : null}
          </DialogHeader>

          <DialogBody className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <DocumentPreview
              fileId={file.id}
              title={file.title}
              mimeType={file.mimeType}
              previewable={file.previewable}
              className="h-[45dvh] min-h-64 lg:h-[62dvh]"
            />

            <div className="flex min-w-0 flex-col gap-5">
              <div className="flex flex-wrap items-center gap-1.5">
                {file.categoryName ? <Badge tone="accent">{file.categoryName}</Badge> : null}
                <Badge>เวอร์ชัน {file.version}</Badge>
                {file.accessLevel !== 'staff' ? (
                  <Badge>
                    <Lock strokeWidth={2} aria-hidden />
                    {ACCESS_LABEL[file.accessLevel] ?? 'จำกัดผู้เข้าถึง'}
                  </Badge>
                ) : null}
                {file.isLocked ? <Badge tone="info">เอกสารอนุมัติแล้ว (แก้ไขไม่ได้)</Badge> : null}
              </div>

              <dl className="divide-y divide-border/50">
                <Detail label="ชื่อไฟล์ในระบบ">
                  <span className="tabular-nums">{file.storedFilename}</span>
                </Detail>
                <Detail label="ชื่อไฟล์เดิม">{file.originalFilename}</Detail>
                <Detail label="ชนิดและขนาด">
                  {kindLabel(file)} · {formatFileSize(file.size)}
                </Detail>
                {file.academicYear ? (
                  <Detail label="ปีการศึกษา">
                    {file.academicYear}
                    {file.semester ? ` ภาคเรียนที่ ${file.semester}` : ''}
                  </Detail>
                ) : null}
                {file.departmentName ? <Detail label="กลุ่มสาระ">{file.departmentName}</Detail> : null}
                <Detail label="ผู้นำเข้า">{file.uploadedByName}</Detail>
                <Detail label="วันที่นำเข้า">{formatThaiDateTime(file.uploadedAt)}</Detail>
                {folderPath.length > 0 ? (
                  <Detail label="ที่จัดเก็บ">
                    <button
                      type="button"
                      onClick={() => file.folderId && onOpenFolder(file.folderId)}
                      className="inline-flex max-w-full items-start gap-1.5 text-left text-accent underline-offset-4 hover:underline"
                    >
                      <FolderOpen className="mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden />
                      <span className="min-w-0 break-words">{folderPath.join(' › ')}</span>
                    </button>
                  </Detail>
                ) : null}
              </dl>

              <section aria-labelledby="file-versions-heading" className="flex flex-col gap-2">
                <h3 id="file-versions-heading" className="flex items-center gap-1.5 text-label font-semibold">
                  <History className="size-4 text-secondary" strokeWidth={1.75} aria-hidden />
                  ประวัติเวอร์ชัน
                </h3>
                <Versions key={file.id} fileId={file.id} />
              </section>
            </div>
          </DialogBody>

          <DialogFooter className="sm:justify-between">
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              {file.canArchive ? (
                <Button variant="ghost" onClick={() => onArchive(file)}>
                  <Archive className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  จัดเก็บถาวร
                </Button>
              ) : null}
              {file.canManage ? (
                <Button variant="secondary" onClick={() => onUploadVersion(file)}>
                  <Upload className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  อัปโหลดเวอร์ชันใหม่
                </Button>
              ) : null}
            </div>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              {file.recordHref ? (
                <Button asChild variant="secondary">
                  <Link href={file.recordHref}>เปิดรายการต้นทาง</Link>
                </Button>
              ) : null}
              {file.driveUrl ? (
                <Button asChild variant="secondary">
                  <a href={file.driveUrl} target="_blank" rel="noopener noreferrer">
                    เปิดใน Google Drive
                    <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
                    <span className="sr-only">(แท็บใหม่)</span>
                  </a>
                </Button>
              ) : null}
              <Button asChild>
                <a href={`/api/files/${file.id}`} download>
                  <Download className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  ดาวน์โหลด
                </a>
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
