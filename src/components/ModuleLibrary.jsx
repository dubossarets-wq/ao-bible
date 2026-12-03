// Библиотека модулей: установленные, онлайн-каталог, импорт файлов.
// Модули разложены по видам (переводы, комментарии, словари, карты, параллельные места) и показаны
// строками от края до края окна: короткое и полное название, язык и размер; справа — действие
// (капсула «Скачать» / тихое «Установлен» / прогресс загрузки) и стрелка «подробнее».
import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Download, RefreshCw, Trash2, Star, Check, Ban, Globe, BookOpen, BookText, Link2, ChevronDown, Plus,
  MessageSquareText, Map as MapIcon, Loader2,
  Search,
  Headphones,
} from 'lucide-react';
import BottomSheet from './BottomSheet.jsx';
import LangChips from './LangChips.jsx';
import ModuleImporter from './ModuleImporter.jsx';
import { useApp } from '../App.jsx';
import * as repo from '../core/modules.js';
import { MODULE_TYPES, MODULE_SECTIONS } from '../core/schema.js';
import { isPersistent } from '../core/db.js';
import { ConfirmButton, Empty, Fold, Reveal, fmtSize, useSwipeToggle } from './ui.jsx';
import { t, N_, getLang, locale, fmtNum } from '../core/i18n.js';

export const TYPE_ICON = { bible: BookOpen, commentary: MessageSquareText, dictionary: BookText, maps: MapIcon, crossrefs: Link2, audio: Headphones };

function statsText(m) {
  const s = m.stats;
  if (!s) return null;
  if (m.type === 'bible') return t('{books} кн., {verses} стихов', { books: s.books, verses: fmtNum(s.verses) });
  if (m.type === 'dictionary' || m.type === 'commentary') return t('{n} статей', { n: fmtNum(s.entries) });
  if (m.type === 'maps') return s.places ? t('{n} мест', { n: s.places }) : t('{n} карт', { n: s.maps });
  if (m.type === 'audio') return t('{n} глав', { n: s.chapters });
  return t('ссылки для {n} стихов', { n: fmtNum(s.verses) });
}

function Details({ m }) {
  return (
    <div className="mod-details">
      {m.description && <p className="mod-desc">{m.description}</p>}
      <dl className="mod-facts">
        <dt>{t('Вид')}</dt>
        <dd>{MODULE_TYPES[m.type] ? t(MODULE_TYPES[m.type]) : m.type}{m.dictionaryKind ? ` · ${m.dictionaryKind === 'strongs' ? t('по номерам Стронга') : t('по словам')}` : ''}</dd>
        {statsText(m) && (
          <>
            <dt>{t('Объём')}</dt>
            <dd>
              {statsText(m)}
              {m.size ? ` · ${fmtSize(m.sizeGz || m.size)}` : ''}
            </dd>
          </>
        )}
        {m.language && (
          <>
            <dt>{t('Язык')}</dt>
            <dd>{langName(m.language)}</dd>
          </>
        )}
        {m.online && (
          <>
            <dt>{t('Чтение')}</dt>
            <dd>{t('по сети (API.Bible): главы приходят, когда вы их открываете')}</dd>
          </>
        )}
        {m.version && (
          <>
            <dt>{t('Версия')}</dt>
            <dd>{m.version}</dd>
          </>
        )}
        {m.license && (
          <>
            <dt>{t('Лицензия')}</dt>
            <dd>{m.license}</dd>
          </>
        )}
        {m.author && (
          <>
            <dt>{t('Автор')}</dt>
            <dd>{m.author}</dd>
          </>
        )}
        {m.source && (
          <>
            <dt>{t('Источник')}</dt>
            <dd className="mod-source">{m.source}</dd>
          </>
        )}
      </dl>
    </div>
  );
}

