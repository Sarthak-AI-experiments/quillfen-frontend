"use client";

/** Tiny canvas-based signature pad. Pointer events handle mouse + touch +
 *  pen. `value` is the dataURL (PNG) of the current drawing — empty string
 *  when blank. Use `onChange` to lift the value into the parent form. */
import { useEffect, useRef, useState } from "react";
import { Button } from "antd";

interface Props {
  value: string;
  onChange: (dataUrl: string) => void;
  width?: number;
  height?: number;
  disabled?: boolean;
}

export function SignaturePad({
  value, onChange, width = 480, height = 150, disabled,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastRef = useRef<{ x: number; y: number } | null>(null);
  const [hasDrawn, setHasDrawn] = useState(!!value);

  // Resize for devicePixelRatio so the line looks crisp on retina.
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = width * dpr;
    c.height = height * dpr;
    c.style.width = `${width}px`;
    c.style.height = `${height}px`;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111111";
    // If a value was provided (e.g. parent restoring from state), paint it.
    if (value) {
      const img = new Image();
      img.onload = () => ctx.drawImage(img, 0, 0, width, height);
      img.src = value;
      setHasDrawn(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, height]);

  function pointerPos(e: React.PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  function emit() {
    const c = canvasRef.current;
    if (!c) return;
    onChange(c.toDataURL("image/png"));
  }

  function onDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    lastRef.current = pointerPos(e);
  }

  function onMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || disabled) return;
    const ctx = canvasRef.current?.getContext("2d");
    const last = lastRef.current;
    const cur = pointerPos(e);
    if (!ctx || !last) return;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.stroke();
    lastRef.current = cur;
    setHasDrawn(true);
  }

  function onUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastRef.current = null;
    emit();
  }

  function clear() {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.restore();
    ctx.scale(dpr, dpr);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111111";
    setHasDrawn(false);
    onChange("");
  }

  return (
    <div className="space-y-2">
      <canvas
        ref={canvasRef}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerLeave={onUp}
        onPointerCancel={onUp}
        role="img"
        aria-label={
          hasDrawn
            ? "Signature pad with your drawn signature"
            : "Signature pad — draw your signature with mouse, finger, or stylus"
        }
        className={`rounded-md border border-line bg-surface touch-none ${disabled ? "opacity-60" : "cursor-crosshair"}`}
      />
      <div className="flex items-center justify-between text-xs text-ink-2">
        <span>{hasDrawn ? "Looks good — clear to redo." : "Sign with mouse, finger, or stylus."}</span>
        <Button size="small" onClick={clear} disabled={disabled || !hasDrawn}>Clear</Button>
      </div>
    </div>
  );
}
