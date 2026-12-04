// Поиск в верхней панели (Esc или «/», когда закрывать нечего). Понимает ссылки («Ин 3:16», «Пс 22», «John 3:16») — первым
// пунктом переход к месту с текстом стиха; названия книг; слова и фразы — первые совпадения в тексте
// (с подсветкой найденного) и «Все результаты» — полный поиск с фильтрами в правой панели.
// Пока строка пустая — недавние запросы и недавно открытые места. Обычный поиск, без ИИ.
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Search, BookOpen, CornerDownLeft, Clock, History, TextSearch, X } from 'lucide-react';
import { useApp } from '../App.jsx';
import { parseHumanRef, formatRef, bookMeta } from '../core/books.js';
import { search, queryRegex } from '../core/search.js';
import { getVerse } from '../core/modules.js';
import { plainText } from '../core/verseMarkup.js';
import { usePersistentState } from '../core/storage.js';
import { t } from '../core/i18n.js';

const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').replace(/[\s.]/g, '');
export const SEARCH_KBD = 'Esc';
// Что Esc закрывает раньше поиска: окна и диалоги, меню, слово под курсором, выделение стихов, выдвижные панели
const ESC_BUSY = '.sheet-layer, .dk-pop, .menu, [role="menu"], [role="dialog"], .word-pop, .selection-bar, .dk-scrim';

// Найденное выделяем <mark>
function Marked({ text, re }) {
  if (!re) return text;
  const out = [];
  let last = 0;
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(text)) && out.length < 40) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(<mark key={m.index}>{m[0]}</mark>);
    last = m.index + m[0].length;
    if (!m[0].length) re.lastIndex++;
  }
  out.push(text.slice(last));
  return out;
}

// Вокруг первого совпадения — кусок стиха, чтобы найденное было видно и в длинном стихе
function around(text, re) {
  re.lastIndex = 0;
  const m = re.exec(text);
  if (!m || text.length < 140) return text;
  const a = Math.max(0, m.index - 50);
  return (a > 0 ? '…' : '') + text.slice(a, a + 140) + (a + 140 < text.length ? '…' : '');
}