// Одна компактная строка модуля
function ModuleRow({ m, installed, cat, busy, mode, onInstall, open, onToggle, onGo }) {
  const { settings, setSettings, toast } = useApp();
  const isPrimary = installed && settings.primaryModule === installed.id;
  const updatable = installed && cat && !cat.unavailable && cat.version && installed.catalogVersion && cat.version !== installed.catalogVersion;
  const toggleable = installed && installed.type !== 'bible';
  const on = installed?.enabled !== false;
  const toggleOn = (v) => repo.updateModuleMeta(installed.id, { enabled: v });
  const swipe = useSwipeToggle(on, toggleOn);
  const pct = busy ? Math.round((busy.p || 0) * 100) : 0;

  let action;
  if (busy)
    // идёт загрузка: на месте кнопки — кольцо прогресса и проценты
    action = (
      <span className="mod-busy" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} title={busy.label} aria-label={t('Загрузка {pct}%', { pct })}>
        <span className="mod-ring" style={{ '--p': pct }} aria-hidden="true" />
        {pct}%
      </span>
    );
  else if (mode === 'catalog' && m.unavailable)
    action = (
      <span className="row-act muted" title={t('Нет свободной электронной версии')} aria-label={t('Недоступен')}>
        <Ban size={18} />
      </span>
    );
  else if (updatable)
    action = (
      <button className="mod-pill outline" onClick={() => onInstall(cat)} aria-label={t('Обновить {name}', { name: m.name })} title={t('Есть новая версия')}>
        {t('Обновить')}
      </button>
    );
  else if (mode === 'installed' && installed?.type === 'bible' && !installed.features?.helper)
    action = (
      <button
        className={`row-act ${isPrimary ? 'accent' : 'muted'}`}
        onClick={() => !isPrimary && (setSettings({ primaryModule: installed.id }), toast(t('{name} — основной перевод', { name: installed.name })))}
        aria-label={isPrimary ? t('Основной перевод') : t('Сделать {name} основным', { name: m.name })}
        title={isPrimary ? t('Основной перевод') : t('Сделать основным')}
      >
        <Star size={20} fill={isPrimary ? 'currentColor' : 'none'} />
      </button>
    );
  else if (mode === 'installed' && toggleable)
    action = (
      <label className="row-switch" title={on ? t('Включён') : t('Отключён')} {...swipe}>
        <input type="checkbox" checked={on} onChange={(e) => toggleOn(e.target.checked)} aria-label={`${m.name}: ${on ? t('включён') : t('отключён')}`} />
        <span className="switch" aria-hidden="true" />
      </label>
    );
  else if (installed)
    // установлен — тихая подпись с галочкой, без яркого цвета
    action = (
      <span className="mod-state">
        <Check size={14} aria-hidden="true" />
        {m.online ? t('Добавлен') : t('Установлен')}
      </span>
    );
  else if (m.online)
    // перевод по сети (API.Bible): не скачивается — добавляется
    action = (
      <button className="mod-pill" onClick={() => onInstall(cat || m)} aria-label={t('Добавить {name}', { name: m.name })}>
        {t('Добавить')}
      </button>
    );
  else
    action = (
      <button className="mod-pill" onClick={() => onInstall(cat || m)} aria-label={`${t('Скачать {name}', { name: m.name })}${m.sizeGz || m.size ? `, ${fmtSize(m.sizeGz || m.size)}` : ''}`} title={`${t('Скачать')}${m.sizeGz || m.size ? ` · ${fmtSize(m.sizeGz || m.size)}` : ''}`}>
        {t('Скачать')}
      </button>
    );
  // полное название — если оно не повторяет короткое; ниже мелко язык и размер для скачивания
  const title = m.title && m.title !== m.name ? m.title : null;
  // «Новый» — модуль появился в каталоге за последние 7 дней (поле added каталога)
  const addedAt = Date.parse((cat && cat.added) || m.added || '');
  const isNew = addedAt > 0 && Date.now() - addedAt < 7 * 86400000;
  const meta = [m.language && langName(m.language), m.online ? t('по сети') : !installed && (m.sizeGz || m.size) && fmtSize(m.sizeGz || m.size)].filter(Boolean).join(' · ');

  return (
    <li className={`mod-row ${open ? 'open' : ''} ${toggleable && !on ? 'off' : ''} ${m.unavailable ? 'unavailable' : ''}`}>
      <div className="mod-line">
        <button className="mod-main" onClick={onToggle} aria-expanded={open}>
          <span className="mod-texts">
            {/* метка — рядом с названием, но не внутри .mod-name (по точному названию модуль ищут проверки) */}
            <span className="mod-head">
              <span className="mod-name">{m.name}</span>
              {isNew && <span className="mod-new">{t('Новый@@модуль')}</span>}
            </span>
            {title && <span className="mod-full">{title}</span>}
            {meta && <span className="mod-sub">{meta}</span>}
          </span>
        </button>
        {/* «Перейти»: перевод — во второй панели, комментарий и карты — своим окном */}
        {installed && onGo && GO_TYPES.has(installed.type) && !installed.features?.helper && !busy && (
          <button className="mod-pill outline mod-go" onClick={() => onGo(installed)} aria-label={t('Перейти к {name}', { name: m.name })}>
            {t('Перейти')}
          </button>
        )}
        {action}
        <button className="row-chev" onClick={onToggle} aria-label={open ? t('Свернуть') : t('Подробнее')} aria-expanded={open}>
          <ChevronDown size={16} />
        </button>
      </div>
      {/* подробности раскрываются и сворачиваются плавно */}
      <Reveal open={open}>
        <div className="mod-more">
          <Details m={installed ? { ...cat, ...installed } : m} />
          {busy && <div className="progress-label">{busy.label}</div>}
          <div className="row-actions">
            {installed?.type === 'bible' && !installed.features?.helper && !isPrimary && (
              <button className="btn small" onClick={() => (setSettings({ primaryModule: installed.id }), toast(t('{name} — основной перевод', { name: installed.name })))}>
                <Star size={14} /> {t('Сделать основным')}
              </button>
            )}
            {!installed && !m.unavailable && m.online && (
              <button className="btn small primary" disabled={!!busy} onClick={() => onInstall(cat || m)}>
                <Plus size={14} /> {t('Добавить')}
              </button>
            )}
            {!installed && !m.unavailable && !m.online && (
              <button className="btn small primary" disabled={!!busy} onClick={() => onInstall(cat || m)}>
                <Download size={14} /> {t('Скачать')}{m.sizeGz || m.size ? ` · ${fmtSize(m.sizeGz || m.size)}` : ''}
              </button>
            )}
            {installed && cat && !cat.unavailable && !installed.online && (
              <button className="btn small" disabled={!!busy} onClick={() => onInstall(cat)}>
                <RefreshCw size={14} /> {updatable ? t('Обновить') : t('Переустановить')}
              </button>
            )}
            {installed && (
              <ConfirmButton className="btn small" confirmText={t('Удалить')} onConfirm={() => repo.removeModule(installed.id).then(() => toast(t('{name} удалён', { name: installed.name })))}>
                <Trash2 size={14} /> {t('Удалить')}
              </ConfirmButton>
            )}
          </div>
        </div>
      </Reveal>
    </li>
  );
}

