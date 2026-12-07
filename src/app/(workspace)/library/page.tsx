import type { Metadata } from 'next';
import { AccessDenied } from '@/components/shared/access-denied';
import { DocumentExplorer } from '@/features/library/document-explorer';
import { requireUser } from '@/lib/auth/session';
import { getDrive } from '@/lib/drive';
import { getDb } from '@/repositories/db';
import { getExplorer } from '@/services/library';

export const metadata: Metadata = { title: 'คลังเอกสารกลาง' };

export default async function LibraryPage() {
  const user = await requireUser();
  if (!user.permissions.can('knowledge.library', 'view')) {
    return <AccessDenied what="คลังเอกสารกลาง" />;
  }
  // ไฟล์และโฟลเดอร์กรองตามสิทธิ์และระดับการเข้าถึงของแต่ละไฟล์ที่ Server แล้ว — หน้าจอได้เฉพาะสิ่งที่ผู้ใช้เปิดได้
  // ตำแหน่งที่เปิดอยู่ (?view / ?folder / ?doc) อ่านที่ฝั่ง client เพื่อให้เปลี่ยนโฟลเดอร์ได้โดยไม่ต้องโหลดข้อมูลใหม่
  const data = await getExplorer(getDb(), user, getDrive());
  return <DocumentExplorer data={data} />;
}
