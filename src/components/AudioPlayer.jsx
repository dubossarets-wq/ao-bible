// Раскрытый проигрыватель аудиокниги — на весь экран, выезжает снизу из панели AudioBar.
// Сверху ручка и название главы; в центре — стихи главы крупно, «караоке»: звучащий стих чёткий, соседние
// полупрозрачные и размытые. Текст сам держит звучащий стих посередине; человек может листать пальцем — тогда
// размытие снимается, а через несколько секунд без нажатия текст возвращается к звучащему стиху.
// Нажатие на стих — запись идёт с начала этого стиха (по разметке времени стихов, как ⏮/⏭).
// Ниже — перемотка с временем, ⏮ ▶/⏸ ⏭, громкость, скорость, таймер сна, скачивание книги, закрытие.
// Закрывается свайпом вниз за ручку или шапку, стрелкой вниз и клавишей Escape.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, X, Loader2, ChevronDown, ChevronsUpDown, Volume1, Volume2, Moon, AlignLeft, Check, Star } from 'lucide-react';
import { pauseAudio, resumeAudio, stopAudio, stepVerse, setRate, setSleep, playVerse, seekChapter, useAudioTime, canSetVolume } from '../core/audio.js';
import { getBook, getModule, loadOnlineChapter } from '../core/modules.js';
import { isOnline } from '../core/apibible.js';
import { plainText, verseHtml } from '../core/verseMarkup.js';
import { useApp } from '../App.jsx';
import { langName } from './ModuleLibrary.jsx';
import LangChips from './LangChips.jsx';
import { bookMeta } from '../core/books.js';
import { DownloadButton, DownloadNote, RATES } from './AudioBar.jsx';
import { t } from '../core/i18n.js';