// Длинный раздел (сотни переводов каталога) — сначала первые PAGE строк, остальные — кнопкой «Показать ещё»
const PAGE = 60;

// У каких модулей есть «Перейти» (словари, параллельные места, аудио и иллюстрации открываются от стиха)
const GO_TYPES = new Set(['bible', 'commentary', 'maps']);

function Sections({ items, mode, catalog, busy, onInstall, filter, onGo }) {
  const { modules } = useApp();
  const [open, setOpen] = useState(null);
  const [more, setMore] = useState({});
  // переводы по сети (API.Bible) — отдельным разделом сразу после скачиваемых
  const sections = MODULE_SECTIONS.flatMap((x) => (x[0] === 'bible' ? [x, ['online', N_('Переводы по сети')]] : [x]));
  const inGroup = (type) => (m) => (type === 'online' ? m.type === 'bible' && !!m.online : m.type === type && !(type === 'bible' && m.online));
  const groups = sections.map(([type, label]) => [type, label, items.filter(inGroup(type))]).filter(
    ([type, , list]) => (filter === 'all' ? list.length : type === filter || (type === 'online' && filter === 'bible' && list.length))
  );
  if (!groups.length) return <Empty icon={BookOpen} title={t('Модулей нет')}>{mode === 'installed' ? t('Скачайте из каталога или импортируйте JSON-файл.') : t('В каталоге пока нет модулей.')}</Empty>;
  return groups.map(([type, label, list]) => (
    <section key={type} className="nav-group mod-group">
      <h4>
        {t(label)} <span className="tab-n">{list.length}</span>
      </h4>
      {list.length ? (
        <>
        <ul className="mod-list">
          {list.slice(0, more[type] || PAGE).map((m) => {
            const installed = mode === 'installed' ? m : modules.find((x) => x.id === m.id);
            const cat = mode === 'catalog' ? m : catalog?.find((c) => c.id === m.id);
            return (
              <ModuleRow
                key={m.id}
                m={m}
                installed={installed}
                cat={cat}
                busy={busy[m.id]}
                mode={mode}
                onInstall={onInstall}
                onGo={onGo}
                open={open === m.id}
                onToggle={() => setOpen((o) => (o === m.id ? null : m.id))}
              />
            );
          })}
        </ul>
        {list.length > (more[type] || PAGE) && (
          <button className="btn wide mod-more-btn" onClick={() => setMore((x) => ({ ...x, [type]: (x[type] || PAGE) + 200 }))}>
            {t('Показать ещё {n}', { n: Math.min(200, list.length - (more[type] || PAGE)) })}
          </button>
        )}
        </>
      ) : (
        <p className="field-hint">
          {mode === 'installed' ? `${t('Не установлено.')} ` : `${t('В каталоге пока нет.')} `}
          {type === 'commentary' && t('Комментарии (например, Лопухина) можно импортировать из JSON-файла.')}
          {type === 'maps' && t('Карты можно импортировать из JSON-файла.')}
        </p>
      )}
    </section>
  ));
}

