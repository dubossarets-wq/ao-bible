// Рабочее пространство на компьютере и планшете в альбомной ориентации (≥ 900 × 560, см. core/layout.js).
// Сверху — панель инструментов, слева — книги и главы/стихи, в центре — те же панели чтения, что на телефоне
// (BibleReader), справа — панель изучения: окна «Всё о стихе», комментарии, места, сравнение, заметки, поиск…
// открываются в ней, а не поверх текста. Мобильная читалка этот код не использует (CLAUDE.md).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../App.jsx';
import SplitScreenReader from '../components/SplitScreenReader.jsx';
import { usePersistentState } from '../core/storage.js';
import { getLivePosition } from '../core/livePosition.js';
import { t } from '../core/i18n.js';
import TopBar from './TopBar.jsx';
import BooksPanel from './BooksPanel.jsx';
import ChapterPanel from './ChapterPanel.jsx';
import ContextPanel from './ContextPanel.jsx';
import Resizer from './Resizer.jsx';
import './desktop.css';

// Окна, которые на компьютере открываются в правой панели (остальные — как прежде, окном поверх)
export const DOCK_KINDS = new Set(['guide', 'commentary', 'xrefs', 'compare', 'interlinear', 'note', 'dict', 'concord', 'search', 'bookmarks', 'plans', 'settings']);

export const RIGHT_MIN = 320;
export const RIGHT_MAX = 560;
export const RIGHT_DEF = 380;
// Ширины левых панелей: от и до, по умолчанию (края тянутся мышью)
const BOOKS_W = { min: 180, max: 420, def: 236 };
const CHAPTERS_W = { min: 132, max: 360, def: 178 };
const OVERLAY_BELOW = 1180; // уже — боковые панели выдвигаются поверх текста, а не сдвигают его

function useWidth() {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

// Место и перевод, к которым относятся кнопки изучения: выделенный стих панели изучения или текущее место чтения
export function focusTarget(app) {
  const p = app.panes[0];
  const d = app.dock?.payload;
  const ref = d?.ref || d?.refs?.[0] || getLivePosition(0) || p?.ref;
  return { ref: ref && { book: ref.book, chapter: ref.chapter, verse: ref.verse || 1 }, moduleId: d?.moduleId || p?.moduleId };
}

export default function DesktopShell() {
  const app = useApp();
  const { dock, setDock, navigate, panes } = app;
  const width = useWidth();
  const overlay = width < OVERLAY_BELOW;
  // Что открыто и какой ширины: список книг, главы, правая панель — запоминается
  const [layout, setLayout] = usePersistentState('desk.layout', { books: true, chapters: true, right: RIGHT_DEF });
  const booksW = layout.booksW || BOOKS_W.def;
  const chaptersW = layout.chaptersW || CHAPTERS_W.def;
  // На узком экране левые панели — выдвижные: по умолчанию закрыты, открываются кнопкой
  const [drawer, setDrawer] = useState(false);
  const leftOpen = overlay ? drawer : layout.books;
  const chaptersOpen = overlay ? drawer : layout.chapters;
  const toggleLeft = useCallback(() => (overlay ? setDrawer((v) => !v) : setLayout((l) => ({ ...l, books: !l.books }))), [overlay]);
  const toggleChapters = useCallback(() => setLayout((l) => ({ ...l, chapters: !l.chapters })), []);
  const setRight = useCallback((w) => setLayout((l) => ({ ...l, right: Math.round(Math.max(RIGHT_MIN, Math.min(RIGHT_MAX, w))) })), []);
  const setBooksW = useCallback((w) => setLayout((l) => ({ ...l, booksW: w })), []);
  const setChaptersW = useCallback((w) => setLayout((l) => ({ ...l, chaptersW: w })), []);
  useEffect(() => setDrawer(false), [overlay]);

  // Клавиши: ← → — соседняя глава (когда фокус не в поле ввода и не открыто окно)
  const rootRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const el = document.activeElement;
      if (el && (el.closest('input, textarea, select, [contenteditable="true"], [role="separator"], [role="tablist"], .dk-left, .dk-right, .menu, .dk-pop') || el.isContentEditable)) return;
      if (document.querySelector('.sheet-layer, .selection-bar, .dk-palette')) return;
      const btn = document.querySelector(`.pane-slot.first .chap-nav.${e.key === 'ArrowLeft' ? 'prev' : 'next'}`);
      if (btn) {
        e.preventDefault();
        btn.click();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Проигрыватель (AudioBar, position: fixed) — по центру области текста, а не всего окна:
  // отдаём ему отступы области чтения слева и справа
  const centerRef = useRef(null);
  useEffect(() => {
    const el = centerRef.current;
    const root = document.documentElement;
    if (!el) return;
    const put = () => {
      const r = el.getBoundingClientRect();
      root.style.setProperty('--dk-center-l', `${Math.round(r.left)}px`);
      root.style.setProperty('--dk-center-r', `${Math.round(window.innerWidth - r.right)}px`);
    };
    put();
    const ro = new ResizeObserver(put);
    ro.observe(el);
    window.addEventListener('resize', put);
    root.classList.add('dk-desk');
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', put);
      root.classList.remove('dk-desk');
      root.style.removeProperty('--dk-center-l');
      root.style.removeProperty('--dk-center-r');
    };
  }, []);

  const pane = panes[0];
  const go = (ref, opts) => {
    navigate(0, ref, opts);
    if (overlay) setDrawer(false);
  };

  return (
    <div ref={rootRef} className={`dk-shell${overlay ? ' dk-narrow' : ''}`} style={{ '--dk-right-w': `${layout.right}px`, '--dk-books-w': `${booksW}px`, '--dk-chapters-w': `${chaptersW}px` }}>
      <TopBar leftOpen={leftOpen} toggleLeft={toggleLeft} chaptersOpen={chaptersOpen} toggleChapters={toggleChapters} overlay={overlay} />
      <div className="dk-body">
        {overlay && drawer && <div className="dk-scrim" onClick={() => setDrawer(false)} aria-hidden="true" />}
        {(leftOpen || chaptersOpen) && pane && pane.kind !== 'map' && (
          <div className={`dk-left${overlay ? ' dk-drawer' : ''}`}>
            {leftOpen && (
              <div className="dk-col dk-col-books">
                <BooksPanel pane={pane} go={go} onClose={toggleLeft} keepOpen={overlay} />
                <Resizer label={t('Ширина списка книг')} value={booksW} {...BOOKS_W} onChange={setBooksW} />
              </div>
            )}
            {chaptersOpen && (
              <div className="dk-col dk-col-chapters">
                <ChapterPanel pane={pane} go={go} onClose={overlay ? () => setDrawer(false) : toggleChapters} />
                <Resizer label={t('Ширина панели глав')} value={chaptersW} {...CHAPTERS_W} onChange={setChaptersW} />
              </div>
            )}
          </div>
        )}
        <main ref={centerRef} className="dk-center" aria-label={t('Текст Библии')}>
          <SplitScreenReader />
        </main>
        {dock && <ContextPanel dock={dock} setDock={setDock} width={layout.right} setWidth={setRight} overlay={overlay} />}
      </div>
    </div>
  );
}
