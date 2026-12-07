'use client';

import { ArrowUpRight, Download, Maximize2 } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils/cn';
import { FileTypeIcon } from './file-type';

const subscribeNever = () => () => {};

/**
 * เบราว์เซอร์นี้แสดง PDF ในหน้าได้หรือไม่ — Chrome บน Android และเบราว์เซอร์ที่ปิดตัวแสดง PDF ไว้ทำไม่ได้
 * (กรอบจะว่างเปล่า) จึงต้องตรวจก่อนแล้วเสนอทางเปิดไฟล์แบบอื่นแทน เบราว์เซอร์รุ่นเก่าที่ไม่บอกค่านี้ถือว่าแสดงได้
 */
function usePdfViewer(): boolean {
  return useSyncExternalStore(
    subscribeNever,
    () => navigator.pdfViewerEnabled !== false,
    () => true,
  );
}

/**
 * ตัวอย่างเอกสาร (DocumentPreview — ข้อ 34)
 *
 * แสดงในหน้าได้เฉพาะชนิดที่ Server อนุญาตให้เปิดแบบ inline (PDF และรูปภาพ PNG/JPEG) ผ่าน `/api/files/[id]`
 * ซึ่งตรวจ session และสิทธิ์ต่อไฟล์ทุกครั้ง — ไม่มีลิงก์ตรงไปยัง Google Drive อยู่ในหน้านี้
 * ชนิดอื่น (Word, Excel, PowerPoint) ให้ดาวน์โหลด เพราะเบราว์เซอร์แสดงเองไม่ได้
 */
export function DocumentPreview({
  fileId,
  title,
  mimeType,
  previewable,
  className,
}: {
  fileId: string;
  title: string;
  mimeType: string;
  previewable: boolean;
  className?: string;
}) {
  const inlineUrl = `/api/files/${fileId}?inline=1`;
  const frame = cn('relative overflow-hidden rounded-input bg-surface-subtle ring-1 ring-border/70', className);
  const pdfViewer = usePdfViewer();

  if (!previewable) {
    return (
      <div className={cn(frame, 'flex flex-col items-center justify-center gap-3 px-6 py-10 text-center')}>
        <FileTypeIcon mimeType={mimeType} size="lg" />
        <p className="text-label font-semibold">ไฟล์ชนิดนี้แสดงตัวอย่างในเบราว์เซอร์ไม่ได้</p>
        <p className="max-w-xs text-caption text-muted-foreground">
          ดาวน์โหลดเพื่อเปิดด้วยโปรแกรมที่รองรับ เช่น Microsoft Office หรือ Google Docs
        </p>
        <Button asChild variant="secondary" size="sm">
          <a href={`/api/files/${fileId}`} download>
            <Download className="size-4" strokeWidth={1.75} aria-hidden />
            ดาวน์โหลดไฟล์
          </a>
        </Button>
      </div>
    );
  }

  if (mimeType === 'application/pdf' && !pdfViewer) {
    return (
      <div className={cn(frame, 'flex flex-col items-center justify-center gap-3 px-6 py-10 text-center')}>
        <FileTypeIcon mimeType={mimeType} size="lg" />
        <p className="text-label font-semibold">เบราว์เซอร์นี้แสดงตัวอย่าง PDF ในหน้าไม่ได้</p>
        <p className="max-w-xs text-caption text-muted-foreground">
          เปิดไฟล์ในแท็บใหม่ หรือดาวน์โหลดเพื่อเปิดด้วยแอปอ่าน PDF ของอุปกรณ์
        </p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild variant="secondary" size="sm">
            <a href={inlineUrl} target="_blank" rel="noopener noreferrer">
              เปิดในแท็บใหม่
              <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
            </a>
          </Button>
          <Button asChild variant="secondary" size="sm">
            <a href={`/api/files/${fileId}`} download>
              <Download className="size-4" strokeWidth={1.75} aria-hidden />
              ดาวน์โหลดไฟล์
            </a>
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className={cn(frame, 'grid grid-cols-1 grid-rows-1 place-items-center')}>
      {mimeType === 'application/pdf' ? (
        <iframe src={inlineUrl} title={`ตัวอย่างเอกสาร: ${title}`} className="size-full" />
      ) : (
        // ไฟล์อยู่หลัง route ที่ตรวจสิทธิ์ด้วย cookie ของผู้ใช้ ตัวปรับขนาดรูปของ Next (ทำงานฝั่ง Server โดยไม่มี cookie) จึงเปิดไม่ได้
        // รูปใหญ่ย่อให้พอดีกรอบ รูปเล็กแสดงขนาดจริง (ไม่ขยายจนแตก)
        // eslint-disable-next-line @next/next/no-img-element
        <img src={inlineUrl} alt={`ตัวอย่างเอกสาร: ${title}`} className="max-h-full max-w-full" />
      )}
      <Button
        asChild
        variant="secondary"
        size="sm"
        className="absolute right-3 bottom-3 bg-surface/95 shadow-card backdrop-blur"
      >
        <a href={inlineUrl} target="_blank" rel="noopener noreferrer">
          <Maximize2 className="size-4" strokeWidth={1.75} aria-hidden />
          เปิดเต็มหน้าจอ
          <span className="sr-only"> (แท็บใหม่)</span>
        </a>
      </Button>
    </div>
  );
}
