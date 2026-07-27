"use client";

import { MapPin, Trash2 } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { db, type MapNote } from "@/lib/db";
import { MapMarker, MarkerContent, MarkerTooltip, MapPopup } from "@/components/ui/map";
import { Button } from "@/components/ui/button";
import { MARK_COLORS } from "@/lib/mark-colors";
import { useAppStore } from "@/store/app-store";
import { cn } from "@/lib/utils";

/** 预设色选择点 */
export function ColorDots({
  value,
  onChange,
  colors = MARK_COLORS,
}: {
  value: string;
  onChange: (color: string) => void;
  /** 可选色板，缺省为标注共用调色板 */
  colors?: readonly string[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {colors.map((c) => {
        // 黑/白色点在弹窗底色上可能看不见，给一条浅边框
        const isMono = c === "#ffffff" || c === "#000000";
        return (
          <button
            key={c}
            type="button"
            aria-label={`选择颜色 ${c}`}
            onClick={() => onChange(c)}
            className={cn(
              "size-5 cursor-pointer rounded-full border-2 transition-transform hover:scale-110",
              value === c
                ? "border-foreground"
                : isMono
                  ? "border-border"
                  : "border-transparent",
            )}
            style={{ backgroundColor: c }}
          />
        );
      })}
    </div>
  );
}

/** 文字标注专用色板：共用色 + 黑/白（地图标注里黑字白底、白字黑底都常用） */
const TEXT_COLORS: readonly string[] = [...MARK_COLORS, "#000000", "#ffffff"];

/** 文字标注的白色光晕：任何底图上保证可读（与导出端 strokeText 描边对应） */
const TEXT_HALO =
  "0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff, 0 0 3px #fff, 0 1px 2px rgba(0,0,0,0.3)";

export const DEFAULT_TEXT_SIZE = 14;

/** 字体预设：value 为 CSS font-family；undefined = 系统无衬线（跟随主题默认字体） */
const FONT_OPTIONS: { label: string; value: string | null }[] = [
  { label: "默认", value: null },
  { label: "宋体", value: '"Songti SC", "SimSun", serif' },
  { label: "楷体", value: '"Kaiti SC", "KaiTi", "STKaiti", serif' },
  { label: "等宽", value: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace' },
];

/** hex #rrggbb + 不透明度 → rgba() 字符串（文字背景用） */
function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** 地图上的文字标注：常显文字，支持字号/字体/背景色/背景不透明度（与导出端渲染对应） */
function TextLabel({ note }: { note: MapNote }) {
  const bg = note.bgColor
    ? hexToRgba(note.bgColor, note.bgOpacity ?? 1)
    : undefined;

  return (
    <span
      className={cn(
        "font-bold whitespace-nowrap transition-transform hover:scale-110",
        bg && "rounded-md px-1.5 py-0.5",
      )}
      style={{
        color: note.color,
        fontSize: note.fontSize ?? DEFAULT_TEXT_SIZE,
        fontFamily: note.fontFamily ?? undefined,
        textShadow: bg ? undefined : TEXT_HALO,
        backgroundColor: bg,
      }}
    >
      {note.text.trim() || <span className="opacity-50">文字</span>}
    </span>
  );
}

function NoteEditor({ note }: { note: MapNote }) {
  const setEditingNoteId = useAppStore((s) => s.setEditingNoteId);
  const isText = note.kind === "text";
  const fontSize = note.fontSize ?? DEFAULT_TEXT_SIZE;

  return (
    // 弹窗内容区上限：max-w-62(248px) - p-3(24px) = 224px = w-56，不得超过
    <div className={isText ? "w-56" : "w-52"}>
      <textarea
        key={note.id}
        defaultValue={note.text}
        autoFocus
        rows={2}
        placeholder="写点备注…"
        className="w-full resize-none rounded-md border bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onChange={(e) => db.notes.update(note.id, { text: e.target.value })}
      />
      <div className="mt-2 flex items-center justify-between">
        <ColorDots
          value={note.color}
          colors={isText ? TEXT_COLORS : undefined}
          onChange={(color) => db.notes.update(note.id, { color })}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="删除标记"
          onClick={async () => {
            await db.notes.delete(note.id);
            setEditingNoteId(null);
          }}
        >
          <Trash2 className="text-destructive" />
        </Button>
      </div>

      {/* 文字标注的样式设置 */}
      {isText && (
        <div className="mt-2 space-y-2 border-t pt-2">
          {/* 滑块行用 grid 固定列：range 输入框有固有宽度，flex 下收缩不可靠会溢出弹窗 */}
          <label className="grid grid-cols-[3rem_minmax(0,1fr)_2rem] items-center gap-2 text-xs text-muted-foreground">
            <span>字号</span>
            <input
              type="range"
              min={12}
              max={48}
              value={fontSize}
              className="w-full accent-foreground"
              onChange={(e) =>
                db.notes.update(note.id, { fontSize: Number(e.target.value) })
              }
            />
            <span className="text-right tabular-nums">{fontSize}</span>
          </label>
          <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2">
            <span className="text-xs text-muted-foreground">字体</span>
            <div className="flex flex-wrap gap-1">
              {FONT_OPTIONS.map((f) => (
                <button
                  key={f.label}
                  type="button"
                  onClick={() =>
                    db.notes.update(note.id, { fontFamily: f.value })
                  }
                  className={cn(
                    "cursor-pointer rounded border px-1.5 py-0.5 text-xs",
                    (note.fontFamily ?? null) === f.value
                      ? "border-foreground"
                      : "border-transparent bg-muted",
                  )}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-2">
            <span className="text-xs text-muted-foreground">背景</span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                aria-label="无背景"
                onClick={() => db.notes.update(note.id, { bgColor: null })}
                className={cn(
                  "size-5 shrink-0 cursor-pointer rounded-full border-2 bg-background transition-transform hover:scale-110",
                  !note.bgColor ? "border-foreground" : "border-border",
                )}
              />
              <ColorDots
                value={note.bgColor ?? ""}
                colors={TEXT_COLORS}
                onChange={(bgColor) => db.notes.update(note.id, { bgColor })}
              />
            </div>
          </div>
          {note.bgColor && (
            <label className="grid grid-cols-[3rem_minmax(0,1fr)_2rem] items-center gap-2 text-xs text-muted-foreground">
              <span>不透明度</span>
              <input
                type="range"
                min={10}
                max={100}
                value={Math.round((note.bgOpacity ?? 1) * 100)}
                className="w-full accent-foreground"
                onChange={(e) =>
                  db.notes.update(note.id, {
                    bgOpacity: Number(e.target.value) / 100,
                  })
                }
              />
              <span className="text-right tabular-nums">
                {Math.round((note.bgOpacity ?? 1) * 100)}%
              </span>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** 地图上的自由标记点：彩色图钉图标，点击弹出备注编辑 */
export function NoteMarkers() {
  const notes = useLiveQuery(() => db.notes.toArray(), []);
  const editingNoteId = useAppStore((s) => s.editingNoteId);
  const setEditingNoteId = useAppStore((s) => s.setEditingNoteId);

  if (!notes) return null;
  const editing = editingNoteId
    ? notes.find((n) => n.id === editingNoteId)
    : undefined;

  return (
    <>
      {notes.map((note) => {
        const isText = note.kind === "text";
        return (
          <MapMarker
            key={note.id}
            longitude={note.lng}
            latitude={note.lat}
            draggable
            anchor={isText ? "center" : "bottom"}
            onClick={() => setEditingNoteId(note.id)}
            onDragEnd={({ lng, lat }) => db.notes.update(note.id, { lng, lat })}
          >
            <MarkerContent>
              {isText ? (
                <TextLabel note={note} />
              ) : (
                <MapPin
                  className="size-7 drop-shadow-md transition-transform hover:scale-110"
                  style={{ color: note.color }}
                  fill={note.color}
                />
              )}
            </MarkerContent>
            {/* 悬停预览备注：图钉类有文字且未在编辑时显示；文字类已常显无需预览 */}
            {!isText && note.text.trim() && editingNoteId !== note.id && (
              <MarkerTooltip className="max-w-60 break-words whitespace-pre-line">
                {note.text}
              </MarkerTooltip>
            )}
          </MapMarker>
        );
      })}

      {editing && (
        <MapPopup
          longitude={editing.lng}
          latitude={editing.lat}
          closeButton
          closeOnClick={false}
          focusAfterOpen={false}
          onClose={() => setEditingNoteId(null)}
        >
          <NoteEditor note={editing} />
        </MapPopup>
      )}
    </>
  );
}
