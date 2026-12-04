// Список книг слева: Ветхий и Новый Завет (сворачиваются), внутри — разделы с тонкой полосой своего цвета
// (те же цвета разделов, что в выборе книги на телефоне). Поиск по названию, стрелки ↑ ↓ между книгами,
// текущая книга подсвечена и сама прокручивается в видимую часть. Состав книг — из перевода (канон источника).
// Сверху — выбор перевода (ModuleMenu).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, PanelLeftClose, Search, X } from 'lucide-react';
import { useApp } from '../App.jsx';
import { bookMeta, testamentOf } from '../core/books.js';
import { groupByCategory } from '../core/bookCategories.js';
import { useLivePosition } from '../core/livePosition.js';
import { usePersistentState } from '../core/storage.js';
import { t } from '../core/i18n.js';
import ModuleMenu from './ModuleMenu.jsx';

const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/[\s.]/g, '');

export default function BooksPanel({ pane, go, onClose, keepOpen }) {
  const { bibles } = useApp();
  const module = bibles.find((b) => b.id === pane.moduleId) || bibles[0];
  const ref = useLivePosition(0, pane.ref);
  const [q, setQ] = useState('');
  const [closed, setClosed] = usePersistentState('desk.testaments', {});
  const listRef = useRef(null);

  const sections = useMemo(() => {
    const books = (module?.books || []).filter((b) => {
      if (!q.trim()) return true;
      const k = norm(q);
      const m = bookMeta(b.id);
      return [b.name, m.name, m.short, b.id].some((x) => x && norm(x).includes(k));
    });
    const out = [];
    for (const [id, label] of [['OT', t('Ветхий Завет')], ['NT', t('Новый Завет')]]) {
      const list = books.filter((b) => (testamentOf(b.id) === 'NT' ? 'NT' : 'OT') === id);
      if (list.length) out.push({ id, label, groups: groupByCategory(list) });
    }
    return out;
  }, [module, q]);

  // Текущая книга — в видимую часть списка
  useEffect(() => {
    const el = listRef.current?.querySelector('.dk-book.on');
    el?.scrollIntoView({ block: 'nearest' });
  }, [ref.book, module?.id]);

  const buttons = () => [...(listRef.current?.querySelectorAll('.dk-book') || [])].filter((b) => !b.closest('[inert]'));
  const onListKey = (e) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const all = buttons();
    if (!all.length) return;
    const i = all.indexOf(document.activeElement);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : Math.max(0, Math.min(all.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)));
    all[n].focus();
    e.preventDefault();
  };
  const open = (b) => {
    if (b.id === ref.book && keepOpen) return;
    go({ book: b.id, chapter: 1, verse: 1 }, { flash: false });
  };

  return (
    <nav className="dk-panel dk-books" aria-label={t('Книги Библии')}>
      <ModuleMenu />
      <div className="dk-panel-head">
        <h2 className="dk-panel-title">{t('Книги')}</h2>
        <button className="dk-icon-btn sm" onClick={onClose} aria-label={t('Скрыть список книг')} data-tip={t('Скрыть список книг')}>
          <PanelLeftClose size={17} />
        </button>
      </div>
      <div className="dk-filter">
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('Найти книгу')}
          aria-label={t('Найти книгу')}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              buttons()[0]?.focus();
              e.preventDefault();
            } else if (e.key === 'Enter') {
              const first = sections[0]?.groups[0]?.list[0];
              if (first) open(first);
            } else if (e.key === 'Escape' && q) {
              setQ('');
              e.stopPropagation();
            }
          }}
        />
        {q && (
          <button className="dk-filter-x" onClick={() => setQ('')} aria-label={t('Очистить')}>
            <X size={14} />
          </button>
        )}
      </div>
      <div className="dk-scroll" ref={listRef} onKeyDown={onListKey}>
        {sections.map((s) => {
          const shut = !q && closed[s.id];
          return (
            <section key={s.id} className="dk-testament">
              <button className="dk-testament-head" aria-expanded={!shut} onClick={() => setClosed((c) => ({ ...c, [s.id]: !c[s.id] }))}>
                <ChevronDown size={15} className="dk-chev" aria-hidden="true" />
                <span>{s.label}</span>
                <span className="dk-count">{s.groups.reduce((a, g) => a + g.list.length, 0)}</span>
              </button>
              <div className={`dk-testament-body${shut ? ' shut' : ''}`} inert={shut ? '' : undefined}>
                <div className="dk-testament-inner">
                  {s.groups.map((g) => (
                  <div key={g.id} className="dk-cat" style={{ '--cat': g.color }}>
                    <div className="dk-cat-name">{t(g.name)}</div>
                    <ul role="list">
                      {g.list.map((b) => {
                        const on = b.id === ref.book;
                        const meta = bookMeta(b.id);
                        return (
                          <li key={b.id}>
                            <button className={`dk-book${on ? ' on' : ''}`} aria-current={on ? 'true' : undefined} onClick={() => open(b)} title={`${meta.name} (${meta.short})`}>
                              <span className="dk-book-name">{b.name || meta.name}</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
                </div>
              </div>
            </section>
          );
        })}
        {!sections.length && <p className="dk-empty">{t('Книги «{q}» в этом переводе нет', { q })}</p>}
      </div>
    </nav>
  );
}
