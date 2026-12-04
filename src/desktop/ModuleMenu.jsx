// Выбор перевода над списком книг: поиск по названию и языку (среди установленных и тех, что можно скачать),
// без запроса — недавние в один щелчок; «Все переводы и языки…» — полный выбор (то же окно, что на телефоне).
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check, Library, Search, X } from 'lucide-react';
import { useApp } from '../App.jsx';
import * as repo from '../core/modules.js';
import { usePersistentState } from '../core/storage.js';
import { shortName } from '../core/moduleShort.js';
import { langName } from '../components/ModuleLibrary.jsx';
import { t } from '../core/i18n.js';
import { usePopover } from './TopBar.jsx';

const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
const matches = (m, words) => {
  const hay = norm([shortName(m), m.name, m.title, langName(m.language || 'ru'), m.language || 'ru'].join(' '));
  return words.every((w) => hay.includes(w));
};
const LIMIT = 30;

export default function ModuleMenu() {
  const { panes, bibles, modules, setPaneModule, openSheet, toast } = useApp();
  const pane = panes[0];
  const module = bibles.find((b) => b.id === pane?.moduleId) || bibles[0];
  const [recent, setRecent] = usePersistentState('desk.recentModules', []);
  const pop = usePopover();
  const [q, setQ] = useState('');
  const [catalog, setCatalog] = useState(null);
  const [busy, setBusy] = useState({});
  const input = useRef(null);
  useEffect(() => {
    if (module) setRecent((r) => [module.id, ...r.filter((x) => x !== module.id)].slice(0, 6));
  }, [module?.id]);
  useEffect(() => {
    if (pop.open) setTimeout(() => input.current?.focus(), 0);
    else setQ('');
  }, [pop.open]);
  // каталог (переводы, которых нет на устройстве) — только когда начали искать
  const words = norm(q).split(/\s+/).filter(Boolean);
  const searching = words.length > 0;
  useEffect(() => {
    if (searching && !catalog) repo.fetchCatalog().then(setCatalog, () => setCatalog([]));
  }, [searching]);

  const have = new Set((modules || []).map((m) => m.id));
  const list = searching ? bibles.filter((m) => matches(m, words)) : recent.map((id) => bibles.find((b) => b.id === id)).filter(Boolean);
  const more = searching ? (catalog || []).filter((m) => m.type === 'bible' && !m.unavailable && !m.features?.helper && !have.has(m.id) && matches(m, words)) : [];

  const pick = (m) => {
    setPaneModule(0, m.id);
    pop.setOpen(false);
  };
  const install = async (c) => {
    setBusy((b) => ({ ...b, [c.id]: 0 }));
    try {
      await repo.installFromCatalog(c, (p) => setBusy((b) => ({ ...b, [c.id]: p })));
      toast(c.online ? t('{name} добавлен', { name: c.name }) : t('{name} установлен', { name: c.name }));
    } catch (e) {
      toast(`${c.name}: ${repo.errorText(e)}`, 'error');
    } finally {
      setBusy((b) => {
        const n = { ...b };
        delete n[c.id];
        return n;
      });
    }
  };
  const row = (m) => (
    <>
      <span className="dk-mi-short">{shortName(m)}</span>
      {m.name !== shortName(m) && <span className="dk-mi-name">{m.name}</span>}
    </>
  );
  const short = shortName(module);
  return (
    <div className="dk-pop-wrap dk-module" ref={pop.wrap}>
      <button className="dk-module-btn" aria-haspopup="dialog" aria-expanded={pop.open} onClick={() => pop.setOpen((o) => !o)} aria-label={t('Перевод: {name}. Сменить перевод', { name: module?.name })}>
        <span className="dk-module-short">{short}</span>
        {module?.name && module.name !== short && <span className="dk-module-name">{module.name}</span>}
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      {pop.open && (
        <div className="dk-pop dk-menu dk-menu-module" role="dialog" aria-label={t('Перевод')} onKeyDown={pop.onMenuKey}>
          <div className="dk-filter dk-module-search">
            <Search size={15} aria-hidden="true" />
            <input
              ref={input}
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('Найти перевод')}
              aria-label={t('Найти перевод')}
              spellCheck={false}
              autoComplete="off"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && list[0]) pick(list[0]);
              }}
            />
            {q && (
              <button className="dk-filter-x" onClick={() => (setQ(''), input.current?.focus())} aria-label={t('Очистить')}>
                <X size={14} />
              </button>
            )}
          </div>
          {list.length > 0 && <div className="dk-menu-label">{searching ? t('Установленные') : t('Недавние переводы')}</div>}
          {list.map((m) => (
            <button key={m.id} role="menuitemradio" aria-checked={m.id === module?.id} className="dk-menu-item" title={m.title || m.name} onClick={() => pick(m)}>
              <span className="dk-mi-check">{m.id === module?.id && <Check size={15} />}</span>
              {row(m)}
            </button>
          ))}
          {more.length > 0 && <div className="dk-menu-label">{t('Можно скачать')}</div>}
          {more.slice(0, LIMIT).map((m) => {
            const p = busy[m.id];
            return (
              <button key={m.id} role="menuitem" className="dk-menu-item" title={m.title || m.name} disabled={p != null} onClick={() => install(m)}>
                <span className="dk-mi-check" />
                {row(m)}
                <span className="dk-mi-act">{p != null ? `${Math.round(p * 100)}%` : m.online ? t('Добавить') : t('Скачать')}</span>
              </button>
            );
          })}
          {searching && !catalog && <div className="dk-menu-label">{t('Загружаю каталог…')}</div>}
          {searching && catalog && !list.length && !more.length && <div className="dk-menu-label">{t('Перевод «{q}» не найден', { q: q.trim() })}</div>}
          <div className="dk-menu-sep" role="separator" />
          <button
            role="menuitem"
            className="dk-menu-item"
            onClick={() => {
              pop.setOpen(false);
              openSheet('modules', 0);
            }}
          >
            <span className="dk-mi-check">
              <Library size={15} />
            </span>
            <span className="dk-mi-name">{t('Все переводы и языки…')}</span>
          </button>
        </div>
      )}
    </div>
  );
}