// Языки модулей: код → название; порядок показа — русский, затем живые языки по числу говорящих в мире,
// в конце древние языки Писания. Названия — для русского интерфейса; в остальных — название языка от браузера
// (Intl.DisplayNames) на языке интерфейса, а эти — лишь запасной вариант для старых браузеров.
// i18n-ignore-start
export const LANGS = {
  ru: 'Русский',
  en: 'Английский',
  zh: 'Китайский',
  hi: 'Хинди',
  es: 'Испанский',
  ar: 'Арабский',
  fr: 'Французский',
  pt: 'Португальский',
  id: 'Индонезийский',
  de: 'Немецкий',
  ja: 'Японский',
  tr: 'Турецкий',
  sw: 'Суахили',
  vi: 'Вьетнамский',
  tl: 'Тагальский',
  ko: 'Корейский',
  fa: 'Персидский',
  it: 'Итальянский',
  pl: 'Польский',
  uk: 'Украинский',
  ro: 'Румынский',
  nl: 'Нидерландский',
  el: 'Греческий',
  sv: 'Шведский',
  cs: 'Чешский',
  sr: 'Сербский',
  sq: 'Албанский',
  hy: 'Армянский',
  hr: 'Хорватский',
  da: 'Датский',
  nb: 'Норвежский',
  be: 'Белорусский',
  eo: 'Эсперанто',
  he: 'Иврит',
  grc: 'Древнегреческий',
  la: 'Латынь',
  cu: 'Церковнославянский',
  syr: 'Сирийский',
};
// i18n-ignore-end
const ORDER = Object.keys(LANGS);
export const langRank = (code) => (ORDER.includes(code) ? ORDER.indexOf(code) : ORDER.length + (code ? 0 : 1));
// Названия помнятся (язык интерфейса + код): языков в каталоге больше тысячи, а Intl.DisplayNames — дорогой —
// без памяти окно выбора перевода и каталог открывались по секунде (сортировка звала его десятки тысяч раз)
const langNames = new Map();
let displayNames = null; // [язык интерфейса, Intl.DisplayNames]
export const langName = (code) => {
  if (!code) return t('Другие');
  const key = `${getLang()}|${code}`;
  let name = langNames.get(key);
  if (name == null) {
    name = langNameNow(code);
    // запасное название из каталога (ещё не загружен) — не запоминаем, позже придёт настоящее
    if (name !== code.toUpperCase()) langNames.set(key, name);
  }
  return name;
};
function langNameNow(code) {
  // языка нет в списке выше (их сотни в каталоге bible.helloao.org) — название от браузера и в русском интерфейсе
  if (getLang() !== 'ru' || !LANGS[code]) {
    try {
      if (displayNames?.[0] !== getLang()) displayNames = [getLang(), new Intl.DisplayNames([locale()], { type: 'language' })];
      const s = displayNames[1].of(code);
      if (s && s !== code) return s[0].toLocaleUpperCase(locale()) + s.slice(1);
    } catch {
      /* старый браузер — ниже запасной вариант */
    }
  }
  return LANGS[code] || repo.catalogLangNames.get(code) || code.toUpperCase();
}

function LangFilter({ value, onChange, items }) {
  const counts = {};
  items.forEach((m) => (counts[m.language || ''] = (counts[m.language || ''] || 0) + 1));
  // слева направо по числу модулей (больше — левее); при равенстве — прежний порядок
  const codes = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || langRank(a) - langRank(b) || a.localeCompare(b));
  if (codes.length < 2) return null;
  // языков сотни (каталог bible.helloao.org): кнопками — первые по числу модулей, остальные — списком «Ещё языки»
  return <LangChips className="chips filter-chips lang-chips mod-chips" label={t('Язык модулей')} codes={codes} value={value} onChange={onChange} counts={counts} allValue="all" allLabel={t('Все языки')} max={10} />;
}