export default function SearchBox() {
  const { panes, bibles, navigate, setDock } = useApp();
  const pane = panes[0];
  const module = bibles.find((b) => b.id === pane?.moduleId) || bibles[0];
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [hits, setHits] = useState(null); // null — ещё ищем; [] — нет
  const [refText, setRefText] = useState(null);
  const [recent, setRecent] = usePersistentState('desk.recentSearch', []);
  const inputRef = useRef(null);
  const boxRef = useRef(null);
  const listId = useId();

  // Esc (и «/») — в поиск, если Esc нечего закрыть: окно, меню, выделение, поле ввода
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key;
      if (k !== 'Escape' && k !== '/') return;
      const el = document.activeElement;
      if (el?.closest?.('input, textarea, select, [contenteditable="true"], .dk-dock-sheet, .dk-pop, [role="dialog"]') || el?.isContentEditable) return;
      if (document.querySelector(ESC_BUSY)) return;
      e.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Нажатие мимо — закрыть список
  useEffect(() => {
    if (!open) return;
    const off = (e) => !boxRef.current?.contains(e.target) && setOpen(false);
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, [open]);

  const query = q.trim();
  const ref = useMemo(() => {
    const r = query ? parseHumanRef(query) : null;
    if (!r || !module) return null;
    const b = module.books.find((x) => x.id === r.book);
    if (!b || r.chapter > b.verses.length) return null;
    return { ...r, verse: Math.min(r.verse, b.verses[r.chapter - 1] || 1) };
  }, [query, module]);
  const books = useMemo(() => {
    if (!query || ref || !module) return [];
    const k = norm(query);
    return module.books.filter((b) => [b.name, bookMeta(b.id).name, bookMeta(b.id).short].some((x) => x && norm(x).startsWith(k))).slice(0, 4);
  }, [query, ref, module]);
  const re = useMemo(() => (query && !ref ? queryRegex(query) : null), [query, ref]);

  // Текст стиха для перехода по ссылке
  useEffect(() => {
    setRefText(null);
    if (!ref || !module) return;
    let live = true;
    getVerse(module.id, ref).then((v) => live && setRefText(v ? plainText(v) : null), () => {});
    return () => void (live = false);
  }, [ref?.book, ref?.chapter, ref?.verse, module?.id]);

  // Первые совпадения в тексте: пауза после ввода, прежний поиск отменяется
  useEffect(() => {
    setHits(null);
    if (!re || query.length < 2 || !module) return;
    const ctrl = new AbortController();
    let live = true; // запрос уже сменился — старые находки не показываем
    const timer = setTimeout(async () => {
      const acc = [];
      try {
        await search({
          moduleId: module.id,
          query,
          signal: ctrl.signal,
          onResult: (batch) => {
            acc.push(...batch);
            if (acc.length >= 6) ctrl.abort();
          },
        });
      } catch {
        /* перевод недоступен */
      }
      if (live) setHits(acc.slice(0, 6));
    }, 180);
    return () => {
      live = false;
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, module?.id, !!re]);

  const remember = (s) => setRecent((r) => [s, ...r.filter((x) => x !== s)].slice(0, 6));
  const done = () => {
    setOpen(false);
    inputRef.current?.blur();
  };
  const goRef = (r) => {
    navigate(0, { book: r.book, chapter: r.chapter, verse: r.verse || 1 });
    done();
  };
  const fullSearch = (s) => {
    remember(s);
    setDock({ kind: 'search', pane: 0, payload: { query: s }, id: Date.now() });
    done();
  };

  // Пункты списка — в одном массиве: по нему ходят стрелки
  const items = [];
  if (!query) {
    for (const s of recent) items.push({ key: `r-${s}`, group: t('Недавние запросы'), icon: Clock, title: s, run: () => setQ(s), fill: true });
    const seen = new Set();
    const hist = (pane?.history || []).slice().reverse();
    for (const r of hist) {
      const k = `${r.book}.${r.chapter}`;
      if (seen.has(k) || seen.size >= 5) continue;
      seen.add(k);
      items.push({ key: `h-${k}`, group: t('Недавно открытые'), icon: History, title: formatRef({ ...r, verse: r.verse || 1 }, { full: true }).replace(/:\d+$/, ''), run: () => goRef({ ...r, verse: 1 }) });
    }
  } else {
    if (ref)
      items.push({
        key: 'ref',
        group: t('Перейти'),
        icon: CornerDownLeft,
        title: formatRef(ref, { full: true }),
        sub: refText,
        run: () => (remember(query), goRef(ref)),
      });
    for (const b of books) items.push({ key: `b-${b.id}`, group: t('Книги'), icon: BookOpen, title: b.name || bookMeta(b.id).name, meta: t('Глав: {n}', { n: b.verses.length }), run: () => (remember(query), goRef({ book: b.id, chapter: 1, verse: 1 })) });
    if (re && hits)
      for (const h of hits)
        items.push({
          key: `t-${h.book}.${h.chapter}.${h.verse}`,
          group: t('В тексте'),
          title: formatRef(h),
          sub: around(h.text, re),
          marked: true,
          run: () => (remember(query), goRef(h)),
        });
    if (re && query.length >= 2) items.push({ key: 'all', group: t('В тексте'), icon: TextSearch, title: t('Все результаты: «{q}»', { q: query }), meta: t('с фильтрами'), run: () => fullSearch(query) });
  }
  const cur = Math.min(active, items.length - 1);
  useEffect(() => setActive(0), [query]);

  const onKey = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!items.length) return;
      setOpen(true);
      setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
      e.preventDefault();
    } else if (e.key === 'Enter') {
      const it = items[cur];
      if (it) it.run();
      else if (query) fullSearch(query);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      if (q) setQ('');
      else done();
    }
  };

  useEffect(() => {
    boxRef.current?.querySelector(`[data-i="${cur}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [cur]);

  let lastGroup = null;
  const showList = open && (items.length > 0 || query);
  return (
    <div className={`dk-search${open ? ' open' : ''}`} ref={boxRef}>
      <Search size={17} className="dk-search-ic" aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && items[cur] ? `${listId}-${cur}` : undefined}
        aria-label={t('Поиск по Библии: место, книга, слово или фраза')}
        placeholder={t('Ин 3:16, книга, слово или фраза')}
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKey}
        spellCheck={false}
        autoComplete="off"
      />
      {q ? (
        <button className="dk-search-x" onClick={() => (setQ(''), inputRef.current?.focus())} aria-label={t('Очистить')}>
          <X size={15} />
        </button>
      ) : (
        <kbd className="dk-kbd" aria-hidden="true">
          {SEARCH_KBD}
        </kbd>
      )}
      {showList && (
        <div className="dk-search-list dk-pop" id={listId} role="listbox" aria-label={t('Результаты поиска')}>
          {items.map((it, i) => {
            const head = it.group !== lastGroup ? it.group : null;
            lastGroup = it.group;
            const Icon = it.icon;
            return (
              <React.Fragment key={it.key}>
                {head && (
                  <div className="dk-search-group" role="presentation">
                    {head}
                  </div>
                )}
                <div
                  id={`${listId}-${i}`}
                  data-i={i}
                  role="option"
                  aria-selected={i === cur}
                  className={`dk-search-item${i === cur ? ' on' : ''}`}
                  onPointerMove={() => i !== cur && setActive(i)}
                  onClick={it.run}
                >
                  {Icon ? <Icon size={16} className="dk-si-ic" aria-hidden="true" /> : <span className="dk-si-ic" aria-hidden="true" />}
                  <span className="dk-si-text">
                    <span className="dk-si-title">{it.title}</span>
                    {it.sub && <span className="dk-si-sub">{it.marked ? <Marked text={it.sub} re={re} /> : it.sub}</span>}
                  </span>
                  {it.meta && <span className="dk-si-meta">{it.meta}</span>}
                </div>
              </React.Fragment>
            );
          })}
          {query && re && hits === null && query.length >= 2 && <div className="dk-search-note">{t('Ищу в тексте…')}</div>}
          {query && re && hits?.length === 0 && !books.length && <div className="dk-search-note">{t('«{q}» в тексте не найдено. Проверьте написание или введите только часть слова.', { q: query })}</div>}
        </div>
      )}
    </div>
  );
}
