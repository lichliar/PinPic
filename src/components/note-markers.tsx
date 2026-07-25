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
}: {
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      {MARK_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`选择颜色 ${c}`}
          onClick={() => onChange(c)}
          className={cn(
            "size-5 cursor-pointer rounded-full border-2 transition-transform hover:scale-110",
            value === c ? "border-foreground" : "border-transparent",
          )}
          style={{ backgroundColor: c }}
        />
      ))}
    </div>
  );
}

function NoteEditor({ note }: { note: MapNote }) {
  const setEditingNoteId = useAppStore((s) => s.setEditingNoteId);

  return (
    <div className="w-52">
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
      {notes.map((note) => (
        <MapMarker
          key={note.id}
          longitude={note.lng}
          latitude={note.lat}
          draggable
          anchor="bottom"
          onClick={() => setEditingNoteId(note.id)}
          onDragEnd={({ lng, lat }) => db.notes.update(note.id, { lng, lat })}
        >
          <MarkerContent>
            <MapPin
              className="size-7 drop-shadow-md transition-transform hover:scale-110"
              style={{ color: note.color }}
              fill={note.color}
            />
          </MarkerContent>
          {/* 悬停预览备注：有文字且未在编辑时显示，点击仍打开编辑器 */}
          {note.text.trim() && editingNoteId !== note.id && (
            <MarkerTooltip className="max-w-60 break-words whitespace-pre-line">
              {note.text}
            </MarkerTooltip>
          )}
        </MapMarker>
      ))}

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
