// Правая панель изучения. Показывает окно приложения (то же, что на телефоне открывается снизу) встроенным:
// BottomSheet видит DockCtx и рисует себя без затемнения и ручки. Для окон про стих сверху — вкладки,
// которые переключают вид для того же стиха. Ширину меняют перетаскиванием края, клавишами ← → на нём
// или кнопками «уже/шире» — не только жестом (WCAG 2.5.7).
import React, { useRef } from 'react';
import { BookOpenText, MessageSquareText, Link2, Languages, LetterText, NotebookPen } from 'lucide-react';
import { useApp } from '../App.jsx';
import { KINDS } from '../components/SheetHost.jsx';
import { DockCtx, SheetBack } from '../components/BottomSheet.jsx';
import { t, N_ } from '../core/i18n.js';
import { RIGHT_MIN, RIGHT_MAX } from './DesktopShell.jsx';

// Вкладки «про стих»: какой вид и как ему передать стих
export const STUDY = [
  { kind: 'guide', icon: BookOpenText, label: N_('Всё о стихе') },
  { kind: 'commentary', icon: MessageSquareText, label: N_('Комментарии') },
  { kind: 'xrefs', icon: Link2, label: N_('Параллельные места') },
  { kind: 'compare', icon: Languages, label: N_('Сравнение переводов') },
  { kind: 'interlinear', icon: LetterText, label: N_('Подстрочник') },
  { kind: 'note', icon: NotebookPen, label: N_('Заметка') },
];
export const studyPayload = (kind, ref, moduleId) => (kind === 'compare' || kind === 'note' ? { refs: [ref], moduleId } : { ref, moduleId });

function Resizer({ width, setWidth }) {
  const drag = useRef(null);
  return (
    <div
      className="dk-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Ширина панели изучения')}
      aria-valuemin={RIGHT_MIN}
      aria-valuemax={RIGHT_MAX}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={(e) => {
        if (e.button) return;
        drag.current = { x: e.clientX, w: width };
        e.currentTarget.setPointerCapture?.(e.pointerId);
        document.documentElement.classList.add('dk-resizing');
      }}
      onPointerMove={(e) => drag.current && setWidth(drag.current.w + (drag.current.x - e.clientX))}
      onPointerUp={() => {
        drag.current = null;
        document.documentElement.classList.remove('dk-resizing');
      }}
      onPointerCancel={() => {
        drag.current = null;
        document.documentElement.classList.remove('dk-resizing');
      }}
      onDoubleClick={() => setWidth(380)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 24;
        if (e.key === 'ArrowLeft') setWidth(width + step);
        else if (e.key === 'ArrowRight') setWidth(width - step);
        else if (e.key === 'Home') setWidth(RIGHT_MAX);
        else if (e.key === 'End') setWidth(RIGHT_MIN);
        else return;
        e.preventDefault();
      }}
    />
  );
}

export default function ContextPanel({ dock, setDock, width, setWidth, overlay }) {
  const { panes } = useApp();
  const C = KINDS[dock.kind];
  if (!C) return null;
  const study = STUDY.some((s) => s.kind === dock.kind);
  const p = dock.payload || {};
  const ref = p.ref || p.refs?.[0];
  const moduleId = p.moduleId || panes[dock.pane || 0]?.moduleId;
  const onTabKey = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')];
    const i = tabs.indexOf(document.activeElement);
    const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    next?.focus();
    next?.click();
    e.preventDefault();
  };
  return (
    <aside className={`dk-right${overlay ? ' dk-drawer' : ''}`} aria-label={t('Панель изучения')}>
      {!overlay && <Resizer width={width} setWidth={setWidth} />}
      {study && ref && (
        <div className="dk-study">
          <div className="dk-study-tabs" role="tablist" aria-label={t('Что показать о стихе')} onKeyDown={onTabKey}>
            {STUDY.map((s) => {
              const Icon = s.icon;
              const on = s.kind === dock.kind;
              return (
                <button
                  key={s.kind}
                  role="tab"
                  aria-selected={on}
                  tabIndex={on ? 0 : -1}
                  className={`dk-tab${on ? ' on' : ''}`}
                  data-tip={t(s.label)}
                  aria-label={t(s.label)}
                  onClick={() => !on && setDock({ kind: s.kind, pane: dock.pane || 0, payload: studyPayload(s.kind, ref, moduleId), id: Date.now() })}
                >
                  <Icon size={18} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="dk-dock" role={study ? 'tabpanel' : undefined}>
        <DockCtx.Provider value={true}>
          <SheetBack.Provider value={null}>
            {/* закрывается только своё окно: окно закрывается с задержкой (анимация), и если за это время в панели
                открыли другое, его закрывать нельзя */}
            <C key={dock.id} pane={dock.pane || 0} payload={p} sheetId={dock.id} onClose={() => setDock((d) => (d && d.id === dock.id ? null : d))} />
          </SheetBack.Provider>
        </DockCtx.Provider>
      </div>
    </aside>
  );
}
