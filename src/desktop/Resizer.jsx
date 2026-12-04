// Край панели, которым меняют её ширину: тянуть мышью (или пальцем), стрелки ← → на крае (Shift — шагом крупнее),
// Home / End — самая широкая / самая узкая, двойной щелчок — ширина по умолчанию (WCAG 2.5.7: не только жестом).
// edge="right" — край справа у левой панели (тянем вправо — шире), edge="left" — край слева у правой панели.
import React, { useRef } from 'react';

export default function Resizer({ edge = 'right', label, value, min, max, def, onChange }) {
  const drag = useRef(null);
  const dir = edge === 'right' ? 1 : -1;
  const set = (w) => onChange(Math.round(Math.max(min, Math.min(max, w))));
  const end = () => {
    drag.current = null;
    document.documentElement.classList.remove('dk-resizing');
  };
  return (
    <div
      className={`dk-resize dk-resize-${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        drag.current = { x: e.clientX, w: value };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        document.documentElement.classList.add('dk-resizing');
      }}
      onPointerMove={(e) => drag.current && set(drag.current.w + dir * (e.clientX - drag.current.x))}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => set(def)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16;
        if (e.key === 'ArrowRight') set(value + dir * step);
        else if (e.key === 'ArrowLeft') set(value - dir * step);
        else if (e.key === 'Home') set(max);
        else if (e.key === 'End') set(min);
        else return;
        e.preventDefault();
      }}
    />
  );
}
