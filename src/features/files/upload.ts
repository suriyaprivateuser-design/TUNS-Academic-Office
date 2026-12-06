/**
 * ส่งเนื้อไฟล์จาก browser ไปยัง upload session พร้อมรายงานความคืบหน้า
 *
 * ลำดับการอัปโหลดของทั้งระบบ (ข้อ 22):
 *   1) Server Action “begin”   → ตรวจสิทธิ์ จองแถว File Registry เปิด session
 *   2) ฟังก์ชันนี้             → ส่งไบต์ของไฟล์ไปยัง session (Google Drive โดยตรง หรือ route ของระบบใน Development)
 *   3) Server Action “complete” → ตรวจว่าไฟล์อยู่ในพื้นที่จัดเก็บจริงและถูกต้อง
 * หน้าจอแสดง “อัปโหลดสำเร็จ” ได้หลังขั้นที่ 3 เท่านั้น — ขั้นที่ 2 สำเร็จยังไม่ถือว่าไฟล์ถูกจัดเก็บ
 */
export interface UploadSessionTarget {
  uploadUrl: string;
  target: 'google' | 'app';
}

export class UploadError extends Error {
  constructor(
    message: string,
    readonly aborted = false,
  ) {
    super(message);
    this.name = 'UploadError';
  }
}

export function sendFile(
  session: UploadSessionTarget,
  file: File,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', session.uploadUrl);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    // session ของ Google Drive อนุญาตด้วย URL ของ session เอง จึงไม่ส่ง cookie ของระบบออกไปภายนอก
    xhr.withCredentials = session.target === 'app';
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) onProgress(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
        return;
      }
      let message = 'ส่งไฟล์ไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
      try {
        const body = JSON.parse(xhr.responseText) as { message?: string };
        if (body.message) message = body.message;
      } catch {
        // คำตอบไม่ใช่ JSON (เช่น จาก Google) — ใช้ข้อความทั่วไป
      }
      reject(new UploadError(message));
    };
    xhr.onerror = () => reject(new UploadError('การเชื่อมต่อขัดข้องระหว่างส่งไฟล์ กรุณาตรวจอินเทอร์เน็ตแล้วลองใหม่'));
    xhr.onabort = () => reject(new UploadError('ยกเลิกการอัปโหลดแล้ว', true));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
