import React, { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { usePersistentState, useEvent, load, save } from './core/storage.js';
import { DEFAULT_SETTINGS, applySettings, resolveTheme, migrateSettings } from './core/settings.js';
import { loadBg } from './core/userBg.js';
import * as repo from './core/modules.js';
import { bookMeta, registerModuleBooks, localizeModuleBooks } from './core/books.js';
import SplitScreenReader from './components/SplitScreenReader.jsx';
import SheetHost from './components/SheetHost.jsx';
import Bootstrap from './components/Bootstrap.jsx';
import WordPopover from './components/WordPopover.jsx';
import AudioBar from './components/AudioBar.jsx';
import TourOverlay from './components/TourOverlay.jsx';
import TabBar from './components/TabBar.jsx';
import { isPhoneLayout, useDesktopLayout } from './core/layout.js';
import DesktopShell, { DOCK_KINDS } from './desktop/DesktopShell.jsx';
import { fitsTranslation, detachFollow, audioState } from './core/audio.js';
import { useSermons } from './core/sermons.js';
import { pendingNews, markNewsSeen } from './core/whatsNew.js';
import { useUpdates, applyUpdate } from './core/updates.js';
import { IS_STAGING } from './core/channel.js';
import { usePlans } from './core/planStore.js';
import { startReminders, scheduleReminders } from './core/reminders.js';
import { updateWidget } from './core/widget.js';
import { NATIVE } from './core/native.js';
import { checkPlayUpdate, installPlayUpdate } from './core/playUpdate.js';
import { Toasts } from './components/ui.jsx';
import { t, useLang } from './core/i18n.js';
import { verseModules } from './core/verseOfDay.js';
import { getLivePosition } from './core/livePosition.js';

const AppCtx = createContext(null);
// Сколько панелей чтения можно открыть рядом (кнопка «+» в шапке последней панели)
export const MAX_PANES = 6;

export const useApp = () => useContext(AppCtx);

// Самое первое открытие — с начала Библии; дальше — с последнего места (панели хранятся в localStorage)
const START_REF = { book: 'Gen', chapter: 1, verse: 1 };
const newPane = (moduleId, ref = START_REF) => ({ moduleId, ref, history: [ref], hIndex: 0, nav: 1, highlight: null, flash: null });

function usePrefersDark() {
  const get = () => {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  };
  const [dark, setDark] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    const on = () => setDark(get());
    mq?.addEventListener?.('change', on);
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => {
      mq?.removeEventListener?.('change', on);
      mo.disconnect();
    };
  }, []);
  return dark;
}

