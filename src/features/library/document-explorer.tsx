'use client';

import {
  ArrowUpRight,
  ChevronRight,
  Download,
  Folder,
  FolderTree as FolderTreeIcon,
  HardDrive,
  LayoutGrid,
  List,
  Lock,
  Pin,
  Search,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useCallback, useMemo, useOptimistic, useState, useSyncExternalStore, useTransition } from 'react';
import { toast } from 'sonner';
import { FavoriteButton, FileCard } from '@/components/documents/file-card';
import { FILE_KINDS, FileTypeIcon, fileKindOf, type FileKind } from '@/components/documents/file-type';
import { folderAncestors } from '@/components/documents/folder-tree';
import { ConfirmationDialog } from '@/components/shared/confirmation-dialog';
import { DataTable, type DataColumn } from '@/components/shared/data-table';
import { EmptyState } from '@/components/shared/empty-state';
import { Notice } from '@/components/shared/notice';
import { PageHeader } from '@/components/shared/page-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogClose, SheetContent } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Tooltip } from '@/components/ui/tooltip';
import { formatFileSize } from '@/features/files/upload';
import { cn } from '@/lib/utils/cn';
import { formatThaiDateShort } from '@/lib/utils/thai-date';
import type { ExplorerData, ExplorerFile, FolderNode } from '@/services/library';
import { archiveLibraryFileAction, setLibraryFavoriteAction } from './actions';
import { ExplorerNav, QUICK_VIEWS, QuickViewPills, type QuickCounts, type Scope } from './explorer-nav';
import { FileDetailDialog } from './file-detail-dialog';
import { UploadDialog } from './upload-dialog';

/** จำนวนไฟล์ในมุมมอง “ไฟล์ล่าสุด” */
const RECENT_LIMIT = 20;
/** จำนวนการ์ดที่แสดงต่อครั้งในมุมมองการ์ด */
const GRID_PAGE = 24;

interface Filters {
  category: string;
  year: string;
  semester: string;
  department: string;
  kind: '' | FileKind;
}

const NO_FILTERS: Filters = { category: '', year: '', semester: '', department: '', kind: '' };

// ── รูปแบบการแสดงผลที่ผู้ใช้เลือก (จำไว้ในเบราว์เซอร์ของผู้ใช้ ไม่ใช่ข้อมูลของระบบ) ─────────────────
type Layout = 'grid' | 'list';
const LAYOUT_KEY = 'tuns:library-layout';
const layoutListeners = new Set<() => void>();
/** ค่าที่เลือกในรอบนี้ — ใช้แทนเมื่อเบราว์เซอร์ไม่ให้เขียน localStorage (เช่น โหมดส่วนตัว) */
let sessionLayout: Layout | null = null;

function subscribeLayout(listener: () => void): () => void {
  layoutListeners.add(listener);
  return () => {
    layoutListeners.delete(listener);
  };
}