// Поиск по названию, описанию, автору и языку модуля
// строка для поиска собирается один раз на модуль (и язык интерфейса): каталог — полторы тысячи модулей
const hay = new WeakMap();
const matches = (m, q) => {
  if (!q) return true;
  let h = hay.get(m);
  if (!h || h.lang !== getLang()) hay.set(m, (h = { lang: getLang(), text: [m.name, m.title, m.description, m.author, langName(m.language)].filter(Boolean).join(' ').toLowerCase().replace(/ё/g, 'е') }));
  return h.text.includes(q);
};

function Filter({ value, onChange, counts }) {
  return (
    <div className="chips filter-chips mod-chips" role="group" aria-label={t('Вид модулей')}>
      {[['all', N_('Все')], ...[...MODULE_SECTIONS].sort((a, b) => (counts[b[0]] || 0) - (counts[a[0]] || 0))].map(([k, l]) => (
        <button key={k} className={`chip ${value === k ? 'on' : ''}`} aria-pressed={value === k} onClick={() => onChange(k)}>
          {t(l)}
          {k !== 'all' && counts[k] ? <span className="tab-n"> {counts[k]}</span> : null}
        </button>
      ))}
    </div>
  );
}

// Подстрочник — по имени модуля или по названию
const isInterlinear = (m) => m.id.endsWith('interlinear') || /подстрочн|interlinear/i.test(m.title || '');