const reduceMotion = () => document.documentElement.classList.contains('no-anim') || !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const clock = (s) => {
  const v = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(v / 3600);
  const m = Math.floor((v % 3600) / 60);
  const ss = String(v % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
};
const SP_MAX = 120; // минут на ленте таймера
const SP_STEP = 12; // px на минуту

const fmtMin = (m) => (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:00` : `${m}:00`);

// Таймер сна: лента минут, как у таймера в телефоне, — листается пальцем, выбранная минута под треугольником
function SleepPicker({ initial, active, onPick, onClose }) {
  const [min, setMin] = useState(initial);
  const ruler = useRef(null);
  useLayoutEffect(() => {
    if (ruler.current) ruler.current.scrollLeft = initial * SP_STEP;
  }, []);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const onScroll = () => setMin(Math.max(0, Math.min(SP_MAX, Math.round(ruler.current.scrollLeft / SP_STEP))));
  const moveTo = (m) => ruler.current?.scrollTo({ left: Math.max(0, Math.min(SP_MAX, m)) * SP_STEP, behavior: reduceMotion() ? 'auto' : 'smooth' });
  const onKey = (e) => {
    const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -5, PageUp: 5 }[e.key];
    if (d) {
      e.preventDefault();
      moveTo(min + d);
    }
  };
  return (
    <div className="sp-layer" onClick={onClose}>
      <div className="sp" role="dialog" aria-label={t('Таймер сна')} onClick={(e) => e.stopPropagation()}>
        <div className="sp-ruler-wrap">
          <div
            className="sp-ruler"
            ref={ruler}
            onScroll={onScroll}
            tabIndex={0}
            role="slider"
            aria-label={t('Таймер сна')}
            aria-valuemin={0}
            aria-valuemax={SP_MAX}
            aria-valuenow={min}
            aria-valuetext={t('{n} мин', { n: min })}
            onKeyDown={onKey}
          >
            <div className="sp-track" style={{ '--sp-step': `${SP_STEP}px` }}>
              {Array.from({ length: SP_MAX + 1 }, (_, m) => (
                <span key={m} className={`sp-tick ${m % 5 === 0 ? 'big' : ''}`} onClick={() => moveTo(m)}>
                  {m % 5 === 0 && <b>{m}</b>}
                </span>
              ))}
            </div>
          </div>
          <span className="sp-mark" aria-hidden="true" />
        </div>
        <div className="sp-row">
          <button className="sp-start" disabled={!min} onClick={() => onPick('min', min)}>
            {t('Запустить таймер')}
          </button>
          <span className="sp-time" aria-hidden="true">
            {fmtMin(min)}
          </span>
        </div>
        <div className="sp-row sp-more">
          <button className="ap-chip" onClick={() => onPick('chapter')}>
            {t('До конца главы')}
          </button>
          {active && (
            <button className="ap-chip" onClick={() => onPick(null)}>
              {t('Выключить таймер')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
// Перевод текста в проигрывателе: все переводы, где есть звучащая книга (и подстрочники, и читаемые по сети),
// по языкам; сверху — плашки языков, чтобы оставить один
function TextPicker({ bibles, has, current, onPick, onClose }) {
  const { settings, setSettings } = useApp();
  const [lang, setLang] = useState(null);
  // как выбор перевода в читалке: основной (★) — первым, подстрочники — внизу; без звучащей книги — бледные, в конце
  const primary = settings?.primaryModule;
  const ordered = [...bibles.filter((b) => b.id === primary), ...bibles.filter((b) => b.id !== primary)];
  const byKind = [...ordered.filter((b) => !b.features?.interlinear), ...ordered.filter((b) => b.features?.interlinear)];
  const list = [...byKind.filter(has), ...byKind.filter((b) => !has(b))];
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const langs = [...new Set(list.map((m) => m.language || 'ru'))];
  return (
    <div className="sp-layer" onClick={onClose}>
      <div className="sp tp" role="dialog" aria-label={t('Перевод текста')} onClick={(e) => e.stopPropagation()}>
        <div className="tp-title">{t('Перевод текста')}</div>
        {langs.length > 1 && <LangChips className="chips tp-langs" codes={langs} value={lang} onChange={setLang} allLabel={t('Все')} />}
        <div className="tp-list">
          {langs
            .filter((l) => lang == null || l === lang)
            .map((l) => (
              <section key={l}>
                <h4>{langName(l)}</h4>
                {list
                  .filter((m) => (m.language || 'ru') === l)
                  .map((m) => (
                    <div key={m.id} className="tp-item">
                      <button className={`tp-row ${m.id === current ? 'on' : ''}`} disabled={!has(m)} onClick={() => onPick(m.id)} aria-current={m.id === current ? 'true' : undefined}>
                        <span className="tp-name">
                          <b>{m.name}</b>
                          {(m.features?.interlinear || isOnline(m)) && <span className="tp-badge">{m.features?.interlinear ? t('Подстрочник') : t('По сети')}</span>}
                          {m.title && m.title !== m.name && <small>{m.title}</small>}
                          {!has(m) && <small className="tp-missing">{t('Нет этой книги')}</small>}
                        </span>
                        {m.id === current && <Check size={20} aria-hidden="true" />}
                      </button>
                      {primary !== m.id ? (
                        <button className="icon-btn subtle" title={t('Сделать основным')} aria-label={t('Сделать {name} основным переводом', { name: m.name })} onClick={() => setSettings({ primaryModule: m.id })}>
                          <Star size={16} />
                        </button>
                      ) : (
                        <span className="icon-btn subtle on" title={t('Основной перевод')} aria-label={t('Основной перевод')}>
                          <Star size={16} fill="currentColor" />
                        </span>
                      )}
                    </div>
                  ))}
              </section>
            ))}
        </div>
      </div>
    </div>
  );
}

// выбранный в проигрывателе перевод текста (помнится между запусками); нет в нём книги — текст самой записи
const TEXT_KEY = 'aob-ap-text';
const readPick = () => {
  try {
    return localStorage.getItem(TEXT_KEY);
  } catch {
    return null;
  }
};

// Звучащий стих стоит на этой высоте от верха текста — над ним виден хвост прошлого (как слова песни в Apple Music)
const TOP_GAP = 62;
const VERSE_PAD = 10; // поле .ap-verse сверху
// Стопка: остальные стихи на 10 % меньше; сменился стих — строки уезжают вверх одна за другой
const BASE_TR = 'opacity .45s ease, color .45s ease, text-shadow .45s ease, transform .45s cubic-bezier(.2,.8,.2,1), background-color .2s';

export default function AudioPlayer({ a, onClosed, dl, note, setNote, vol, setVol, sleepLeft }) {
  const ref = a.ref;
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(null);
  const [chap, setChap] = useState(null); // { key, verses: [[номер, текст, исходный текст]], il }
  const { bibles } = useApp();
  const [textPick, setTextPick] = useState(readPick);
  const [textOpen, setTextOpen] = useState(false);
  const hasBook = (m) => !!m && (!ref || !m.books || m.books.some((b) => b.id === ref.book));
  const textMod = (bibles || []).find((m) => m.id === textPick);
  const textId = hasBook(textMod) ? textPick : a.moduleId;
  const [names, setNames] = useState({ bible: '', rec: '' });
  const [manual, setManual] = useState(false); // человек листает текст сам
  const [seek, setSeek] = useState(null); // положение ползунка, пока его тянут
  const dlg = useRef(null);
  const list = useRef(null);
  const seekEl = useRef(null);
  const drag = useRef(null);
  const closingRef = useRef(false);
  const manualRef = useRef(false);
  const [held, setHeld] = useState(null); // какой ползунок тянут: 'seek' | 'vol'
  // Поведение стеклянного ползунка iOS 26: палец ушёл за край — полоса тянется за ним резинкой (и подписи с ней),
  // отпустили — пружинит назад (переход в CSS)
  const stretchMove = (e) => {
    if (!held || e.buttons === 0) return;
    const el = e.currentTarget;
    const r = el.getBoundingClientRect();
    const over = e.clientX > r.right ? e.clientX - r.right : e.clientX < r.left ? e.clientX - r.left : 0;
    const st = Math.sign(over) * 28 * (1 - 1 / ((Math.abs(over) / 28) * 0.8 + 1));
    const box = el.parentElement;
    box.style.setProperty('--st', `${st.toFixed(1)}px`);
    box.style.setProperty('--sx', (1 + Math.abs(st) / Math.max(1, r.width)).toFixed(4));
    box.classList.toggle('stretching', st !== 0);
  };
  const stretchEnd = (e) => {
    const box = e.currentTarget.parentElement;
    box.style.removeProperty('--st');
    box.style.removeProperty('--sx');
    box.classList.remove('stretching');
    setHeld(null);
  };
  const prevActive = useRef(-1);
  const touching = useRef(false);
  const wheelAt = useRef(0);
  const placed = useRef(false); // первый раз ставим звучащий стих посередине без анимации
  const time = useAudioTime();
  const volOk = useMemo(canSetVolume, []);

  const closedCb = useRef(onClosed);
  closedCb.current = onClosed;
  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setDragY(null);
    setClosing(true);
    document.documentElement.classList.remove('player-open');
    setTimeout(() => closedCb.current(), reduceMotion() ? 0 : 300);
  }, []);

  // Нижнее меню вкладок прячется, пока проигрыватель раскрыт
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('player-open');
    return () => root.classList.remove('player-open');
  }, []);
  // нажали нижнюю вкладку — проигрыватель закрывается
  useEffect(() => {
    window.addEventListener('aob-player-close', close);
    return () => window.removeEventListener('aob-player-close', close);
  }, [close]);

  // Фокус внутрь окна, Escape закрывает, Tab не уходит за пределы окна; при закрытии фокус возвращается
  useEffect(() => {
    const prev = document.activeElement;
    dlg.current?.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
      } else if (e.key === 'Tab' && dlg.current) {
        const items = [...dlg.current.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex="0"]')].filter((x) => x.offsetParent !== null);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === dlg.current)) (e.preventDefault(), last.focus());
        else if (!e.shiftKey && document.activeElement === last) (e.preventDefault(), first.focus());
        else if (!dlg.current.contains(document.activeElement)) (e.preventDefault(), first.focus());
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (prev && document.contains(prev)) prev.focus?.({ preventScroll: true });
    };
  }, [close]);

  // Текст главы — из выбранного в проигрывателе перевода (по умолчанию — того, к которому привязана запись)
  const key = ref ? `${textId}|${ref.book}.${ref.chapter}` : '';
  useEffect(() => {
    if (!ref) return;
    let off = false;
    (async () => {
      const m = await getModule(textId);
      let book = await getBook(textId, ref.book).catch(() => null);
      // перевод по сети (API.Bible): главы ещё нет — загружаем
      if (isOnline(m) && !book?.chapters?.[ref.chapter - 1]?.length) book = await loadOnlineChapter(m, ref.book, ref.chapter).catch(() => null);
      if (off) return;
      const ch = book?.chapters?.[ref.chapter - 1] || [];
      setChap({ key, il: !!m?.features?.interlinear, verses: ch.map((x, i) => (x ? [i + 1, plainText(String(x)), String(x)] : null)).filter(Boolean) });
    })();
    return () => (off = true);
  }, [key]);
  useEffect(() => {
    let off = false;
    Promise.all([getModule(textId), getModule(a.source)]).then(([bible, rec]) => {
      if (!off) setNames({ bible: bible?.name || '', rec: rec?.title || rec?.name || '' });
    });
    return () => (off = true);
  }, [textId, a.source]);
  const choosePick = (id) => {
    setTextOpen(false);
    setTextPick(id);
    placed.current = false;
    try {
      localStorage.setItem(TEXT_KEY, id);
    } catch {}
  };

  const verses = chap?.key === key ? chap.verses : [];
  const il = chap?.key === key && chap.il;
  const active = ref ? verses.findIndex(([n]) => n === ref.verse) : -1;

  // Отступ снизу — чтобы и последний стих мог встать к верху; длинный стих набирается мельче, чтобы весь поместился
  const fit = useCallback(() => {
    const box = list.current;
    if (!box) return;
    box.style.setProperty('--ap-pad', `${Math.round(box.clientHeight)}px`);
    // снизу текст затухает (последние 15 %) — стих должен кончаться выше
    const avail = box.clientHeight * 0.85 - TOP_GAP - 8;
    for (const el of box.querySelectorAll('.ap-verse')) {
      el.style.fontSize = '';
      let fs = parseFloat(getComputedStyle(el).fontSize);
      // подстрочник (два ряда в столбике) — мельче и тоньше шаг
      const il = el.classList.contains('il');
      while (el.offsetHeight - 2 * VERSE_PAD > avail && fs > (il ? 11 : 15)) {
        fs -= il ? 1 : 2;
        el.style.fontSize = `${fs}px`;
      }
    }
  }, []);
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const ro = new ResizeObserver(fit);
    ro.observe(box);
    return () => ro.disconnect();
  }, [fit]);
  useLayoutEffect(fit, [verses, fit]);

  const targetOf = (el) => Math.max(0, el.offsetTop + VERSE_PAD - TOP_GAP);
  const toActive = useCallback((smooth) => {
    const box = list.current;
    const el = box?.querySelector('.ap-verse.on');
    if (!box || !el) return;
    box.scrollTo({ top: targetOf(el), behavior: smooth && !reduceMotion() ? 'smooth' : 'auto' });
  }, []);

  // Соседний стих: текст встаёт на место сразу, а строки остаются, где были, и догоняют одна за другой
  const cascade = (from, to) => {
    const box = list.current;
    const el = box?.querySelector('.ap-verse.on');
    if (!box || !el) return;
    const target = targetOf(el);
    const d = target - box.scrollTop;
    if (Math.abs(d) < 0.5) return;
    if (reduceMotion() || Math.abs(d) > box.clientHeight * 1.2) return toActive(true);
    const els = [...box.querySelectorAll('.ap-verse')];
    const first = Math.max(0, Math.min(from < 0 ? to : from, to));
    for (const v of els) {
      v.style.transition = `${BASE_TR}, translate 0s`;
      v.style.translate = `0 ${d}px`;
    }
    box.scrollTop = target;
    void box.offsetHeight;
    els.forEach((v, i) => {
      const delay = i > first ? Math.min(0.36, (i - first) * 0.05) : 0;
      v.style.transition = `${BASE_TR}, translate .55s cubic-bezier(.22,.9,.3,1) ${delay}s`;
      v.style.translate = '0 0';
    });
  };

  // Сменился звучащий стих — строки стопкой уезжают вверх (если человек сейчас не листает сам)
  useLayoutEffect(() => {
    const from = prevActive.current;
    prevActive.current = active;
    if (active < 0 || manualRef.current) return;
    if (placed.current) cascade(from, active);
    else toActive(false);
    placed.current = true;
  }, [active, verses, toActive]);

  // Человек сам выбрал место (стих, кнопки, перемотка) — снова следим за звучащим стихом
  const endManual = useCallback(() => {
    if (!manualRef.current) return;
    manualRef.current = false;
    setManual(false);
    requestAnimationFrame(() => toActive(true));
  }, [toActive]);
  // Человек листает сам: размытие снимается, текст сам не едет, пока не нажмут на стих
  const onUserScroll = () => {
    if (manualRef.current) return;
    manualRef.current = true;
    setManual(true);
  };
  const onScroll = () => {
    if (touching.current || Date.now() - wheelAt.current < 400) onUserScroll();
  };

  const pick = (n) => {
    if (n === ref.verse) return endManual();
    manualRef.current = false;
    setManual(false);
    playVerse({ book: ref.book, chapter: ref.chapter, verse: n });
  };
  // Стрелки вверх/вниз — между стихами (в порядке Tab стоит только звучащий стих)
  const onListKey = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...list.current.querySelectorAll('.ap-verse')];
    const i = items.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const next = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
    onUserScroll();
    next.focus();
    next.scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
  };

  // Свайп вниз за ручку или шапку — окно едет за пальцем; отпустили ниже порога — закрывается
  const onDown = (e) => {
    if ((e.button !== undefined && e.button !== 0) || e.target.closest('button')) return;
    drag.current = { y: e.clientY, t: Date.now() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e) => {
    if (!drag.current) return;
    setDragY(Math.max(0, e.clientY - drag.current.y));
  };
  const onUp = (e) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const dy = e.clientY - d.y;
    const v = dy / Math.max(1, Date.now() - d.t);
    if (dy > 110 || (dy > 40 && v > 0.6)) close();
    else setDragY(null);
  };

  // Перемотка: пока тянут — только ползунок; отпустили — запись перематывается
  const recorded = a.source !== 'tts';
  const len = recorded ? time.len : verses.length;
  const pos = seek ?? (recorded ? time.pos : active + 1);
  useEffect(() => {
    const el = seekEl.current;
    if (!el) return;
    const commit = () => {
      const v = +el.value;
      setSeek(null);
      endManual();
      if (a.source !== 'tts') seekChapter(v);
      else if (verses[v - 1]) pick(verses[v - 1][0]);
    };
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  });

  const sleepLabel = !a.sleep ? t('Выкл') : a.sleep.kind === 'chapter' ? t('Конец главы') : t('{n} мин', { n: sleepLeft || a.sleep.minutes });
  const [sleepOpen, setSleepOpen] = useState(false);
  const nextRate = () => setRate(RATES[(RATES.indexOf(a.rate) + 1) % RATES.length] ?? 1);

  const title = ref ? `${bookMeta(ref.book).name} ${ref.chapter}` : '';
  const pct = len > 0 ? Math.max(0, Math.min(100, ((recorded ? pos : pos - 1) / (recorded ? len : Math.max(1, len - 1))) * 100)) : 0;

  return (
    <div className={`ap-layer ${closing ? 'closing' : ''}`}>
      <div
        ref={dlg}
        className={`ap ${dragY != null ? 'dragging' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={`${t('Аудиокнига')}: ${title}`}
        tabIndex={-1}
        style={dragY != null ? { transform: `translateY(${dragY}px)` } : undefined}
      >
        <div className="ap-head" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <span className="ap-grip" aria-hidden="true" />
          <div className="ap-head-row">
            <button className="ap-icon" onClick={close} aria-label={t('Свернуть проигрыватель')}>
              <ChevronDown size={26} />
            </button>
            <div className="ap-title">
              <strong>{title}</strong>
              <span>{[names.bible, names.rec].filter(Boolean).join(' · ')}</span>
            </div>
            <span className="ap-icon-gap" aria-hidden="true" />
          </div>
        </div>

        <div
          ref={list}
          className={`ap-lyrics ${manual ? 'manual' : ''}`}
          onScroll={onScroll}
          onTouchStart={() => (touching.current = true)}
          onTouchEnd={() => (touching.current = false)}
          onTouchCancel={() => (touching.current = false)}
          onWheel={() => ((wheelAt.current = Date.now()), onUserScroll())}
          onKeyDown={onListKey}
        >
          {verses.map(([n, text, raw], i) => {
            const d = active < 0 ? 4 : Math.min(4, Math.abs(i - active));
            return (
              <button key={n} className={`ap-verse ${d === 0 ? 'on' : ''} ${il ? 'il' : ''}`} data-d={d} tabIndex={d === 0 || (active < 0 && i === 0) ? 0 : -1} onClick={() => pick(n)} aria-current={d === 0 ? 'true' : undefined}>
                <span className="ap-vn" aria-hidden="true">
                  {n}
                </span>
                {/* подстрочник — столбиками «значение / оригинал», как в окне чтения (без номеров Стронга) */}
                {il ? <span className="vt" dangerouslySetInnerHTML={{ __html: verseHtml(raw, { interlinear: true }) }} /> : text}
              </button>
            );
          })}
        </div>

        <div className="ap-controls">
          {a.error && <div className="ap-error">{a.error}</div>}
          <DownloadNote note={note} setNote={setNote} />
          {/* перевод текста: все переводы книги, в том числе подстрочники, с выбором языка */}
          <button className="ap-chip ap-text" onClick={() => setTextOpen(true)} aria-haspopup="dialog" aria-label={`${t('Перевод текста')}: ${names.bible}`}>
            <AlignLeft size={16} aria-hidden="true" />
            <span>{names.bible}</span>
            <ChevronsUpDown size={14} aria-hidden="true" />
          </button>
          <div className={`ap-seek ${held === 'seek' ? 'held' : ''}`}>
            <input
              onPointerDown={() => setHeld('seek')}
              onPointerMove={stretchMove}
              onPointerUp={stretchEnd}
              onPointerCancel={stretchEnd}
              onLostPointerCapture={stretchEnd}
              ref={seekEl}
              type="range"
              min={recorded ? 0 : 1}
              max={Math.max(recorded ? 1 : 1, len)}
              step={recorded ? 0.1 : 1}
              value={Math.min(pos, Math.max(1, len))}
              disabled={!len}
              onChange={(e) => setSeek(+e.target.value)}
              aria-label={t('Место в записи')}
              aria-valuetext={recorded ? t('{cur} из {total}', { cur: clock(pos), total: clock(len) }) : t('Стих {n} из {total}', { n: ref?.verse ?? pos, total: len })}
              style={{ '--p': `${pct}%` }}
            />
            <div className="ap-times" aria-hidden="true">
              {recorded ? (
                <>
                  <span>{clock(pos)}</span>
                  <span>−{clock(Math.max(0, len - pos))}</span>
                </>
              ) : (
                <span>{t('Стих {n} из {total}', { n: ref?.verse ?? '', total: len })}</span>
              )}
            </div>
          </div>

          <div className="ap-transport">
            <button className="ap-btn" onClick={() => (endManual(), stepVerse(-1))} aria-label={t('Предыдущий стих')}>
              <SkipBack size={28} fill="currentColor" />
            </button>
            <button className="ap-btn ap-play" onClick={() => (a.playing ? pauseAudio() : resumeAudio())} aria-label={a.playing ? t('Пауза') : t('Слушать')}>
              {a.loading ? <Loader2 size={34} className="spin" /> : a.playing ? <Pause size={34} fill="currentColor" /> : <Play size={34} fill="currentColor" />}
            </button>
            <button className="ap-btn" onClick={() => (endManual(), stepVerse(1))} aria-label={t('Следующий стих')}>
              <SkipForward size={28} fill="currentColor" />
            </button>
          </div>

          {volOk && (
            <div className={`ap-volume ${held === 'vol' ? 'held' : ''}`}>
              <Volume1 size={18} aria-hidden="true" />
              <input
                onPointerDown={() => setHeld('vol')}
                onPointerMove={stretchMove}
                onPointerUp={stretchEnd}
                onPointerCancel={stretchEnd}
                onLostPointerCapture={stretchEnd}
                type="range" min={0} max={1} step={0.01} value={vol} onChange={(e) => setVol(+e.target.value)} aria-label={t('Громкость')} aria-valuetext={`${Math.round(vol * 100)}%`} style={{ '--p': `${vol * 100}%` }} />
              <Volume2 size={18} aria-hidden="true" />
            </div>
          )}

          <div className="ap-extras">
            <button className="ap-chip" onClick={nextRate} aria-label={`${t('Скорость')}: ${a.rate}×`}>
              {a.rate}×
            </button>
            <button className={`ap-chip ${a.sleep ? 'on' : ''}`} onClick={() => setSleepOpen(true)} aria-haspopup="dialog" aria-label={`${t('Таймер сна')}: ${sleepLabel}`}>
              <Moon size={16} aria-hidden="true" />
              {a.sleep && <span>{sleepLabel}</span>}
            </button>
            {dl && <DownloadButton dl={dl} size={20} />}
            <button className="audio-btn" onClick={stopAudio} aria-label={t('Закрыть аудио')}>
              <X size={20} />
            </button>
          </div>
        </div>
        {textOpen && <TextPicker bibles={bibles || []} has={hasBook} current={textId} onPick={choosePick} onClose={() => setTextOpen(false)} />}
        {sleepOpen && (
          <SleepPicker
            initial={a.sleep?.minutes || 15}
            active={!!a.sleep}
            onClose={() => setSleepOpen(false)}
            onPick={(kind, m) => {
              if (!kind) setSleep(null);
              else if (kind === 'chapter') setSleep('chapter');
              else setSleep('min', m);
              setSleepOpen(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