function readLayout(): Layout {
  if (sessionLayout) return sessionLayout;
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

function saveLayout(layout: Layout) {
  sessionLayout = layout;
  try {
    window.localStorage.setItem(LAYOUT_KEY, layout);
  } catch {
    // เขียนไม่ได้: จำไว้เฉพาะรอบนี้
  }
  for (const listener of layoutListeners) listener();
}

// ── ตำแหน่งที่เปิดดู ↔ URL ───────────────────────────────────────────────────────────────────
function scopeOf(view: string | null, folder: string | null): Scope {
  if (folder) return { kind: 'folder', id: folder };
  return view === 'recent' || view === 'mine' || view === 'favorites' ? { kind: view } : { kind: 'all' };
}

function sameScope(a: Scope, b: Scope): boolean {
  if (a.kind === 'folder' || b.kind === 'folder') {
    return a.kind === 'folder' && b.kind === 'folder' && a.id === b.id;
  }
  return a.kind === b.kind;
}

/** รหัสของโฟลเดอร์และโฟลเดอร์ย่อยทุกชั้น */
function subtreeIds(folders: readonly FolderNode[], rootId: string): Set<string> {
  const ids = new Set<string>([rootId]);
  // วนจนไม่มีโฟลเดอร์ลูกเพิ่ม (จำนวนรอบ = ความลึกของโครงสร้าง ซึ่งมีไม่กี่ชั้น)
  for (let grew = true; grew; ) {
    grew = false;
    for (const folder of folders) {
      if (folder.parentId && ids.has(folder.parentId) && !ids.has(folder.id)) {
        ids.add(folder.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** จำนวนไฟล์ในโฟลเดอร์ชุดหนึ่ง */
function countIn(files: readonly ExplorerFile[], folderIds: ReadonlySet<string>): number {
  return files.filter((file) => file.folderId !== null && folderIds.has(file.folderId)).length;
}

function matchesFilters(file: ExplorerFile, filters: Filters): boolean {
  return (
    (!filters.category || file.categoryId === filters.category) &&
    (!filters.year || file.academicYear === filters.year) &&
    (!filters.semester || file.semester === filters.semester) &&
    (!filters.department || file.departmentId === filters.department) &&
    (!filters.kind || fileKindOf(file.mimeType) === filters.kind)
  );
}

function matchesQuery(file: ExplorerFile, needle: string): boolean {
  if (!needle) return true;
  return [
    file.title,
    file.description,
    file.storedFilename,
    file.originalFilename,
    file.categoryName,
    file.departmentName,
    file.uploadedByName,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .includes(needle);
}

function LayoutToggle({ layout }: { layout: Layout }) {
  const options = [
    { value: 'grid', label: 'แสดงแบบการ์ด', icon: LayoutGrid },
    { value: 'list', label: 'แสดงแบบรายการ', icon: List },
  ] as const;
  return (
    <div role="group" aria-label="รูปแบบการแสดงผล" className="flex shrink-0 rounded-control bg-surface p-0.5 ring-1 ring-border">
      {options.map(({ value, label, icon: Icon }) => (
        <Tooltip key={value} label={label}>
          <button
            type="button"
            aria-pressed={layout === value}
            aria-label={label}
            onClick={() => saveLayout(value)}
            className={cn(
              'grid size-9 place-items-center rounded-[0.5rem] transition-colors duration-150',
              layout === value ? 'bg-accent-soft text-accent' : 'text-muted-foreground hover:text-foreground',
            )}
          >
            <Icon className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

function FolderTile({ name, total, onOpen }: { name: string; total: number; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group flex w-full items-center gap-3 rounded-card bg-surface p-3.5 text-left shadow-card ring-1 ring-border/60 transition-[box-shadow,transform] duration-200 ease-out hover:-translate-y-0.5 hover:shadow-raised"
    >
      <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-[0.75rem] bg-accent-soft text-accent">
        <Folder className="size-5" strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-label font-semibold text-foreground">{name}</span>
        <span className="block text-caption text-muted-foreground tabular-nums">{total} ไฟล์</span>
      </span>
      <ChevronRight
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5"
        strokeWidth={1.75}
      />
    </button>
  );
}

/** มุมมองการ์ด — ผู้เรียกใส่ key ตามตำแหน่งและตัวกรอง เพื่อเริ่มนับ “แสดงเพิ่ม” ใหม่เมื่อรายการเปลี่ยนชุด */
function FileGrid({
  files,
  onOpen,
  onToggleFavorite,
}: {
  files: readonly ExplorerFile[];
  onOpen: (documentId: string) => void;
  onToggleFavorite: (file: ExplorerFile) => void;
}) {
  const [limit, setLimit] = useState(GRID_PAGE);
  const rest = files.length - limit;
  return (
    <div className="flex flex-col gap-4">
      <ul aria-label="ไฟล์เอกสาร" className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-4">
        {files.slice(0, limit).map((file) => (
          <li key={file.documentId}>
            <FileCard
              file={{ ...file, isLimited: file.accessLevel !== 'staff' }}
              onOpen={() => onOpen(file.documentId)}
              onToggleFavorite={file.libraryId ? () => onToggleFavorite(file) : undefined}
            />
          </li>
        ))}
      </ul>
      {rest > 0 ? (
        <div className="flex justify-center">
          <Button variant="secondary" onClick={() => setLimit(limit + GRID_PAGE)}>
            แสดงเพิ่มอีก {Math.min(GRID_PAGE, rest)} รายการ
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Document Explorer ของคลังเอกสารกลาง (ข้อ 17 / 07.1)
 *
 * รายการไฟล์และโฟลเดอร์ทั้งหมดผ่านการกรองสิทธิ์ที่ Server แล้ว หน้าจอนี้ทำเฉพาะการนำทาง ค้นหา และกรองสิ่งที่ผู้ใช้มีสิทธิ์เห็น
 * ทุกการกระทำ (ดาวน์โหลด อัปโหลด ติดดาว จัดเก็บถาวร) ตรวจสิทธิ์ซ้ำที่ Server
 *
 * ตำแหน่งที่เปิดอยู่ (มุมมอง/โฟลเดอร์/เอกสาร) สะท้อนใน URL เพื่อให้ส่งลิงก์ต่อและใช้ปุ่มย้อนกลับของเบราว์เซอร์ได้
 */
export function DocumentExplorer({ data }: { data: ExplorerData }) {
  const pathname = usePathname();
  const params = useSearchParams();
  const urlView = params.get('view');
  const urlFolder = params.get('folder');
  const urlDoc = params.get('doc');

  const [scope, setScope] = useState<Scope>(() => scopeOf(urlView, urlFolder));
  /** รหัสเอกสาร (คงเดิมทุกเวอร์ชัน) ของเอกสารที่เปิดรายละเอียดอยู่ */
  const [openDoc, setOpenDoc] = useState<string | null>(urlDoc);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [upload, setUpload] = useState<{ key: number; open: boolean; target: ExplorerFile | null }>({
    key: 0,
    open: false,
    target: null,
  });
  // เก็บเอกสารที่จะจัดเก็บถาวรไว้ทั้งรายการ: กล่องยืนยันยังต้องแสดงชื่อระหว่างปิด แม้เอกสารนั้นหายจากรายการแล้ว
  const [archive, setArchive] = useState<{ open: boolean; target: ExplorerFile | null }>({ open: false, target: null });
  const [archiving, setArchiving] = useState(false);
  const layout = useSyncExternalStore(subscribeLayout, readLayout, (): Layout => 'grid');

  // หน้าจอเปลี่ยนทันทีจาก state ด้านบน ส่วน URL ตามมาทีหลัง — เมื่อ URL เปลี่ยนจากที่อื่น
  // (ลิงก์จากการค้นหา ปุ่มย้อนกลับของเบราว์เซอร์) จึงปรับ state ตาม เฉพาะส่วนที่เปลี่ยน
  const [seenUrl, setSeenUrl] = useState({ view: urlView, folder: urlFolder, doc: urlDoc });
  if (seenUrl.view !== urlView || seenUrl.folder !== urlFolder || seenUrl.doc !== urlDoc) {
    setSeenUrl({ view: urlView, folder: urlFolder, doc: urlDoc });
    if (seenUrl.view !== urlView || seenUrl.folder !== urlFolder) {
      const next = scopeOf(urlView, urlFolder);
      if (!sameScope(next, scope)) {
        setScope(next);
        setQuery('');
        setFilters(NO_FILTERS);
      }
    }
    if (seenUrl.doc !== urlDoc) setOpenDoc(urlDoc);
  }

  const writeUrl = useCallback(
    (change: (search: URLSearchParams) => void, mode: 'push' | 'replace') => {
      const search = new URLSearchParams(window.location.search);
      change(search);
      const text = search.toString();
      const target = text ? `${pathname}?${text}` : pathname;
      if (mode === 'push') window.history.pushState(null, '', target);
      else window.history.replaceState(null, '', target);
    },
    [pathname],
  );

  // ── รายการโปรด: แสดงผลทันที แล้วยืนยันกับ Server ─────────────────────────────────────────
  const [, startTransition] = useTransition();
  const [files, setOptimistic] = useOptimistic(
    data.files,
    (state: readonly ExplorerFile[], change: { libraryId: string; favorite: boolean }) =>
      state.map((file) => (file.libraryId === change.libraryId ? { ...file, isFavorite: change.favorite } : file)),
  );
  const toggleFavorite = useCallback(
    (file: ExplorerFile) => {
      const libraryId = file.libraryId;
      if (!libraryId) return;
      const favorite = !file.isFavorite;
      startTransition(async () => {
        setOptimistic({ libraryId, favorite });
        const result = await setLibraryFavoriteAction(libraryId, favorite);
        if (!result.ok) toast.error(result.error.message);
      });
    },
    [setOptimistic],
  );

  // ── ที่ที่เปิดอยู่ ─────────────────────────────────────────────────────────────────────────
  const folders = data.folders;
  /** โฟลเดอร์ที่เปิดอยู่ — null เมื่อไม่ได้เปิดโฟลเดอร์ หรือโฟลเดอร์ใน URL ไม่มีอยู่/ผู้ใช้ไม่มีสิทธิ์เห็น */
  const folderId = scope.kind === 'folder' && folders.some((item) => item.id === scope.id) ? scope.id : null;
  const folder = folderId ? (folders.find((item) => item.id === folderId) ?? null) : null;
  /** ลิงก์อ้างถึงโฟลเดอร์ที่ไม่มี หรือผู้ใช้ไม่มีสิทธิ์เห็น — แสดงเอกสารทั้งหมดแทน พร้อมแจ้งให้ทราบ */
  const folderMissing = scope.kind === 'folder' && folderId === null;
  const viewKind = folderMissing ? 'all' : scope.kind;

  const openFile = openDoc ? (files.find((file) => file.documentId === openDoc) ?? null) : null;
  // ระหว่างจัดเก็บถาวร รายการใหม่จาก Server อาจมาถึงก่อนที่หน้าต่างรายละเอียดจะปิด — ไม่ใช่ “ลิงก์ที่หาเอกสารไม่พบ”
  const docMissing = openDoc !== null && openFile === null && !archiving;

  // ── ค้นหาและตัวกรอง ──────────────────────────────────────────────────────────────────────
  const needle = query.trim().toLowerCase();
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const refining = needle !== '' || activeFilters > 0;
  const semesters = useMemo(
    () =>
      Array.from(new Set(data.files.map((file) => file.semester).filter((value): value is string => !!value))).sort(),
    [data.files],
  );

  const base = useMemo(() => {
    switch (viewKind) {
      case 'recent':
        return [...files].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt)).slice(0, RECENT_LIMIT);
      case 'mine':
        return files.filter((file) => file.isMine);
      case 'favorites':
        return files.filter((file) => file.isFavorite);
      case 'folder': {
        if (!folderId) return files;
        // เปิดโฟลเดอร์ = ไฟล์ในโฟลเดอร์นั้นโดยตรง · ค้นหาหรือกรอง = รวมโฟลเดอร์ย่อยทุกชั้น
        const ids = refining ? subtreeIds(folders, folderId) : new Set([folderId]);
        return files.filter((file) => file.folderId !== null && ids.has(file.folderId));
      }
      default:
        return files;
    }
  }, [files, folders, viewKind, folderId, refining]);
  const visible = useMemo(
    () => base.filter((file) => matchesFilters(file, filters) && matchesQuery(file, needle)),
    [base, filters, needle],
  );

  const subfolders = useMemo(
    () =>
      folderId
        ? folders
            .filter((item) => item.parentId === folderId)
            .map((item) => ({ id: item.id, name: item.name, total: countIn(files, subtreeIds(folders, item.id)) }))
        : [],
    [files, folders, folderId],
  );
  const showSubfolders = subfolders.length > 0 && !refining;

  const counts: QuickCounts = {
    all: files.length,
    recent: Math.min(RECENT_LIMIT, files.length),
    mine: files.filter((file) => file.isMine).length,
    favorites: files.filter((file) => file.isFavorite).length,
  };

  // ── การนำทาง ─────────────────────────────────────────────────────────────────────────────
  const clearRefinements = () => {
    setQuery('');
    setFilters(NO_FILTERS);
  };

  /** ไปยังมุมมองหรือโฟลเดอร์ — เลือกที่ใหม่แล้วเริ่มค้นหา/กรองใหม่เสมอ */
  const go = (next: Scope) => {
    setNavOpen(false);
    clearRefinements();
    if (sameScope(next, scope) && openDoc === null) return;
    setScope(next);
    setOpenDoc(null);
    writeUrl((search) => {
      search.delete('view');
      search.delete('folder');
      search.delete('doc');
      if (next.kind === 'folder') search.set('folder', next.id);
      else if (next.kind !== 'all') search.set('view', next.kind);
    }, 'push');
  };

  const openDocument = useCallback(
    (documentId: string) => {
      setOpenDoc(documentId);
      writeUrl((search) => search.set('doc', documentId), 'replace');
    },
    [writeUrl],
  );
  const closeDocument = useCallback(() => {
    setOpenDoc(null);
    writeUrl((search) => search.delete('doc'), 'replace');
  }, [writeUrl]);

  const openUpload = (target: ExplorerFile | null) =>
    setUpload((current) => ({ key: current.key + 1, open: true, target }));

  /** หลังนำเข้าเอกสารใหม่: ถ้าที่ที่เปิดอยู่ไม่แสดงเอกสารนั้น พาไป “ไฟล์ล่าสุด” เพื่อให้เห็นสิ่งที่เพิ่งจัดเก็บ */
  const handleStored = ({ categoryId }: { count: number; categoryId: string | null }) => {
    if (categoryId === null) return; // เวอร์ชันใหม่: เอกสารเดิมยังเปิดอยู่
    const showsNewDocument =
      viewKind === 'all' || viewKind === 'recent' || viewKind === 'mine' || folder?.categoryId === categoryId;
    if (showsNewDocument) clearRefinements();
    else go({ kind: 'recent' });
  };

  const confirmArchive = async () => {
    const target = archive.target;
    if (!target?.libraryId || target.libraryVersion === null) return;
    setArchiving(true);
    const result = await archiveLibraryFileAction(target.libraryId, target.libraryVersion);
    setArchiving(false);
    if (!result.ok) {
      toast.error(result.error.message);
      return;
    }
    toast.success('จัดเก็บถาวรแล้ว');
    setArchive((current) => ({ ...current, open: false }));
    if (openDoc === target.documentId) closeDocument();
  };

  // ── มุมมองรายการ ─────────────────────────────────────────────────────────────────────────
  const columns = useMemo<DataColumn<ExplorerFile>[]>(
    () => [
      {
        id: 'title',
        header: 'ชื่อเอกสาร',
        sortValue: (row) => row.title,
        cell: (row) => (
          <div className="flex min-w-56 items-center gap-3">
            <FileTypeIcon mimeType={row.mimeType} size="sm" />
            <div className="min-w-0">
              <button
                type="button"
                onClick={() => openDocument(row.documentId)}
                className="text-left font-semibold break-words text-foreground underline-offset-4 hover:text-accent hover:underline"
              >
                {row.title}
              </button>
              <p className="flex flex-wrap items-center gap-x-2.5 text-caption text-muted-foreground">
                <span className="tabular-nums">{row.storedFilename}</span>
                {row.isPinned ? (
                  <span className="inline-flex items-center gap-1">
                    <Pin className="size-3.5" strokeWidth={1.75} aria-hidden />
                    ปักหมุด
                  </span>
                ) : null}
                {row.accessLevel !== 'staff' ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock className="size-3.5" strokeWidth={1.75} aria-hidden />
                    จำกัดผู้เข้าถึง
                  </span>
                ) : null}
              </p>
            </div>
          </div>
        ),
      },
      {
        id: 'category',
        header: 'หมวดหมู่',
        sortValue: (row) => row.categoryName,
        hideBelow: 'md',
        cell: (row) =>
          row.categoryName ? (
            <Badge tone="accent">{row.categoryName}</Badge>
          ) : (
            <span className="text-muted-foreground">
              <span aria-hidden>—</span>
              <span className="sr-only">ไม่มีหมวดหมู่</span>
            </span>
          ),
      },
      {
        id: 'size',
        header: 'ขนาด',
        sortValue: (row) => row.size,
        align: 'right',
        hideBelow: 'lg',
        className: 'whitespace-nowrap text-muted-foreground',
        cell: (row) => formatFileSize(row.size),
      },
      {
        id: 'uploader',
        header: 'ผู้นำเข้า',
        sortValue: (row) => row.uploadedByName,
        hideBelow: 'xl',
        cell: (row) => row.uploadedByName,
      },
      {
        id: 'uploaded',
        header: 'วันที่นำเข้า',
        sortValue: (row) => row.uploadedAt,
        hideBelow: 'sm',
        className: 'whitespace-nowrap text-muted-foreground',
        cell: (row) => formatThaiDateShort(row.uploadedAt),
      },
      {
        id: 'actions',
        header: 'จัดการ',
        align: 'right',
        cell: (row) => (
          <div className="flex items-center justify-end">
            {row.libraryId ? (
              <FavoriteButton title={row.title} favorite={row.isFavorite} onToggle={() => toggleFavorite(row)} />
            ) : null}
            <Tooltip label="ดาวน์โหลด">
              <Button asChild variant="ghost" size="icon-sm">
                <a href={`/api/files/${row.id}`} download aria-label={`ดาวน์โหลด ${row.title}`}>
                  <Download className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                </a>
              </Button>
            </Tooltip>
          </div>
        ),
      },
    ],
    [openDocument, toggleFavorite],
  );

  // ── ข้อความประกอบ ────────────────────────────────────────────────────────────────────────
  const title = folder?.name ?? QUICK_VIEWS.find((view) => view.kind === viewKind)?.label ?? 'เอกสารทั้งหมด';
  const trail = folder
    ? folderAncestors(folders, folder.id)
        .map((id) => folders.find((item) => item.id === id))
        .filter((item): item is FolderNode => item !== undefined)
    : [];
  const summary = refining
    ? `พบ ${visible.length} รายการ${viewKind === 'folder' ? ' ในโฟลเดอร์นี้และโฟลเดอร์ย่อย' : ''}`
    : `${visible.length} ไฟล์${showSubfolders ? ` · ${subfolders.length} โฟลเดอร์ย่อย` : ''}`;
  /** เปลี่ยนเมื่อชุดรายการเปลี่ยน เพื่อให้การแบ่งหน้าเริ่มใหม่ */
  const listKey = [viewKind, folderId ?? '', needle, ...Object.values(filters)].join('|');
  const folderPathOf = (file: ExplorerFile): string[] =>
    file.folderId
      ? [...folderAncestors(folders, file.folderId), file.folderId]
          .map((id) => folders.find((item) => item.id === id)?.name)
          .filter((name): name is string => name !== undefined)
      : [];

  const uploadButton = data.canUpload ? (
    <Button onClick={() => openUpload(null)}>
      <Upload className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
      อัปโหลดเอกสาร
    </Button>
  ) : undefined;

  const emptyState = refining ? (
    <EmptyState
      illustration="empty-search"
      title={needle ? `ไม่พบเอกสารที่ตรงกับ “${query.trim()}”` : 'ไม่มีเอกสารตามตัวกรองที่เลือก'}
      description={
        viewKind === 'all'
          ? 'ลองใช้คำค้นที่สั้นลง หรือล้างตัวกรอง'
          : 'การค้นหานี้ดูเฉพาะที่ที่เปิดอยู่ ลองล้างตัวกรอง หรือค้นหาจาก “เอกสารทั้งหมด”'
      }
      action={
        <Button variant="secondary" onClick={clearRefinements}>
          ล้างการค้นหาและตัวกรอง
        </Button>
      }
    />
  ) : viewKind === 'favorites' ? (
    <EmptyState
      illustration="empty-documents"
      title="ยังไม่มีรายการโปรด"
      description="กดรูปดาวบนเอกสารที่ใช้บ่อย เพื่อเก็บไว้เปิดได้เร็วขึ้น"
      action={
        <Button variant="secondary" onClick={() => go({ kind: 'all' })}>
          ดูเอกสารทั้งหมด
        </Button>
      }
    />
  ) : viewKind === 'mine' ? (
    <EmptyState
      illustration="upload-files"
      title="คุณยังไม่มีไฟล์ในระบบ"
      description={
        data.canUpload
          ? 'เอกสารที่คุณนำเข้าคลัง และไฟล์ที่คุณแนบในระบบงานอื่น จะแสดงที่นี่'
          : 'ไฟล์ที่คุณแนบในระบบงาน เช่น เอกสารประกอบคำร้อง จะแสดงที่นี่'
      }
      action={uploadButton}
    />
  ) : viewKind === 'folder' ? (
    <EmptyState
      compact
      illustration="empty-documents"
      title="โฟลเดอร์นี้ยังไม่มีไฟล์ที่คุณเปิดได้"
      description="ระบบจัดไฟล์เข้าโฟลเดอร์ให้อัตโนมัติเมื่อมีการจัดเก็บ"
    />
  ) : (
    <EmptyState
      illustration="upload-files"
      title="ยังไม่มีเอกสารในคลัง"
      description={
        data.canUpload
          ? 'อัปโหลดแบบฟอร์ม คู่มือ ระเบียบ หรือประกาศ ระบบจัดเข้าโฟลเดอร์ตามหมวดหมู่และตั้งชื่อไฟล์ตามมาตรฐานให้อัตโนมัติ'
          : 'เมื่อเจ้าหน้าที่สำนักงานวิชาการนำเอกสารเข้าคลัง เอกสารที่คุณมีสิทธิ์เปิดจะแสดงที่นี่'
      }
      action={uploadButton}
    />
  );

  const nothingStored = data.files.length === 0 && folders.length === 0;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="คลังเอกสารกลาง"
        description="แบบฟอร์ม คู่มือ ระเบียบ ประกาศ และเอกสารของกลุ่มบริหารวิชาการ ค้นหา เปิดดู และดาวน์โหลดได้ตามสิทธิ์ของคุณ"
        meta={
          data.storage === 'google-drive' ? (
            <Badge>
              <HardDrive strokeWidth={2} aria-hidden />
              ไฟล์จัดเก็บใน Google Drive ของระบบ
            </Badge>
          ) : (
            <Badge tone="warning">
              <HardDrive strokeWidth={2} aria-hidden />
              พื้นที่จัดเก็บสำหรับทดสอบ — ยังไม่ได้เชื่อมต่อ Google Drive
            </Badge>
          )
        }
        actions={uploadButton}
      />

      {folderMissing ? (
        <Notice
          tone="warning"
          title="ไม่พบโฟลเดอร์ที่ลิงก์อ้างถึง"
          action={
            <Button size="sm" variant="secondary" onClick={() => go({ kind: 'all' })}>
              ปิด
            </Button>
          }
        >
          โฟลเดอร์อาจถูกจัดเก็บถาวร หรือคุณไม่มีสิทธิ์เปิด — ด้านล่างคือเอกสารทั้งหมดที่คุณเปิดได้
        </Notice>
      ) : null}
      {docMissing ? (
        <Notice
          tone="warning"
          title="ไม่พบเอกสารที่ลิงก์อ้างถึง"
          action={
            <Button size="sm" variant="secondary" onClick={closeDocument}>
              ปิด
            </Button>
          }
        >
          เอกสารอาจถูกจัดเก็บถาวร หรือคุณไม่มีสิทธิ์เปิด
        </Notice>
      ) : null}

      {nothingStored ? (
        <Card>{emptyState}</Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[17.5rem_minmax(0,1fr)] lg:items-start">
          <aside
            aria-label="มุมมองและโฟลเดอร์"
            className="hidden lg:sticky lg:top-[calc(var(--topbar-height)+1.5rem)] lg:block"
          >
            <Card className="max-h-[calc(100dvh-var(--topbar-height)-3rem)] overflow-y-auto p-3">
              <ExplorerNav scope={scope} counts={counts} folders={folders} onGo={go} />
            </Card>
          </aside>

          <section aria-labelledby="library-view-title" className="flex min-w-0 flex-col gap-4">
            <div className="flex items-center gap-2 lg:hidden">
              <Button variant="secondary" size="sm" onClick={() => setNavOpen(true)}>
                <FolderTreeIcon className="size-4" strokeWidth={1.75} aria-hidden />
                โฟลเดอร์
              </Button>
              <QuickViewPills scope={scope} counts={counts} onGo={go} />
            </div>

            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div className="min-w-0">
                {folder ? (
                  <nav aria-label="ตำแหน่งของโฟลเดอร์">
                    <ol className="flex flex-wrap items-center gap-x-1 text-caption text-muted-foreground">
                      {[{ id: null, name: 'เอกสารทั้งหมด' }, ...trail].map((item) => (
                        <li key={item.id ?? 'all'} className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => go(item.id ? { kind: 'folder', id: item.id } : { kind: 'all' })}
                            className="rounded-md underline-offset-4 hover:text-accent hover:underline"
                          >
                            {item.name}
                          </button>
                          <ChevronRight className="size-3.5" strokeWidth={1.75} aria-hidden />
                        </li>
                      ))}
                    </ol>
                  </nav>
                ) : null}
                <h2 id="library-view-title" className="text-heading font-semibold break-words text-foreground">
                  {title}
                </h2>
                <p className="text-label text-muted-foreground tabular-nums">{summary}</p>
              </div>
              <div className="flex items-center gap-2">
                {folder?.driveUrl ? (
                  <Button asChild variant="secondary" size="sm">
                    <a href={folder.driveUrl} target="_blank" rel="noopener noreferrer">
                      เปิดโฟลเดอร์ใน Google Drive
                      <ArrowUpRight className="size-4" strokeWidth={1.75} aria-hidden />
                      <span className="sr-only">(แท็บใหม่)</span>
                    </a>
                  </Button>
                ) : null}
                <LayoutToggle layout={layout} />
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <div className="flex gap-2">
                <div className="relative min-w-0 flex-1 xl:max-w-md">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-3.5 size-[1.125rem] -translate-y-1/2 text-muted-foreground"
                    strokeWidth={1.75}
                  />
                  <Input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="ค้นหาชื่อเอกสาร ชื่อไฟล์ หรือผู้นำเข้า"
                    aria-label="ค้นหาเอกสารในคลัง"
                    className="pl-10"
                  />
                </div>
                <Button
                  variant="secondary"
                  className="xl:hidden"
                  aria-expanded={filtersOpen}
                  aria-controls="library-filters"
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <SlidersHorizontal className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
                  ตัวกรอง
                  {activeFilters > 0 ? (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-caption font-semibold text-white tabular-nums">
                      {activeFilters}
                      <span className="sr-only"> ตัวกรองที่ใช้อยู่</span>
                    </span>
                  ) : null}
                </Button>
              </div>
              <div
                id="library-filters"
                role="group"
                aria-label="ตัวกรองเอกสาร"
                className={cn('grid-cols-2 gap-2 sm:grid-cols-3 xl:grid xl:grid-cols-5', filtersOpen ? 'grid' : 'hidden')}
              >
                <Select
                  aria-label="กรองตามหมวดหมู่"
                  value={filters.category}
                  onChange={(event) => setFilters({ ...filters, category: event.target.value })}
                >
                  <option value="">ทุกหมวดหมู่</option>
                  {data.categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="กรองตามปีการศึกษา"
                  value={filters.year}
                  onChange={(event) => setFilters({ ...filters, year: event.target.value })}
                >
                  <option value="">ทุกปีการศึกษา</option>
                  {data.academicYears.map((year) => (
                    <option key={year} value={year}>
                      ปีการศึกษา {year}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="กรองตามภาคเรียน"
                  value={filters.semester}
                  onChange={(event) => setFilters({ ...filters, semester: event.target.value })}
                >
                  <option value="">ทุกภาคเรียน</option>
                  {semesters.map((semester) => (
                    <option key={semester} value={semester}>
                      ภาคเรียนที่ {semester}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="กรองตามกลุ่มสาระ"
                  value={filters.department}
                  onChange={(event) => setFilters({ ...filters, department: event.target.value })}
                >
                  <option value="">ทุกกลุ่มสาระ</option>
                  {data.departments.map((department) => (
                    <option key={department.id} value={department.id}>
                      {department.name}
                    </option>
                  ))}
                </Select>
                <Select
                  aria-label="กรองตามชนิดไฟล์"
                  value={filters.kind}
                  onChange={(event) => setFilters({ ...filters, kind: event.target.value as Filters['kind'] })}
                >
                  <option value="">ทุกชนิดไฟล์</option>
                  {FILE_KINDS.map((kind) => (
                    <option key={kind.id} value={kind.id}>
                      {kind.label}
                    </option>
                  ))}
                </Select>
              </div>
              {refining ? (
                <div>
                  <Button variant="ghost" size="sm" onClick={clearRefinements}>
                    <X className="size-4" strokeWidth={1.75} aria-hidden />
                    ล้างการค้นหาและตัวกรอง
                  </Button>
                </div>
              ) : null}
            </div>

            <p className="sr-only" role="status" aria-live="polite">
              {title}: {summary}
            </p>

            {showSubfolders ? (
              <ul aria-label="โฟลเดอร์ย่อย" className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
                {subfolders.map((item) => (
                  <li key={item.id}>
                    <FolderTile name={item.name} total={item.total} onOpen={() => go({ kind: 'folder', id: item.id })} />
                  </li>
                ))}
              </ul>
            ) : null}

            {visible.length === 0 ? (
              showSubfolders ? (
                <p className="text-label text-muted-foreground">
                  ไม่มีไฟล์อยู่ในโฟลเดอร์นี้โดยตรง — เลือกโฟลเดอร์ย่อยด้านบน
                </p>
              ) : (
                <Card>{emptyState}</Card>
              )
            ) : layout === 'grid' ? (
              <FileGrid key={listKey} files={visible} onOpen={openDocument} onToggleFavorite={toggleFavorite} />
            ) : (
              <Card className="overflow-hidden">
                <DataTable
                  key={listKey}
                  columns={columns}
                  rows={visible}
                  getRowId={(row) => row.documentId}
                  caption={`รายการไฟล์: ${title}`}
                  initialSort={{ id: 'uploaded', desc: true }}
                  empty={emptyState}
                />
              </Card>
            )}
          </section>
        </div>
      )}

      <Dialog open={navOpen} onOpenChange={setNavOpen}>
        <SheetContent side="left" title="มุมมองและโฟลเดอร์" className="lg:hidden">
          <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-1">
            <p className="text-subheading font-semibold">คลังเอกสารกลาง</p>
            <DialogClose asChild>
              <Button variant="ghost" size="icon-sm" aria-label="ปิด">
                <X className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
              </Button>
            </DialogClose>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <ExplorerNav scope={scope} counts={counts} folders={folders} onGo={go} />
          </div>
        </SheetContent>
      </Dialog>

      <FileDetailDialog
        file={openFile}
        folderPath={openFile ? folderPathOf(openFile) : []}
        onClose={closeDocument}
        onToggleFavorite={toggleFavorite}
        onUploadVersion={openUpload}
        onArchive={(file) => setArchive({ open: true, target: file })}
        onOpenFolder={(id) => go({ kind: 'folder', id })}
      />

      <UploadDialog
        key={upload.key}
        open={upload.open}
        target={upload.target}
        categories={data.categories}
        departments={data.uploadDepartments}
        departmentRequired={data.uploadDepartmentRequired}
        defaultCategoryId={folder?.categoryId ?? null}
        onClose={() => setUpload((current) => ({ ...current, open: false }))}
        onStored={handleStored}
      />

      <ConfirmationDialog
        open={archive.open}
        onOpenChange={(open) => {
          if (!open) setArchive((current) => ({ ...current, open: false }));
        }}
        title="จัดเก็บถาวรเอกสารนี้"
        description={`“${archive.target?.title ?? ''}” จะไม่แสดงในคลังอีก และผู้อื่นจะเปิดจากลิงก์เดิมไม่ได้`}
        confirmLabel="จัดเก็บถาวร"
        tone="danger"
        loading={archiving}
        onConfirm={() => void confirmArchive()}
      >
        <p className="text-label text-muted-foreground">
          ไฟล์ทุกเวอร์ชันยังอยู่ในพื้นที่จัดเก็บ ระบบไม่ลบไฟล์ ผู้นำเข้าและผู้ดูแลคลังยังเปิดไฟล์ได้ — หากต้องการนำกลับมาแสดงในคลัง
          กรุณาติดต่อผู้ดูแลระบบ
        </p>
      </ConfirmationDialog>
    </div>
  );
}
