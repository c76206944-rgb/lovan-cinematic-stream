import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { Minus, Move, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAccount } from "@/lib/use-account";

type BadgePosition = { x: number; y: number; scale: number };
const DEFAULT_POSITION: BadgePosition = { x: 74, y: 0, scale: 1 };
const BADGE_WIDTH = 26;
const BADGE_HEIGHT = 10;

export function WatermarkShield({
  videoRef,
  titleId,
}: {
  videoRef: RefObject<HTMLVideoElement | null>;
  titleId?: string;
}) {
  const account = useAccount();
  const [position, setPosition] = useState<BadgePosition>(DEFAULT_POSITION);
  const positionRef = useRef(position);
  const [canEdit, setCanEdit] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const drag = useRef<{ pointerId: number; startX: number; startY: number; originX: number; originY: number } | null>(null);

  useEffect(() => { positionRef.current = position; }, [position]);

  useEffect(() => {
    let alive = true;
    if (!account.userId) {
      setCanEdit(false);
      return;
    }
    void supabase.rpc("has_role", { _user_id: account.userId, _role: "super_admin" })
      .then(({ data, error }) => {
        if (alive) setCanEdit(!error && Boolean(data));
      })
      .catch(() => { if (alive) setCanEdit(false); });
    return () => { alive = false; };
  }, [account.userId]);

  useEffect(() => {
    let alive = true;
    setPosition(DEFAULT_POSITION);
    setEditing(false);
    if (!titleId) return;
    void supabase.from("catalog_badge_positions")
      .select("x_percent,y_percent,size_scale")
      .eq("title_id", titleId)
      .maybeSingle()
      .then(({ data }) => {
        if (!alive || !data) return;
        const next = {
          x: Number(data.x_percent),
          y: Number(data.y_percent),
          scale: Number(data.size_scale),
        };
        positionRef.current = next;
        setPosition(next);
      });
    return () => { alive = false; };
  }, [titleId]);

  const save = async (next: BadgePosition) => {
    if (!titleId || !canEdit) return;
    setSaving(true);
    setMessage("");
    const { error } = await supabase.from("catalog_badge_positions").upsert({
      title_id: titleId,
      x_percent: next.x,
      y_percent: next.y,
      size_scale: next.scale,
      updated_at: new Date().toISOString(),
    }, { onConflict: "title_id" });
    setSaving(false);
    setMessage(error ? "Could not save badge position" : "Badge saved");
  };

  const onDragStart = (event: PointerEvent<HTMLDivElement>) => {
    if (!canEdit || !editing) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: positionRef.current.x,
      originY: positionRef.current.y,
    };
  };

  const onDragMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = videoRef.current?.parentElement?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return;
    const width = Math.min(100, BADGE_WIDTH * positionRef.current.scale);
    const height = Math.min(100, BADGE_HEIGHT * positionRef.current.scale);
    const next = {
      ...positionRef.current,
      x: Math.max(0, Math.min(100 - width, active.originX + ((event.clientX - active.startX) / bounds.width) * 100)),
      y: Math.max(0, Math.min(100 - height, active.originY + ((event.clientY - active.startY) / bounds.height) * 100)),
    };
    positionRef.current = next;
    setPosition(next);
  };

  const onDragEnd = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    event.stopPropagation();
    drag.current = null;
    void save(positionRef.current);
  };

  const changeSize = (amount: number) => {
    const scale = Math.max(0.5, Math.min(2.5, Math.round((positionRef.current.scale + amount) * 10) / 10));
    const next = {
      ...positionRef.current,
      scale,
      x: Math.min(positionRef.current.x, 100 - Math.min(100, BADGE_WIDTH * scale)),
      y: Math.min(positionRef.current.y, 100 - Math.min(100, BADGE_HEIGHT * scale)),
    };
    positionRef.current = next;
    setPosition(next);
    void save(next);
  };

  const width = Math.min(100 - position.x, BADGE_WIDTH * position.scale);
  const height = Math.min(100 - position.y, BADGE_HEIGHT * position.scale);

  return (
    <>
      <div
        aria-label={editing && canEdit ? "Drag LOVAN badge to reposition" : "LOVAN watermark"}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        className={`absolute z-20 flex items-center justify-center overflow-hidden bg-black ${editing && canEdit ? "cursor-move touch-none ring-2 ring-primary ring-offset-1 ring-offset-black" : "pointer-events-none"}`}
        style={{
          left: `${position.x}%`,
          top: `${position.y}%`,
          width: `${width}%`,
          height: `${height}%`,
        }}
      >
        <span
          className="whitespace-nowrap font-semibold tracking-[0.2em] text-primary/80"
          style={{ fontSize: `clamp(8px, ${height * 0.45}cqh, 30px)` }}
        >
          LOVAN
        </span>
      </div>

      {canEdit && titleId ? (
        <div className="absolute bottom-2 left-2 z-30 flex items-center gap-1.5 rounded-lg border border-white/20 bg-black/85 p-1.5 text-white shadow-lg">
          {!editing ? (
            <button type="button" onClick={() => { setEditing(true); setMessage("Drag the badge to move it"); }} className="flex items-center gap-1 rounded px-2 py-1.5 text-xs font-medium">
              <Move className="size-3.5" /> Edit badge
            </button>
          ) : (
            <>
              <span className="px-1 text-[10px] text-white/70">SIZE</span>
              <button type="button" aria-label="Decrease badge size" onClick={() => changeSize(-0.1)} disabled={position.scale <= 0.5} className="rounded p-1.5 hover:bg-white/15 disabled:opacity-40">
                <Minus className="size-3.5" />
              </button>
              <span className="min-w-8 text-center text-xs tabular-nums">{Math.round(position.scale * 100)}%</span>
              <button type="button" aria-label="Increase badge size" onClick={() => changeSize(0.1)} disabled={position.scale >= 2.5} className="rounded p-1.5 hover:bg-white/15 disabled:opacity-40">
                <Plus className="size-3.5" />
              </button>
              <button type="button" onClick={() => { setEditing(false); setMessage(""); }} className="rounded bg-primary px-2 py-1.5 text-xs font-semibold text-primary-foreground">
                Done
              </button>
            </>
          )}
          {saving ? <span className="px-1 text-[10px] text-white/70">Saving…</span> : message ? <span className="px-1 text-[10px] text-white/70">{message}</span> : null}
        </div>
      ) : null}
    </>
  );
}
