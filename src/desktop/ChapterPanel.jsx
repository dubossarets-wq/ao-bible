// Главы: сетка номеров глав текущей книги (число колонок — по ширине панели). Числа — из перевода.
// Нажатие на главу открывает её; текущая отмечена. Название книги сверху — кнопка выбора места вручную
// (то же окно, что на телефоне: книга, глава, стих или ссылка вроде «Нав 13:32»).
import React, { useEffect, useRef } from 'react';
import { PanelLeftClose, ChevronDown } from 'lucide-react';
import { useApp } from '../App.jsx';
import { bookMeta } from '../core/books.js';
import { useLivePosition } from '../core/livePosition.js';
import { t } from '../core/i18n.js';

function Grid({ n, current, label, onPick }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [current, n]);
  const onKey = (e) => {
    const cols = getComputedStyle(ref.current).gridTemplateColumns.split(' ').length || 4;
    const all = [...ref.current.querySelectorAll('button')];
    const i = all.indexOf(document.activeElement);
    if (i < 0) return;
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!d) return;
    all[Math.max(0, Math.min(all.length - 1, i + d))]?.focus();
    e.preventDefault();
  };
  return (
    <div className="dk-grid dk-grid-ch" ref={ref} role="group" aria-label={label} onKeyDown={onKey}>
      {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
        <button key={k} className={k === current ? 'on' : ''} aria-current={k === current ? 'true' : undefined} onClick={() => onPick(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}

export default function ChapterPanel({ pane, go, onClose }) {
  const { bibles, openSheet } = useApp();
  const module = bibles.find((b) => b.id === pane.moduleId) || bibles[0];
  const ref = useLivePosition(0, pane.ref);
  const book = module?.books.find((b) => b.id === ref.book);
  if (!book) return null;
  const name = book.name || bookMeta(book.id).name;
  return (
    <nav className="dk-panel dk-chapters" aria-label={t('Главы')}>
      <div className="dk-panel-head">
        <button className="dk-panel-title dk-place-btn" onClick={() => openSheet('nav', 0)} aria-label={t('{ref}. Выбрать место', { ref: `${name} ${ref.chapter}` })} data-tip={t('Выбрать место')}>
          <span>{name}</span>
          <ChevronDown size={14} aria-hidden="true" />
        </button>
        <button className="dk-icon-btn sm" onClick={onClose} aria-label={t('Скрыть главы')} data-tip={t('Скрыть главы')}>
          <PanelLeftClose size={17} />
        </button>
      </div>
      <div className="dk-scroll">
        <Grid n={book.verses.length} current={ref.chapter} label={t('Главы книги «{book}»', { book: name })} onPick={(c) => go({ book: book.id, chapter: c, verse: 1 }, { flash: false })} />
      </div>
    </nav>
  );
}
