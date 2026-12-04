// Верхняя панель рабочего пространства (по принципу Google Earth: компактно, группами, тонкие разделители,
// значки с подсказками). Группы: Колос · поиск · история · изучение · панели · вид · меню.
// Перевод выбирается над списком книг (ModuleMenu), место — в списке книг, сетке глав и поиске.
import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Bookmark, CalendarCheck, BookOpenText, Languages, Columns2, X, PanelLeft, PanelRight, Type, Grid3x3, MoreVertical } from 'lucide-react';
import { useApp, MAX_PANES } from '../App.jsx';
import { getLivePosition } from '../core/livePosition.js';
import { moreItems, MoreItem } from '../components/moreItems.jsx';
import { t } from '../core/i18n.js';
import SearchBox from './SearchBox.jsx';
import { focusTarget } from './DesktopShell.jsx';
import { studyPayload } from './ContextPanel.jsx';

// Значок-кнопка с подсказкой (подсказка — та же подпись, что читает экранный диктор)
export function IconBtn({ icon: Icon, label, kbd, on, pressed, disabled, onClick, className = '', size = 19, ...rest }) {
  return (
    <button
      className={`dk-icon-btn${on ? ' on' : ''} ${className}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      aria-pressed={pressed}
      data-tip={kbd ? `${label} · ${kbd}` : label}
      {...rest}
    >
      <Icon size={size} aria-hidden="true" />
    </button>
  );
}

// Всплывающее меню: закрывается нажатием мимо и Escape (фокус — обратно на кнопку)
export function usePopover() {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  useEffect(() => {
    if (!open) return;
    const off = (e) => !wrap.current?.contains(e.target) && setOpen(false);
    const esc = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      wrap.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', off);
    window.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', off);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  // стрелки ↑ ↓ по пунктам
  const onMenuKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...e.currentTarget.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')].filter((x) => !x.disabled);
    const i = all.indexOf(document.activeElement);
    all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    e.preventDefault();
  };
  return { open, setOpen, wrap, onMenuKey };
}
export const focusFirst = (el) => el && setTimeout(() => el.querySelector('[role="menuitem"], [role="menuitemradio"]')?.focus(), 0);

function MoreMenu() {
  const app = useApp();
  const { panes, bibles, updates } = app;
  const pop = usePopover();
  const pane = panes[0];
  const module = bibles.find((b) => b.id === pane?.moduleId) || bibles[0];
  return (
    <div className="dk-pop-wrap" ref={pop.wrap}>
      <IconBtn icon={MoreVertical} label={updates.available ? t('Ещё. Доступно обновление') : t('Ещё')} aria-haspopup="menu" aria-expanded={pop.open} onClick={() => pop.setOpen((o) => !o)} on={pop.open} />
      {updates.available && <span className="update-dot dk-dot" aria-hidden="true" />}
      {pop.open && (
        <div className="dk-pop dk-menu dk-menu-right menu" role="menu" ref={focusFirst} onKeyDown={pop.onMenuKey}>
          {moreItems(app, { index: 0, ref: getLivePosition(0) || pane?.ref, module }).map((it) => (
            <MoreItem key={it.key} item={it} onDone={() => pop.setOpen(false)} />
          ))}
        </div>
      )}
    </div>
  );
}

export default function TopBar({ leftOpen, toggleLeft, chaptersOpen, toggleChapters, overlay }) {
  const app = useApp();
  const { panes, go, dock, setDock, closeDock, openSplit, closeSplit } = app;
  const pane = panes[0];
  const count = panes.filter(Boolean).length;
  const split = count > 1;
  // Кнопка правой панели: открыта — закрыть; закрыта — «Всё о стихе» для текущего места
  const toggleDock = (kind, payload) => {
    if (dock?.kind === kind) return closeDock();
    setDock({ kind, pane: 0, payload: payload || {}, id: Date.now() });
  };
  const study = (kind) => {
    const f = focusTarget(app);
    if (dock?.kind === kind) return closeDock();
    if (f.ref) setDock({ kind, pane: 0, payload: studyPayload(kind, f.ref, f.moduleId), id: Date.now() });
  };
  const STUDY_KINDS = ['guide', 'commentary', 'xrefs', 'compare', 'interlinear', 'note'];
  return (
    <header className="dk-top">
      <div className="dk-brand">
        <img src="icons/icon-64.png" alt="" width="28" height="28" />
        <span className="dk-brand-name">Колос</span>
      </div>
      <SearchBox />
      <div className="dk-group" role="group" aria-label={t('История переходов')}>
        <IconBtn icon={ArrowLeft} label={t('Назад')} onClick={() => go(0, -1)} disabled={!pane || pane.hIndex <= 0} />
        <IconBtn icon={ArrowRight} label={t('Вперёд')} onClick={() => go(0, 1)} disabled={!pane || pane.hIndex >= pane.history.length - 1} />
      </div>
      <div className="dk-group" role="group" aria-label={t('Изучение')}>
        <IconBtn icon={BookOpenText} label={t('Всё о стихе')} on={STUDY_KINDS.includes(dock?.kind) && dock.kind !== 'compare'} pressed={STUDY_KINDS.includes(dock?.kind) && dock.kind !== 'compare'} onClick={() => (STUDY_KINDS.includes(dock?.kind) && dock.kind !== 'compare' ? closeDock() : study('guide'))} />
        <IconBtn icon={Languages} label={t('Сравнение переводов')} on={dock?.kind === 'compare'} pressed={dock?.kind === 'compare'} onClick={() => study('compare')} />
        <IconBtn icon={Bookmark} label={t('Закладки и заметки')} on={dock?.kind === 'bookmarks'} pressed={dock?.kind === 'bookmarks'} onClick={() => toggleDock('bookmarks')} />
        <IconBtn icon={CalendarCheck} label={t('Планы чтения')} on={dock?.kind === 'plans'} pressed={dock?.kind === 'plans'} onClick={() => toggleDock('plans')} />
      </div>
      <span className="dk-spacer" />
      <div className="dk-group" role="group" aria-label={t('Панели')}>
        <IconBtn icon={PanelLeft} label={overlay ? t('Книги и главы') : t('Список книг')} on={leftOpen} pressed={leftOpen} onClick={toggleLeft} />
        {!overlay && <IconBtn icon={Grid3x3} label={t('Главы')} on={chaptersOpen} pressed={chaptersOpen} onClick={toggleChapters} size={17} />}
        <IconBtn icon={PanelRight} label={dock ? t('Закрыть панель изучения') : t('Панель изучения')} on={!!dock} pressed={!!dock} onClick={() => (dock ? closeDock() : study('guide'))} />
      </div>
      <div className="dk-group" role="group" aria-label={t('Вид')}>
        <IconBtn
          icon={split ? X : Columns2}
          label={split ? t('Закрыть вторую панель') : t('Разделить экран')}
          onClick={() => (split ? closeSplit(count - 1) : openSplit())}
          disabled={!split && count >= MAX_PANES}
        />
        <IconBtn icon={Type} label={t('Оформление текста')} on={dock?.kind === 'settings'} pressed={dock?.kind === 'settings'} onClick={() => toggleDock('settings')} />
      </div>
      <div className="dk-group dk-group-end">
        <MoreMenu />
      </div>
    </header>
  );
}