export default function ModuleLibrary({ payload, onClose }) {
  const { toast, modules, panes, openSplit, setPaneModule, openSheet } = useApp();
  // «Перейти»: перевод открывается во второй панели (рядом с первой), комментарий — к стиху первой панели, карты — окном
  const go = (m) => {
    onClose();
    if (m.type === 'bible') {
      openSplit();
      setPaneModule(1, m.id);
    } else if (m.type === 'commentary') openSheet('commentary', 0, { ref: panes[0].ref, moduleId: m.id });
    else if (m.type === 'maps') openSheet('maps', 0, {});
  };
  const [tab, setTab] = useState(payload.tab || 'installed');
  const [filter, setFilter] = useState(payload.section || 'all');
  const [catalog, setCatalog] = useState(null);
  const [catErr, setCatErr] = useState(null);
  const [busy, setBusy] = useState({});
  const [sourceUrl, setSourceUrl] = useState(repo.CATALOG_URL);
  const [url, setUrl] = useState('');
  const [persist, setPersist] = useState(true);

  const loadCatalog = (fresh = false) => {
    setCatalog(null);
    setCatErr(null);
    repo.fetchCatalog(sourceUrl, { fresh }).then(setCatalog, (e) => setCatErr(e.message));
  };
  useEffect(loadCatalog, [sourceUrl]);
  useEffect(() => {
    isPersistent().then(setPersist);
  }, []);

  const install = async (c) => {
    setBusy((b) => ({ ...b, [c.id]: { p: 0, label: t('Подготовка…') } }));
    try {
      await repo.installFromCatalog(c, (p, label) => setBusy((b) => ({ ...b, [c.id]: { p, label } })));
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

  const [lang, setLang] = useState('all');
  const [mq, setMq] = useState('');
  // Список фильтруется с отложенным запросом: буквы в поле появляются сразу, каталог догоняет
  const q = useDeferredValue(mq).trim().toLowerCase().replace(/ё/g, 'е');
  // Вид перевода: все, обычные или только подстрочники ('all' / 'plain' / 'il'); выбран вид — в списке только переводы
  const [form, setForm] = useState('all');
  const withForm = filter === 'all' || filter === 'bible';
  useEffect(() => void (!withForm && setForm('all')), [withForm]);
  const all = tab === 'installed' ? modules : catalog || [];
  const base = form === 'all' || !withForm ? all : all.filter((m) => m.type === 'bible' && isInterlinear(m) === (form === 'il'));
  // Сначала русские модули, дальше — в порядке языков (внутри языка — как в каталоге)
  const list = base.filter((m) => (lang === 'all' || (m.language || '') === lang) && matches(m, q)).sort((a, b) => langRank(a.language || '') - langRank(b.language || ''));
  const counts = useMemo(() => Object.fromEntries(MODULE_SECTIONS.map(([type]) => [type, list.filter((m) => m.type === type).length])), [list]);
  const langItems = base.filter((m) => (filter === 'all' || m.type === filter) && matches(m, q));
  // В выбранной категории нет модулей этого языка — фильтр языка снимается сам (иначе пустой экран)
  const langEmpty = lang !== 'all' && !langItems.some((m) => (m.language || '') === lang);
  useEffect(() => void (langEmpty && setLang('all')), [langEmpty]);

  return (
    <BottomSheet title={t('Библиотека модулей')} onClose={onClose} variant="wide">
      {!persist && <p className="warn small">{t('Браузер не даёт сохранять модули — после перезагрузки они пропадут.')}</p>}
      {/* fit: вкладки тянутся по ширине окна, у каждой — ширина по тексту, подписи не обрезаются */}
      <div className="tabs fit" role="tablist" aria-label={t('Разделы библиотеки')}>
        {[
          ['installed', t('Установленные')],
          ['catalog', t('Каталог')],
          ['import', t('Импорт')],
        ].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}
          </button>
        ))}
      </div>
      {tab !== 'import' && (
        <>
          <div className="input-wrap">
            <Search size={18} className="input-icon" />
            <label htmlFor="mod-q" className="sr-only">
              {t('Поиск модулей')}
            </label>
            <input id="mod-q" type="search" value={mq} onChange={(e) => setMq(e.target.value)} placeholder={t('Поиск: Лопухин, Стронг, KJV…')} autoComplete="off" />
          </div>
          <Filter value={filter} onChange={setFilter} counts={counts} />
          {withForm && (
            <div className="chips filter-chips mod-chips" role="group" aria-label={t('Вид перевода')}>
              {[['all', t('Все виды')], ['plain', t('Обычные переводы')], ['il', t('Подстрочники')]].map(([k, l]) => (
                <button key={k} className={`chip ${form === k ? 'on' : ''}`} aria-pressed={form === k} onClick={() => setForm(k)}>
                  {l}
                </button>
              ))}
            </div>
          )}
          {/* Числа у языков — с учётом выбранной категории и строки поиска; языков без модулей не показываем */}
          <LangFilter value={lang} onChange={setLang} items={langItems} />
        </>
      )}
      {tab === 'installed' && <Sections items={list} mode="installed" catalog={catalog} busy={busy} onInstall={install} filter={filter} onGo={go} />}
      {tab === 'catalog' && (
        <>
          {catErr && <p className="error-text">{catErr}</p>}
          {!catalog && !catErr && (
            <div className="loading">
              <Loader2 className="spin" size={20} /> {t('Загружаю каталог…')}
            </div>
          )}
          {catalog && <Sections items={list} mode="catalog" catalog={catalog} busy={busy} onInstall={install} filter={filter} onGo={go} />}
          <Fold title={t('Источник каталога')} id="cat-src">
            <p className="field-hint">
              {sourceUrl === repo.CATALOG_URL ? `${t('Сейчас — встроенный каталог.')} ` : `${t('Сейчас — {url}.', { url: sourceUrl })} `}
              {t('Можно подключить свой каталог aob-catalog: https://…/catalog.json (нужен CORS).')}
            </p>
            <form
              className="ref-form"
              onSubmit={(e) => {
                e.preventDefault();
                setSourceUrl(url.trim() || repo.CATALOG_URL);
              }}
            >
              <label htmlFor="cat-url" className="sr-only">
                {t('Адрес каталога')}
              </label>
              <input id="cat-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/catalog.json" inputMode="url" autoComplete="off" />
              <button className="btn" type="submit">
                {t('Подключить')}
              </button>
            </form>
            <div className="row-actions">
              {sourceUrl !== repo.CATALOG_URL && (
                <button className="btn small" onClick={() => (setUrl(''), setSourceUrl(repo.CATALOG_URL))}>
                  {t('Встроенный каталог')}
                </button>
              )}
              <button className="btn small" onClick={() => loadCatalog(true)}>
                <RefreshCw size={14} /> {t('Обновить список')}
              </button>
            </div>
          </Fold>
        </>
      )}
      {tab === 'import' && <ModuleImporter onDone={() => setTab('installed')} />}
    </BottomSheet>
  );
}