export default function App() {
  const lang = useLang(); // смена языка перерисовывает всё приложение
  const [settings, setSettings] = usePersistentState('settings', DEFAULT_SETTINGS, migrateSettings);
  const fullSettings = useMemo(() => ({ ...DEFAULT_SETTINGS, ...settings, colors: { ...DEFAULT_SETTINGS.colors, ...settings.colors }, menu: { ...DEFAULT_SETTINGS.menu, ...settings.menu } }), [settings]);
  const prefersDark = usePrefersDark();
  const themeName = resolveTheme(fullSettings, prefersDark);
  useEffect(() => applySettings(fullSettings, themeName), [fullSettings, themeName]);
  // Своя картинка под текстом: загружаем из IndexedDB и ставим CSS-переменной
  useEffect(() => {
    const root = document.documentElement;
    let url = null;
    let alive = true;
    if (fullSettings.bgImage)
      loadBg().then((blob) => {
        if (!alive || !blob) return;
        url = URL.createObjectURL(blob);
        root.style.setProperty('--user-bg', `url("${url}")`);
        root.classList.add('has-user-bg');
      });
    return () => {
      alive = false;
      root.classList.remove('has-user-bg');
      root.style.removeProperty('--user-bg');
      if (url) URL.revokeObjectURL(url);
    };
  }, [fullSettings.bgImage]);

  const [modules, setModules] = useState(null);
  // Названия книг в переводах — на языке интерфейса (только для показа; в базе модули не меняются)
  const rawModules = useRef(null);
  useEffect(() => {
    const update = (l) => {
      registerModuleBooks(l);
      rawModules.current = l;
      setModules(l.map(localizeModuleBooks));
    };
    repo.listModules().then(update);
    return repo.subscribe(update);
  }, []);
  useEffect(() => {
    if (rawModules.current) setModules(rawModules.current.map(localizeModuleBooks));
  }, [lang]);
  // Служебные модули (features.helper — подстрочник к Вульгате) читает только окно «Подстрочник», в переводах их нет
  const bibles = useMemo(() => (modules || []).filter((m) => m.type === 'bible' && !m.features?.helper), [modules]);

  const [panes, setPanes] = usePersistentState('panes', () => [newPane(DEFAULT_SETTINGS.primaryModule), null]);
  const [sheet, setSheet] = useState(null);
  // Компьютер/планшет (src/desktop): окна изучения открываются не поверх текста, а в правой панели (dock).
  // На телефоне desk = false — всё как прежде.
  const desk = useDesktopLayout();
  const [dock, setDock] = useState(null);
  // Напоминание о плане (приложение из Google Play): нажатие на уведомление открывает планы;
  // расписание пересобирается при запуске и при каждом изменении планов (отметили день — завтра другой текст)
  useEffect(() => startReminders(() => setSheet({ kind: 'plans', pane: 0, payload: {}, id: Date.now() })), []);
  const [readingPlans] = usePlans();
  // Виджет «Стих дня» (Android): раз в день — стихи на месяц вперёд из перевода на языке приложения
  // (как у карточки «Стих дня»: перевод первой панели, если он на этом языке)
  const widgetModule = verseModules(bibles, panes, settings, lang)[0]?.id || null;
  useEffect(() => {
    if (!widgetModule) return;
    const id = setTimeout(() => updateWidget(widgetModule), 4000);
    return () => clearTimeout(id);
  }, [widgetModule]);
  useEffect(() => {
    const id = setTimeout(scheduleReminders, 1500);
    return () => clearTimeout(id);
  }, [readingPlans]);
  // Кнопка «Назад» телефона (Android) и жест «назад» закрывают открытое окно, а не приложение:
  // пока окно открыто, в истории браузера лежит одна запись; закрыли окно сами — запись убираем
  const sheetOpen = !!sheet;
  const backEntry = useRef(false);
  useEffect(() => {
    if (sheetOpen && !backEntry.current) {
      history.pushState({ aobSheet: 1 }, '');
      backEntry.current = true;
    } else if (!sheetOpen && backEntry.current) {
      backEntry.current = false;
      if (history.state?.aobSheet) history.back();
    }
  }, [sheetOpen]);
  useEffect(() => {
    const onPop = () => {
      if (!backEntry.current) return;
      backEntry.current = false;
      setSheet(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const [popover, setPopover] = useState(null); // выборка словарей над словом
  const [toasts, setToasts] = useState([]);
  const [bookmarks, setBookmarks] = usePersistentState('bookmarks', []);
  // окнам — только исправные закладки (испорченная запись из старой копии не показывается как «undefined»)
  const goodBookmarks = useMemo(() => (Array.isArray(bookmarks) ? bookmarks : []).filter((b) => b && typeof b.book === 'string' && +b.chapter > 0 && +b.verse > 0), [bookmarks]);
  const [favorites, setFavorites] = usePersistentState('favorites', []);
  // Заметки к стихам: { 'Josh.14.15': { text, label, at, updated } } — label хранит выделение («Нав. 14:15–16»)
  const [notes, setNotes] = usePersistentState('notes', {});
  // Цветные выделения { 'Josh.14.15': '2' } и подписи цветов { '2': 'Обетования' }
  const [highlights, setHighlights] = usePersistentState('highlights', {});
  const [hlLabels, setHlLabels] = usePersistentState('highlightLabels', {});
  // Подборки стихов: [{ id, name, at, items: [{ book, chapter, verse, text, at }] }]
  const [collections, setCollections] = usePersistentState('collections', []);

  const updates = useUpdates();

  // Уведомление внизу — одно: новое заменяет предыдущее. Короткое показывается 1,6 с,
  // длинное — чуть дольше, чтобы его успели прочитать (не дольше 3,2 с)
  const toastTimer = useRef(0);
  // С кнопкой действия (opts.action = { label, run }, например «Отменить» после удаления) — висит 5 с
  const toast = useCallback((text, kind = 'info', opts = {}) => {
    const id = Math.random();
    const hide = () => setToasts((t) => t.filter((x) => x.id !== id));
    const action = opts.action ? { label: opts.action.label, run: () => (clearTimeout(toastTimer.current), hide(), opts.action.run()) } : null;
    setToasts([{ id, text, kind, action }]);
    clearTimeout(toastTimer.current);
    const ms = action ? 5000 : Math.min(3200, 1600 + Math.max(0, String(text).length - 40) * 20);
    toastTimer.current = setTimeout(hide, ms);
  }, []);
  // Удалили — уведомление с «Отменить»
  const undoToast = useCallback((text, undo) => toast(text, 'info', { action: { label: t('Отменить'), run: undo } }), [toast]);

  // Автообновление (по умолчанию) и экстренное обновление: переходим на новую версию сразу,
  // но не посреди открытого окна (например, недописанной заметки) — ждём, пока его закроют
  useEffect(() => {
    if (!updates.available || !(updates.auto || updates.forced) || sheet) return;
    if (!updates.forced && audioState().active && audioState().playing) return; // дослушают — обновимся при следующей проверке
    toast(updates.forced ? t('Экстренное обновление…') : t('Обновляюсь до новой версии…'));
    const timer = setTimeout(() => applyUpdate(), 600);
    return () => clearTimeout(timer);
  }, [updates.available, updates.auto, updates.forced, sheet]);

  // О каждой новой версии сообщаем один раз; дальше — только точка на ⋮ (на телефоне — на вкладке «Ещё»)
  useEffect(() => {
    if (!updates.available || !updates.latest || updates.auto || updates.forced) return;
    if (load('notifiedBuild', null) === updates.latest) return;
    save('notifiedBuild', updates.latest);
    toast(isPhoneLayout() ? t('Доступна новая версия — «Ещё» → «Обновить приложение»') : t('Доступна новая версия — меню ⋮ → «Обновить приложение»'));
  }, [updates.available, updates.latest, toast]);
  // Приложение из Google Play: вышла новая версия — одно уведомление на версию, с кнопкой «Обновить»
  useEffect(() => {
    if (!NATIVE) return;
    const id = setTimeout(async () => {
      const r = await checkPlayUpdate();
      if (!r.available || load('playUpdateNotified', null) === r.version) return;
      save('playUpdateNotified', r.version);
      toast(t('Вышла новая версия приложения'), 'info', { action: { label: t('Обновить'), run: installPlayUpdate } });
    }, 6000);
    return () => clearTimeout(id);
  }, [toast]);

  // Один раз доустанавливаем новые базовые модули (например, «Места» для карты) у прежних пользователей
  useEffect(() => {
    if (!modules || !bibles.length) return;
    const done = load('lateStarter', []);
    const todo = repo.lateStarter().filter((id) => !done.includes(id) && !modules.some((m) => m.id === id));
    if (!todo.length) return;
    save('lateStarter', [...done, ...todo]);
    repo
      .fetchCatalog()
      .then(async (cat) => {
        // Модуля ещё нет в каталоге — не отмечаем его, поставим при следующем запуске
        const missing = todo.filter((id) => !cat.some((c) => c.id === id));
        if (missing.length) save('lateStarter', [...done, ...todo.filter((id) => !missing.includes(id))]);
        const study = []; // модули для изучения — одним уведомлением в конце
        for (const id of todo) {
          const entry = cat.find((c) => c.id === id);
          if (!entry) continue;
          await repo.installFromCatalog(entry);
          if (repo.STUDY.includes(entry.id) || entry.id === repo.langDictionary()) {
            study.push(entry.name);
            continue;
          }
          if (entry.id === 'strongs-ru-greek' || repo.ORIGINALS.includes(entry.id) || repo.LEXICONS.includes(entry.id)) continue; // о русском Стронге — одно уведомление на оба модуля; оригиналы ставятся молча
          toast(
            entry.type === 'illustrations'
              ? t('Добавлены иллюстрации к стихам: нажмите на значок картинки в конце стиха')
              : entry.id === 'strongs-ru-hebrew'
                ? t('Добавлен словарь Стронга на русском: нажмите на слово или номер Стронга')
                : t('Установлен «{name}»: нажмите на город в стихе — он покажется на карте', { name: entry.name })
          );
        }
        if (study.length) toast(t('Добавлено для изучения: {names}', { names: study.join(', ') }));
      })
      .catch(() => save('lateStarter', done));
  }, [modules, bibles.length]);

  // Подстрочник Винокурова — один модуль на оба Завета: прежняя копия (только Новый Завет) обновляется сама
  const vinChecked = useRef(false);
  useEffect(() => {
    const have = modules?.find((m) => m.id === 'vin-interlinear');
    if (!have || vinChecked.current) return;
    vinChecked.current = true;
    repo
      .fetchCatalog()
      .then((cat) => {
        const e = cat.find((c) => c.id === have.id);
        if (e && !e.unavailable && e.version && have.catalogVersion && e.version !== have.catalogVersion) return repo.installFromCatalog(e);
      })
      .catch(() => {}); // нет сети — повторим при следующем запуске
  }, [modules]);

  const merging = useRef(false);
  // После обновления — один раз «Что нового» (когда приложение готово и не открыто другое окно)
  const ready0 = modules !== null && bibles.length > 0;
  useEffect(() => {
    if (!ready0) return;
    // Новый человек (первая установка поставила отметку) — приветствие вместо «Что нового»
    if (load('welcomePending', false)) {
      markNewsSeen();
      const t = setTimeout(() => setSheet((s) => s || { kind: 'welcome', pane: 0, payload: {}, id: Date.now() }), 1200);
      return () => clearTimeout(t);
    }
    const items = pendingNews();
    if (!items.length) return;
    const t = setTimeout(() => setSheet((s) => s || { kind: 'news', pane: 0, payload: { items }, id: Date.now() }), 1200);
    return () => clearTimeout(t);
  }, [ready0]);

  // Объединённые модули: вместо частей одного автора («Лопухин 1/2/3») ставим общий модуль, части убираем,
  // выбор «какие комментарии показывать в тексте» переносим на новый id. Нет общего в каталоге — ничего не трогаем.
  useEffect(() => {
    if (!modules || !navigator.onLine) return;
    const old = modules.filter((m) => repo.MERGED[m.id]);
    if (!old.length || merging.current) return;
    merging.current = true;
    repo
      .fetchCatalog()
      .then(async (cat) => {
        for (const target of [...new Set(old.map((m) => repo.MERGED[m.id]))]) {
          const entry = cat.find((c) => c.id === target);
          if (!entry) continue;
          if (!modules.some((m) => m.id === target)) await repo.installFromCatalog(entry);
          const parts = old.filter((m) => repo.MERGED[m.id] === target).map((m) => m.id);
          for (const id of parts) await repo.removeModule(id);
          setSettings((s) => {
            const list = s.inlineCommentaries;
            if (!list || !list.some((id) => parts.includes(id))) return s;
            return { ...s, inlineCommentaries: [...new Set(list.map((id) => repo.MERGED[id] || id))] };
          });
          toast(t('«{name}» теперь одним модулем вместо нескольких частей', { name: entry.name }));
        }
      })
      .catch(() => {})
      .finally(() => (merging.current = false));
  }, [!!modules && modules.map((m) => m.id).join()]);

  // Аудиокниги ставятся вместе с переводом: к каждому установленному переводу — его записи из каталога.
  // Уже установленные обновляются сами, когда в каталоге появилась новая версия.
  // Каждая ставится один раз: если человек её удалил, сама она больше не вернётся.
  const bibleIds = bibles.map((b) => b.id).join();
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    return () => (window.removeEventListener('online', on), window.removeEventListener('offline', on));
  }, []);
  // Память браузера переполнена — предупреждаем: иначе правки молча не сохранились бы
  useEffect(() => {
    const full = () => toast(t('Память заполнена — изменения могут не сохраниться. Сохраните данные: Настройки → «Мои данные».'), 'error');
    window.addEventListener('aob-storage-full', full);
    return () => window.removeEventListener('aob-storage-full', full);
  }, [toast]);
  useEffect(() => {
    if (!modules || !bibleIds || !online) return;
    let alive = true;
    repo
      .fetchCatalog()
      .then(async (cat) => {
        const tried = load('autoAudio', []);
        const todo = cat.filter(
          (e) => e.type === 'audio' && !e.unavailable && !tried.includes(e.id) && !modules.some((m) => m.id === e.id) && bibles.some((b) => fitsTranslation(e.translation, b.id))
        );
        // Уже стоящие аудиокниги и «Места» обновляем сами, без вопросов: они маленькие, а в новой версии — новые главы,
        // точнее разметка, исправленный список мест
        const stale = cat.filter((e) => {
          const m = (e.type === 'audio' || e.id === 'bible-places') && modules.find((x) => x.id === e.id);
          return m && m.origin === 'catalog' && !e.unavailable && (m.catalogVersion !== e.version || (e.size && m.size !== e.size));
        });
        for (const e of stale) {
          if (!alive) return;
          await repo.installFromCatalog(e).catch(() => {});
        }
        const added = [];
        for (const e of todo) {
          if (!alive) return;
          save('autoAudio', [...load('autoAudio', []), e.id]);
          try {
            await repo.installFromCatalog(e);
            added.push(e);
          } catch {
            save('autoAudio', load('autoAudio', []).filter((x) => x !== e.id)); // не вышло — попробуем в следующий раз
          }
        }
        // Одно сообщение на все подключённые записи
        // Записи чтения оригинала (к OSHB и греческому тексту) — для подстрочника, а не аудиокниги: о них молчим
        const books = added.filter((e) => !repo.ORIGINALS.includes(e.translation));
        if (books.length) {
          const names = [...new Set(books.map((e) => bibles.find((b) => fitsTranslation(e.translation, b.id))?.name).filter(Boolean))];
          toast(names.length ? t('Аудиокниги для {names}: нажмите 🎧 внизу', { names: names.join(', ') }) : t('Аудиокниги готовы — нажмите 🎧 внизу'));
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [bibleIds, !!modules, online]);

  // Если модуль панели удалён — переключаем на основной/первый доступный перевод.
  useEffect(() => {
    if (!modules || !bibles.length) return;
    const fallback = bibles.find((b) => b.id === fullSettings.primaryModule)?.id || bibles[0].id;
    setPanes((ps) => {
      let changed = false;
      const next = ps.map((p) => {
        if (!p || p.kind === 'map' || bibles.some((b) => b.id === p.moduleId)) return p;
        changed = true;
        return { ...p, moduleId: fallback, nav: p.nav + 1 };
      });
      return changed ? next : ps;
    });
  }, [modules, bibles, fullSettings.primaryModule, setPanes]);

  const updatePane = useCallback((i, fn) => setPanes((ps) => ps.map((p, j) => (j === i && p ? fn(p) : p))), [setPanes]);

  // Режим «план на день» (pane.plan = { uid, day, at }). Любой переход в другое место выводит из него,
  // а план запоминается в lastPlan — внизу появляется кнопка «Вернуться к плану».
  // planReturn — куда вернуться: { at } — к отрывку с этим номером.
  const leavePlan = (p, planReturn) => (p.plan ? { plan: null, lastPlan: { ...p.plan, at: null, ref: p.ref, ...planReturn } } : {});

  // audio: true — переход за чтецом; любой другой переход в панели, где звучит запись, отцепляет текст от чтеца
  const navigate = useEvent((i, ref, { highlight = null, flash = true, push = true, planReturn = null, audio = false } = {}) => {
    const clean = { book: ref.book, chapter: ref.chapter, verse: ref.verse || 1 };
    if (!audio) detachFollow(i);
    updatePane(i, (p) => {
      const history = p.history.slice(0, p.hIndex + 1);
      history[history.length - 1] = p.ref;
      if (push) history.push(clean);
      else history[history.length - 1] = clean;
      const trimmed = history.slice(-100);
      // Подсветка слова из поиска — только в том стихе, к которому перешли, и ненадолго (см. ChapterView)
      const hl = highlight ? { q: highlight, at: `${clean.book}.${clean.chapter}.${clean.verse}`, t: Date.now() } : null;
      return { ...p, ...leavePlan(p, planReturn), ref: clean, history: trimmed, hIndex: trimmed.length - 1, nav: p.nav + 1, highlight: hl, flash: flash ? `${clean.book}.${clean.chapter}.${clean.verse}.${Date.now()}` : null };
    });
  });
  const clearHighlight = useEvent((i) => updatePane(i, (p) => (p.highlight ? { ...p, highlight: null } : p)));

  // Открыть день плана одной страницей; at — номер отрывка, к которому прокрутить
  const openPlanDay = useEvent((i, uid, day, at = 0) =>
    updatePane(i, (p) => {
      const history = p.plan ? p.history : [...p.history.slice(0, p.hIndex + 1), p.ref].slice(-100);
      return { ...p, history, hIndex: history.length - 1, plan: { uid, day, at, t: Date.now() }, lastPlan: null, nav: p.nav + 1, flash: null, highlight: null };
    })
  );
  const returnToPlan = useEvent((i) =>
    updatePane(i, (p) => (p.lastPlan ? { ...p, plan: { ...p.lastPlan, t: Date.now() }, lastPlan: null, nav: p.nav + 1, flash: null, highlight: null } : p))
  );
  // Выйти из плана: остаёмся на том же месте в обычном чтении
  const exitPlan = useEvent((i) => updatePane(i, (p) => ({ ...p, plan: null, lastPlan: null, nav: p.nav + 1, flash: null, highlight: null })));
  // Место открытия плана уже применено — дальше открываемся на последнем месте чтения
  const settlePlan = useEvent((i) => updatePane(i, (p) => (p.plan ? { ...p, plan: { uid: p.plan.uid, day: p.plan.day } } : p)));
  const dismissPlanReturn = useEvent((i) => updatePane(i, (p) => ({ ...p, lastPlan: null })));

  const reportPosition = useEvent((i, ref) => {
    updatePane(i, (p) => {
      if (p.ref.book === ref.book && p.ref.chapter === ref.chapter && p.ref.verse === ref.verse) return p;
      const history = [...p.history];
      history[p.hIndex] = ref;
      return { ...p, ref, history };
    });
  });

  const go = useEvent((i, dir) => {
    detachFollow(i);
    updatePane(i, (p) => {
      const h = p.hIndex + dir;
      if (h < 0 || h >= p.history.length) return p;
      const history = [...p.history];
      history[p.hIndex] = p.ref;
      return { ...p, ...leavePlan(p), history, hIndex: h, ref: history[h], nav: p.nav + 1, flash: null, highlight: null };
    });
  });

  const setPaneModule = useEvent((i, moduleId) => {
    updatePane(i, (p) => {
      const mod = bibles.find((b) => b.id === moduleId);
      let ref = p.ref;
      if (mod && !mod.books.some((b) => b.id === ref.book)) ref = { book: mod.books[0].id, chapter: 1, verse: 1 };
      return { ...p, moduleId, ref, nav: p.nav + 1, flash: null };
    });
  });

  // Ещё одна панель (до MAX_PANES) — сразу под той, где нажали «+» (after; без него — под последней): перевод и место —
  // как у неё. Панели ниже сдвигаются и остаются там, где их читали (новый nav — панель на этом месте экрана перейдёт
  // к своему стиху). В сохранённом состоянии после закрытия второй панели остаётся [первая, null] — null отбрасываем
  // place — открыть в ней это место (с миганием стиха), без него — то, что сейчас читают в панели after
  const openSplit = useEvent((after, place) =>
    setPanes((ps) => {
      const list = ps.filter(Boolean);
      if (list.length >= MAX_PANES) return ps;
      const i = after == null ? list.length - 1 : Math.min(after, list.length - 1);
      const src = list[i].kind === 'map' ? list[0] : list[i];
      const at = place || getLivePosition(i) || src.ref;
      const top = Math.max(...list.map((p) => p.nav || 0)) + 1;
      const flash = place ? `${at.book}.${at.chapter}.${at.verse}.${Date.now()}` : null;
      const fresh = { ...newPane(src.moduleId, { book: at.book, chapter: at.chapter, verse: at.verse }), flash };
      const out = [];
      list.forEach((p, j) => {
        if (j <= i || p.kind === 'map') out.push(p);
        else {
          const live = getLivePosition(j);
          out.push({ ...p, ref: live ? { ...p.ref, ...live } : p.ref, nav: top + j + 1, flash: null });
        }
        if (j === i) out.push(fresh);
      });
      return out;
    })
  );

  // Карта одного места во второй половине экрана. Если там была панель чтения, она запоминается
  // и возвращается, когда карту закрывают.
  const openPlaceMap = useEvent((place) => {
    const { module, ...rest } = place;
    setPanes((ps) => {
      const under = ps[1]?.kind === 'map' ? ps[1].under : ps[1];
      return [ps[0], { kind: 'map', place: { ...rest, moduleName: module?.name, license: module?.license, author: module?.author }, under: under || null }, ...ps.slice(2).filter(Boolean)];
    });
  });
  const closePlaceMap = useEvent(() => setPanes((ps) => [ps[0], ps[1]?.kind === 'map' ? ps[1].under || null : ps[1], ...ps.slice(2)].filter((p, i) => i === 0 || p)));

  // Закрыть панель, на которой нажали «×»: закрыли первую — вторая остаётся одна, на том месте, где её читали
  // (карта во второй панели закрывается сама, первая остаётся)
  // Панелей больше двух — закрывается та, где нажали «×»; те, что ниже (правее), сдвигаются на её место и остаются
  // там, где их читали (новый nav — панель на этом месте экрана перейдёт к своему стиху)
  const closeSplit = useEvent((index = 1) =>
    setPanes((ps) => {
      const list = ps.filter(Boolean);
      if (list.length < 2) return ps;
      const top = Math.max(...list.map((p) => p.nav || 0)) + 1;
      const out = [];
      list.forEach((p, j) => {
        if (j === index) return;
        if (out.length === j || p.kind === 'map') return void out.push(p);
        const live = getLivePosition(j);
        out.push({ ...p, ref: live ? { ...p.ref, ...live } : p.ref, nav: top + out.length, flash: null });
      });
      // карта не бывает первой панелью: закрыли первую при карте второй — остаётся то, что под картой
      if (out[0]?.kind === 'map') out[0] = out[0].under || { ...newPane(list[0].moduleId, list[0].ref), nav: top };
      return out;
    })
  );

  // Открыть место во второй панели (из первой) или в самой второй панели (из второй).
  const openInOther = useEvent((fromPane, ref) => {
    if (fromPane === 0) {
      if (!panes[1] || panes[1].kind === 'map') {
        setPanes((ps) => [ps[0], { ...newPane(ps[0].moduleId, ref), flash: `${ref.book}.${ref.chapter}.${ref.verse}.${Date.now()}` }]);
      } else navigate(1, ref);
    } else navigate(fromPane, ref);
  });

  // Параллельное место — в новой панели сразу под той, откуда его открыли. Панелей уже MAX_PANES — в панели под ней
  // (если это чтение, а не карта), у нижней — в ней самой (вернуться — «назад»)
  const openBelow = useEvent((fromPane, ref) => {
    const clean = { book: ref.book, chapter: ref.chapter, verse: ref.verse };
    if (panes.filter(Boolean).length < MAX_PANES) return openSplit(fromPane, clean);
    const below = panes[fromPane + 1];
    navigate(below && below.kind !== 'map' ? fromPane + 1 : fromPane, clean);
  });

  // То же место в другом переводе в соседней панели (из первой — во второй, из второй — в первой)
  const openParallel = useEvent((fromPane, ref, moduleId) => {
    const mod = bibles.find((b) => b.id === moduleId);
    if (!mod) return;
    if (!mod.books.some((b) => b.id === ref.book)) {
      toast(t('В переводе {module} нет книги «{book}»', { module: mod.name, book: bookMeta(ref.book).name }), 'error');
      return;
    }
    const clean = { book: ref.book, chapter: ref.chapter, verse: ref.verse };
    const flash = `${clean.book}.${clean.chapter}.${clean.verse}.${Date.now()}`;
    const target = fromPane === 0 ? 1 : 0;
    setPanes((ps) => {
      const next = [...ps];
      const p = ps[target]?.kind === 'map' ? null : ps[target];
      if (!p) next[target] = { ...newPane(moduleId, clean), flash };
      else {
        const history = p.history.slice(0, p.hIndex + 1);
        history[history.length - 1] = p.ref;
        history.push(clean);
        next[target] = { ...p, ...leavePlan(p), moduleId, ref: clean, history, hIndex: history.length - 1, nav: p.nav + 1, flash, highlight: null };
      }
      return next;
    });
  });

  const isBookmarked = (ref) => bookmarks.some((b) => b.book === ref.book && b.chapter === ref.chapter && b.verse === ref.verse);
  const toggleBookmark = useEvent((ref, text) => {
    if (isBookmarked(ref)) {
      setBookmarks((bs) => bs.filter((b) => !(b.book === ref.book && b.chapter === ref.chapter && b.verse === ref.verse)));
      toast(t('Закладка удалена'));
    } else {
      setBookmarks((bs) => [{ book: ref.book, chapter: ref.chapter, verse: ref.verse, text: text || '', at: Date.now() }, ...bs]);
      toast(t('Закладка: {ref}', { ref: `${bookMeta(ref.book).short} ${ref.chapter}:${ref.verse}` }));
    }
  });
  const isFavorite = (ref) => favorites.some((b) => b.book === ref.book && b.chapter === ref.chapter && b.verse === ref.verse);
  const toggleFavorite = useEvent((ref, text) => {
    if (isFavorite(ref)) {
      setFavorites((fs) => fs.filter((b) => !(b.book === ref.book && b.chapter === ref.chapter && b.verse === ref.verse)));
      toast(t('Убрано из любимых стихов'));
    } else {
      setFavorites((fs) => [{ ...ref, text, at: Date.now() }, ...fs]);
      toast(t('♥ Добавлено в любимые стихи'));
    }
  });

  // Любимая часть стиха: слова from..to (номера слов в стихе); заменяет прежнюю отметку этого стиха
  const addFavoritePart = useEvent((ref, text, from, to) => {
    setFavorites((fs) => [{ book: ref.book, chapter: ref.chapter, verse: ref.verse, text, part: { from, to }, at: Date.now() }, ...fs.filter((b) => !(b.book === ref.book && b.chapter === ref.chapter && b.verse === ref.verse))]);
    toast(t('♥ Часть стиха — в любимых'));
  });
  // «Книга.глава» → { стих: [from, to] } — какие слова подчеркнуть как любимую часть
  const favParts = useMemo(() => {
    const m = new Map();
    for (const f of favorites)
      if (f.part) {
        const k = `${f.book}.${f.chapter}`;
        m.set(k, { ...m.get(k), [f.verse]: [f.part.from, f.part.to] });
      }
    return m;
  }, [favorites]);

  const noteKey = (ref) => `${ref.book}.${ref.chapter}.${ref.verse}`;
  const setNote = useEvent((ref, text, label) => {
    const key = noteKey(ref);
    setNotes((ns) => {
      const next = { ...ns };
      if (!text.trim()) delete next[key];
      else next[key] = { text, label: label || '', at: ns[key]?.at || Date.now(), updated: Date.now() };
      return next;
    });
  });

  const sermons = useSermons();
  // Отметки в тексте: «Книга.глава» → { стих: 'fbnsc' } (f — любимый стих, b — закладка, n — заметка, s — в проповеди, c — в подборке)
  const marks = useMemo(() => {
    const m = new Map();
    const add = (book, c, v, flag) => {
      const k = `${book}.${c}`;
      const row = m.get(k) || {};
      row[v] = (row[v] || '') + flag;
      m.set(k, row);
    };
    favorites.forEach((r) => add(r.book, r.chapter, r.verse, r.part ? 'p' : 'f')); // p — любимая только часть стиха
    bookmarks.forEach((r) => add(r.book, r.chapter, r.verse, 'b'));
    Object.keys(notes).forEach((k) => {
      const [b, c, v] = k.split('.');
      add(b, +c, +v, 'n');
    });
    for (const s of sermons)
      for (const b of s.blocks)
        if (b.type === 'verse') for (let v = b.verse; v <= (b.to || b.verse); v++) if (!m.get(`${b.book}.${b.chapter}`)?.[v]?.includes('s')) add(b.book, b.chapter, v, 's');
    for (const col of collections)
      for (const r of col.items || []) if (!m.get(`${r.book}.${r.chapter}`)?.[r.verse]?.includes('c')) add(r.book, r.chapter, r.verse, 'c');
    Object.entries(highlights).forEach(([k, color]) => {
      const [b, c, v] = k.split('.');
      add(b, +c, +v, color); // цифра — цвет выделения
    });
    return m;
  }, [favorites, bookmarks, notes, highlights, sermons, collections]);

  const setHighlight = useEvent((refs, color) => {
    setHighlights((h) => {
      const next = { ...h };
      for (const r of refs) {
        const k = `${r.book}.${r.chapter}.${r.verse}`;
        if (color) next[k] = color;
        else delete next[k];
      }
      return next;
    });
  });

  const addToCollection = useEvent((collectionId, items, newName) => {
    setCollections((cs) => {
      let list = cs;
      let id = collectionId;
      if (!id) {
        id = Date.now().toString(36);
        list = [{ id, name: newName || t('Подборка'), at: Date.now(), items: [] }, ...cs];
      }
      return list.map((c) => {
        if (c.id !== id) return c;
        const have = new Set(c.items.map((x) => `${x.book}.${x.chapter}.${x.verse}`));
        const add = items.filter((x) => !have.has(`${x.book}.${x.chapter}.${x.verse}`)).map((x) => ({ ...x, at: Date.now() }));
        return { ...c, items: [...c.items, ...add] };
      });
    });
  });

  const ctx = {
    settings: fullSettings,
    setSettings: (patch) => setSettings((s) => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) })),
    resetSettings: () => setSettings({ ...DEFAULT_SETTINGS, primaryModule: fullSettings.primaryModule }),
    themeName,
    modules: modules || [],
    bibles,
    panes,
    navigate,
    clearHighlight,
    openPlanDay,
    returnToPlan,
    exitPlan,
    dismissPlanReturn,
    settlePlan,
    reportPosition,
    go,
    setPaneModule,
    openSplit,
    openBelow,
    closeSplit,
    openInOther,
    openParallel,
    openPlaceMap,
    closePlaceMap,
    sheet,
    openSheet: (kind, pane = 0, payload = {}) =>
      desk && DOCK_KINDS.has(kind) && !payload?.backTo && !payload?.returnTo ? setDock({ kind, pane, payload, id: Date.now() }) : setSheet({ kind, pane, payload, id: Date.now() }),
    desk,
    dock,
    setDock,
    closeDock: () => setDock(null),
    updates,
    popover,
    openPopover: (p) => setPopover({ ...p, id: Date.now() + Math.random() }),
    closePopover: () => setPopover(null),
    closeSheet: () => setSheet(null),
    // Закрыть именно это окно: окно закрывается с анимацией, и если за это время открыли другое
    // (например, нажали вкладку внизу), новое не должно закрыться
    closeSheetIf: (id) => setSheet((s) => (s && s.id === id ? null : s)),
    // Окно, открытое из «Ещё», по крестику возвращает в «Ещё» (если за это время не открыли другое окно)
    backSheetIf: (id, kind, pane) => setSheet((s) => (!s || s.id === id ? { kind, pane, payload: { navTab: 'more' }, id: Date.now() } : s)),
    // «‹ Назад» из подменю — к окну, из которого его открыли (с его прежним id, чтобы оно не переоткрывалось)
    returnSheet: (id, to, pane) => setSheet((s) => (!s || s.id === id ? { kind: to.kind, pane, payload: to.payload, id: to.id } : s)),
    toast,
    undoToast,
    bookmarks: goodBookmarks,
    setBookmarks,
    favorites,
    setFavorites,
    isBookmarked,
    toggleBookmark,
    isFavorite,
    toggleFavorite,
    addFavoritePart,
    favParts,
    notes,
    setNote,
    setNotes,
    marks,
    highlights,
    setHighlight,
    hlLabels,
    setHlLabels,
    collections,
    setCollections,
    addToCollection,
  };

  const ready = modules !== null && bibles.length > 0;
  const tabbar = ready; // нижнее меню — на любой ширине (на широком экране — капсула по центру)
  return (
    <AppCtx.Provider value={ctx}>
      <div className={`app${desk ? ' dk' : tabbar ? ' with-tabbar' : ''}`}>
        {modules === null ? null : ready ? desk ? <DesktopShell /> : <SplitScreenReader /> : <Bootstrap />}
        {tabbar && !desk && <TabBar />}
        <SheetHost />
        <WordPopover />
        <AudioBar />
        <TourOverlay />
        <Toasts items={toasts} />
        {IS_STAGING && (
          <div className="staging-badge" aria-label={t('Тестовое приложение')}>
            {t('ТЕСТ')}
          </div>
        )}
      </div>
    </AppCtx.Provider>
  );
}
