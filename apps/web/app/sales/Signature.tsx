"use client";
import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import type { Strokes } from "./types";

export function SignatureDrawing({ strokes }: { strokes: Strokes }) {
  return (
    <svg
      viewBox="0 0 700 220"
      preserveAspectRatio="none"
      aria-label="手寫簽名"
      role="img"
    >
      {strokes.map((stroke, i) => (
        <polyline
          key={i}
          points={stroke.map((p) => `${p[0] * 700},${p[1] * 220}`).join(" ")}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
export default function Signature({
  value,
  onChange,
  disabled,
}: {
  value: Strokes;
  onChange: (v: Strokes) => void;
  disabled: boolean;
}) {
  const area = useRef<HTMLDivElement>(null),
    active = useRef<number | null>(null),
    current = useRef<number[][]>([]);
  const [preview, setPreview] = useState<number[][]>([]);
  function point(e: PointerEvent) {
    const r = area.current!.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    ];
  }
  function finish(e: PointerEvent) {
    if (active.current !== e.pointerId) return;
    if (current.current.length >= 2) onChange([...value, current.current]);
    current.current = [];
    active.current = null;
    setPreview([]);
  }
  function cancel(e: PointerEvent) {
    if (active.current !== e.pointerId) return;
    // Rotation, OS gestures or a cancelled Pencil stroke must not become a signature.
    current.current = [];
    active.current = null;
    setPreview([]);
  }
  return (
    <div className="sal-signature-wrap">
      <div className="sal-label-row">
        <strong>本人親筆簽名</strong>
        <div>
          <button
            type="button"
            disabled={disabled || !value.length}
            onClick={() => onChange(value.slice(0, -1))}
          >
            復原
          </button>
          <button
            type="button"
            disabled={disabled || !value.length}
            onClick={() => onChange([])}
          >
            清除
          </button>
        </div>
      </div>
      <div
        ref={area}
        className="sal-signature"
        aria-label="手寫簽名區，可使用手指、觸控筆或滑鼠"
        onPointerDown={(e) => {
          if (disabled || active.current !== null || e.button !== 0) return;
          e.preventDefault();
          e.currentTarget.setPointerCapture(e.pointerId);
          active.current = e.pointerId;
          current.current = [point(e)];
          setPreview(current.current);
        }}
        onPointerMove={(e) => {
          if (active.current !== e.pointerId) return;
          e.preventDefault();
          if (current.current.length < 2000) {
            current.current = [...current.current, point(e)];
            setPreview(current.current);
          }
        }}
        onPointerUp={finish}
        onPointerCancel={cancel}
        onLostPointerCapture={cancel}
      >
        <SignatureDrawing
          strokes={preview.length ? [...value, preview] : value}
        />
        {!value.length && !preview.length && <span>請在此簽名</span>}
        <i />
      </div>
      <small>使用手指、觸控筆或滑鼠簽署 · 簽名將與本次條款、價格一併保存</small>
    </div>
  );
}
