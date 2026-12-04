// Главы и стихи: сетка номеров глав текущей книги, под ней — стихи текущей главы. Числа — из перевода.
// Нажатие на главу открывает её, на стих — прокручивает к нему (с подсветкой). Текущие глава и стих отмечены.
import React, { useEffect, useRef } from 'react';
import { PanelLeftClose } from 'lucide-react';
import { useApp } from '../App.jsx';
import { bookMeta } from '../core/books.js';
import { useLivePosition } from '../core/livePosition.js';
import { t } from '../core/i18n.js';

function Grid({ n, current, label, onPick, kind }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [current, n]);
  const onKey = (e) => {
    const cols = 4;
    const all = [...ref.current.querySelectorAll('button')];
    const i = all.indexOf(document.activeElement);
    if (i < 0) return;
    const d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (!d) return;
    all[Math.max(0, Math.min(all.length - 1, i + d))]?.focus();
    e.preventDefault();
  };
  return (
    <div className={`dk-grid dk-grid-${kind}`} ref={ref} role="group" aria-label={label} onKeyDown={onKey}>
      {Array.from({ length: n }, (_, i) => i + 1).map((k) => (
        <button key={k} className={k === current ? 'on' : ''} aria-current={k === current ? 'true' : undefined} onClick={() => onPick(k)}>
          {k}
        </button>
      ))}
    </div>
  );
}

export default function ChapterPanel({ pane, go, onClose }) {
  const { bibles } = useApp();
  const module = bibles.find((b) => b.id === pane.moduleId) || bibles[0];
  const ref = useLivePosition(0, pane.ref);
  const book = module?.books.find((b) => b.id === ref.book);
  if (!book) return null;
  const name = book.name || bookMeta(book.id).name;
  const verses = book.verses[ref.chapter - 1] || 0;
  return (
    <nav className="dk-panel dk-chapters" aria-label={t('Главы и стихи')}>
      <div className="dk-panel-head">
        <h2 className="dk-panel-title" title={name}>
          {name}
        </h2>
        <button className="dk-icon-btn sm" onClick={onClose} aria-label={t('Скрыть главы и стихи')} data-tip={t('Скрыть главы и стихи')}>
          <PanelLeftClose size={17} />
        </button>
      </div>
      <div className="dk-scroll">
        <h3 className="dk-sub">{t('Главы')}</h3>
        <Grid kind="ch" n={book.verses.length} current={ref.chapter} label={t('Главы книги «{book}»', { book: name })} onPick={(c) => go({ book: book.id, chapter: c, verse: 1 }, { flash: false })} />
        {verses > 0 && (
          <>
            <h3 className="dk-sub">{t('Стихи главы {n}', { n: ref.chapter })}</h3>
            <Grid kind="v" n={verses} current={ref.verse} label={t('Стихи главы {n}', { n: ref.chapter })} onPick={(v) => go({ book: book.id, chapter: ref.chapter, verse: v })} />
          </>
        )}
      </div>
    </nav>
  );
}
