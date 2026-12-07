'use client';

import { Clock3, Files, Star, UserRound, type LucideIcon } from 'lucide-react';
import { FolderTree, type TreeFolder } from '@/components/documents/folder-tree';
import { cn } from '@/lib/utils/cn';

export type QuickView = 'all' | 'recent' | 'mine' | 'favorites';

/** สิ่งที่กำลังเปิดดูอยู่: มุมมองลัด หรือโฟลเดอร์หนึ่งโฟลเดอร์ */
export type Scope = { kind: QuickView } | { kind: 'folder'; id: string };

export type QuickCounts = Record<QuickView, number>;

export const QUICK_VIEWS: readonly { kind: QuickView; label: string; short: string; icon: LucideIcon }[] = [
  { kind: 'all', label: 'เอกสารทั้งหมด', short: 'ทั้งหมด', icon: Files },
  { kind: 'recent', label: 'ไฟล์ล่าสุด', short: 'ล่าสุด', icon: Clock3 },
  { kind: 'mine', label: 'ไฟล์ของฉัน', short: 'ของฉัน', icon: UserRound },
  { kind: 'favorites', label: 'รายการโปรด', short: 'รายการโปรด', icon: Star },
];

/** แผงนำทางของคลังเอกสาร: มุมมองลัด และโครงสร้างโฟลเดอร์ (ใช้ทั้งแถบข้างบนจอกว้าง และแผงเลื่อนบนมือถือ) */
export function ExplorerNav({
  scope,
  counts,
  folders,
  onGo,
}: {
  scope: Scope;
  counts: QuickCounts;
  folders: readonly TreeFolder[];
  onGo: (scope: Scope) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <nav aria-label="มุมมองเอกสาร">
        <ul className="flex flex-col gap-0.5">
          {QUICK_VIEWS.map(({ kind, label, icon: Icon }) => {
            const active = scope.kind === kind;
            return (
              <li key={kind}>
                <button
                  type="button"
                  aria-current={active ? 'true' : undefined}
                  onClick={() => onGo({ kind })}
                  className={cn(
                    'flex h-10 w-full items-center gap-2.5 rounded-control px-3 text-label transition-colors duration-100',
                    active ? 'bg-accent-soft font-semibold text-accent' : 'text-foreground hover:bg-surface-subtle',
                  )}
                >
                  <Icon
                    aria-hidden
                    className={cn('size-[1.125rem] shrink-0', active ? 'text-accent' : 'text-secondary')}
                    strokeWidth={1.75}
                  />
                  <span className="min-w-0 flex-1 truncate text-left">{label}</span>
                  <span className="shrink-0 text-caption font-normal text-muted-foreground tabular-nums">
                    {counts[kind]}
                    <span className="sr-only"> ไฟล์</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-border/60 pt-3">
        <h2 className="px-3 pb-1.5 text-caption font-semibold text-muted-foreground">โฟลเดอร์</h2>
        {folders.length > 0 ? (
          <FolderTree
            folders={folders}
            selectedId={scope.kind === 'folder' ? scope.id : null}
            onSelect={(id) => onGo({ kind: 'folder', id })}
            label="โฟลเดอร์เอกสาร"
          />
        ) : (
          <p className="px-3 pb-2 text-caption text-muted-foreground">
            ระบบสร้างโฟลเดอร์ให้เองเมื่อมีการจัดเก็บไฟล์
          </p>
        )}
      </div>
    </div>
  );
}

/** มุมมองลัดแบบแถวเดียวสำหรับจอแคบ (เลื่อนแนวนอนได้) */
export function QuickViewPills({
  scope,
  counts,
  onGo,
}: {
  scope: Scope;
  counts: QuickCounts;
  onGo: (scope: Scope) => void;
}) {
  return (
    <div
      role="group"
      aria-label="มุมมองเอกสาร"
      // ขอบซ้ายขวาจางลงเพื่อบอกว่าเลื่อนดูต่อได้ ระยะเผื่อสองด้านทำให้ปุ่มแรกและปุ่มสุดท้ายพ้นช่วงที่จางเมื่อเลื่อนจนสุด
      className="-mx-1 flex min-w-0 flex-1 scroll-pr-7 scroll-pl-3 gap-1.5 overflow-x-auto py-1 pr-7 pl-3 [mask-image:linear-gradient(to_right,transparent,black_0.5rem,black_calc(100%-1.75rem),transparent)] [scrollbar-width:none]"
    >
      {QUICK_VIEWS.map(({ kind, short }) => {
        const active = scope.kind === kind;
        return (
          <button
            key={kind}
            type="button"
            aria-pressed={active}
            onClick={() => onGo({ kind })}
            className={cn(
              'flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-label transition-colors duration-150',
              active
                ? 'bg-accent font-semibold text-white'
                : 'bg-surface text-muted-foreground ring-1 ring-border hover:text-foreground',
            )}
          >
            {short}
            <span className="tabular-nums opacity-80">{counts[kind]}</span>
          </button>
        );
      })}
    </div>
  );
}
