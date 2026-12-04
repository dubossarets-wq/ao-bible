// Нижняя панель (Bottom Sheet): плавно выезжает снизу, высота меняется перетаскиванием ручки,
// закрывается свайпом вниз, кнопкой, кликом по фону или клавишей Escape.
// На широком экране выглядит как модальное окно у нижнего края (variant="wide" — почти на весь экран).
// variant="page" — отдельная страница во весь экран: выезжает справа, вверху стрелка «назад» (без ручки и крестика).
// initial="full" — окно на всю высоту: свайп вниз за ручку закрывает его, короткий — возвращает наверх.
import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { X, ChevronLeft } from 'lucide-react';
import { t } from '../core/i18n.js';

const SNAPS = [0.5, 0.7, 0.92]; // первая ступень — половина экрана; вторая — до верхней панели (см. belowBar)

// Нижняя панель вкладок висит поверх окна (капсула над ним) — высота окна считается от всего экрана
const vh = () => window.visualViewport?.height || window.innerHeight;
// Обычное окно открывается до нижнего края верхней панели — она остаётся видна
const belowBar = () => {
  const bottom = document.querySelector('.pane-slot.first .toolbar')?.getBoundingClientRect().bottom;
  return bottom ? Math.min(0.97, Math.max(0.5, 1 - (bottom + 4) / vh())) : 0.86;
};
const snaps = () => [SNAPS[0], belowBar(), SNAPS[2]];

// Подменю «Ещё»: окно выезжает справа поверх «Ещё» (оно остаётся на месте). SheetHost передаёт { back } —
// стрелка ‹ уводит подменю вправо и возвращает в «Ещё»; крестик, свайп вниз и Escape закрывают оба окна.
export const SheetBack = createContext(null);

// Компьютерная раскладка (src/desktop): окно показывается встроенным в правую панель — без затемнения, ручки
// и перетаскивания. На телефоне контекста нет (null) — разметка и поведение прежние.
export const DockCtx = createContext(null);

export default function BottomSheet({ title, subtitle, onClose, onBack, children, initial = 1, variant = 'normal', headerExtra, footer, onSide }) {
  const full = initial === 'full';
  // Высота при открытии: на всю высоту (full), почти весь экран (wide), половина (0) или до верхней панели (остальные)
  const pushedInit = useContext(SheetBack);
  // Подменю — той же высоты, что «Ещё» под ним (его могли подтянуть пальцем)
  const parentH = () => parseFloat(document.querySelector('.sheet-layer:not(.pushed) .sheet')?.style.getPropertyValue('--sheet-h')) / 100;
  const [height, setHeight] = useState(() => (pushedInit && parentH() > 0 ? parentH() : full ? 1 : variant === 'wide' ? SNAPS[2] : initial === 0 ? SNAPS[0] : belowBar()));
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const drag = useRef(null);
  const sheetRef = useRef(null);
  const bodyRef = useRef(null);
  const backRef = useRef(null); // что делает «‹ Назад» в этом окне (если стрелка есть)

  const sideRef = useRef(null); // своё листание вбок (в подстрочнике — соседний стих)
  sideRef.current = onSide;

  // Свайп по окну влево/вправо — соседняя вкладка (если в окне есть ряд вкладок role="tablist");
  // вкладок нет или дальше листать некуда — назад к предыдущему меню (как стрелка ‹)
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    let s = null;
    const SKIP = 'input, textarea, select, .tabs, .chips, .bg-photos, .theme-strip, .plan-grid, .maplibregl-map, .map-pane, [data-no-swipe]';
    const onStart = (e) => {
      const t0 = e.touches[0];
      s = e.touches.length === 1 && !e.target.closest(SKIP) && (sideRef.current || backRef.current || body.querySelector('.tabs[role="tablist"]')) ? { x: t0.clientX, y: t0.clientY, t: Date.now() } : null;
    };
    const onEnd = (e) => {
      if (!s) return;
      // Этим жестом смахивали строку списка (SwipeRow) — вкладки не листаем
      if (e.target.closest?.('[data-swiped]')) return void (s = null);
      const t1 = e.changedTouches[0];
      const dx = t1.clientX - s.x;
      const dy = t1.clientY - s.y;
      const quick = Date.now() - s.t < 700;
      s = null;
      // своё листание (стихи подстрочника) — легче вкладок: хватает короткого движения под любым пологим углом
      if (sideRef.current) return void (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy) * 1.1 && sideRef.current(dx < 0 ? 1 : -1));
      if (!quick || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
      const list = body.querySelector('.tabs[role="tablist"]');
      const tabs = list ? [...list.querySelectorAll('[role="tab"]')] : [];
      const cur = tabs.findIndex((x) => x.getAttribute('aria-selected') === 'true');
      const next = tabs[cur + (dx < 0 ? 1 : -1)];
      if (!next) {
        const back = backRef.current;
        if (!back) return;
        back();
        if (!push) {
          // Назад внутри того же окна (например, к прошлой статье словаря) — содержимое въезжает слева
          body.classList.remove('tab-in-l', 'tab-in-r');
          void body.offsetWidth;
          body.classList.add('tab-in-l');
        }
        return;
      }
      next.click();
      next.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
      body.classList.remove('tab-in-l', 'tab-in-r');
      void body.offsetWidth;
      body.classList.add(dx < 0 ? 'tab-in-r' : 'tab-in-l');
    };
    body.addEventListener('touchstart', onStart, { passive: true });
    body.addEventListener('touchend', onEnd, { passive: true });
    return () => {
      body.removeEventListener('touchstart', onStart);
      body.removeEventListener('touchend', onEnd);
    };
  }, []);

  const push = useContext(SheetBack); // { back } — это подменю «Ещё»
  const docked = useContext(DockCtx);
  const [leaving, setLeaving] = useState(false);
  const reduceMotion = () => document.documentElement.classList.contains('no-anim') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const close = () => {
    if (closing) return;
    // Подменю: закрываются оба окна — «Ещё» под ним уезжает вниз вместе с ним
    if (push) return window.dispatchEvent(new CustomEvent('aob-sheet-slide-close'));
    setClosing(true);
    setTimeout(onClose, reduceMotion() ? 0 : 200);
  };
  // Стрелка ‹ в подменю: уезжает вправо, под ним — «Ещё»
  const goBack = () => {
    if (leaving) return;
    setLeaving(true);
    setTimeout(push.back, reduceMotion() ? 0 : 220);
  };
  backRef.current = onBack || (push ? goBack : null);

  // Закрытие нажатием на вкладку снизу — с той же анимацией, но без возврата в «Ещё»
  useEffect(() => {
    const slide = () => {
      if (closing) return;
      setClosing(true);
      const reduce = document.documentElement.classList.contains('no-anim') || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setTimeout(onClose, reduce ? 0 : 200);
    };
    window.addEventListener('aob-sheet-slide-close', slide);
    return () => window.removeEventListener('aob-sheet-slide-close', slide);
  });

  // Escape — всегда с последним close: «Ещё» под подменю перерисовывается с новым onClose (другой id окна),
  // и старый обработчик закрывал бы уже не то окно — «Ещё» зависало бы полузакрытым
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        // встроенная панель закрывается по Escape, только когда фокус в ней (иначе Escape — для текста)
        if (docked && !sheetRef.current?.contains(document.activeElement)) return;
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    sheetRef.current?.focus({ preventScroll: true });
    return () => window.removeEventListener('keydown', onKey);
  }, []);


  const onPointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    if (e.target.closest('button, a, input, select')) return; // кнопки в заголовке нажимаются как обычно
    drag.current = { y: e.clientY, h: height, t: Date.now() };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e) => {
    if (!drag.current) return;
    const dy = drag.current.y - e.clientY;
    setHeight(Math.max(0.12, Math.min(full ? 1 : 0.96, drag.current.h + dy / vh())));
  };
  const onPointerUp = (e) => {
    if (!drag.current) return;
    const dy = drag.current.y - e.clientY;
    const velocity = dy / Math.max(1, Date.now() - drag.current.t);
    const h0 = drag.current.h; // высота окна до перетаскивания
    drag.current = null;
    setDragging(false);
    // Потянули вниз — окно закрывается полностью (не останавливается на половине); вверх — раскрывается
    if (dy < -60 || velocity < -0.4 || height < 0.28) return close();
    if (full) return setHeight(1);
    const target = velocity > 1 ? SNAPS[2] : snaps().filter((x) => x >= h0 - 0.001).reduce((a, b) => (Math.abs(b - height) < Math.abs(a - height) ? b : a), h0);
    setHeight(target);
  };

  if (docked)
    return (
      <div ref={sheetRef} tabIndex={-1} role="region" aria-label={typeof title === 'string' ? title : undefined} className={`dk-dock-sheet ${variant} ${closing ? 'closing' : ''}`}>
        <header className="sheet-head" role="none">
          {(onBack || push) && (
            <button className="icon-btn" onClick={onBack || goBack} aria-label={t('Назад')}>
              <ChevronLeft size={20} />
            </button>
          )}
          <div className="sheet-titles">
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sheet-sub">{subtitle}</div>}
          </div>
          {headerExtra}
          <button className="icon-btn" onClick={close} aria-label={t('Закрыть панель')} title={t('Закрыть панель')}>
            <X size={20} />
          </button>
        </header>
        <div className="sheet-body" ref={bodyRef} onAnimationEnd={(e) => e.target === bodyRef.current && bodyRef.current.classList.remove('tab-in-l', 'tab-in-r')}>
          {children}
        </div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    );
  return (
    <div className={`sheet-layer ${closing ? 'closing' : ''} ${push ? 'pushed' : ''} ${leaving ? 'leaving' : ''}`}>
      {!push && <div className="sheet-backdrop" onClick={close} />}
      <div
        ref={sheetRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`sheet ${variant} ${dragging ? 'dragging' : ''}`}
        style={{ '--sheet-h': `${(height * 100).toFixed(2)}` }}
      >
        {variant !== 'page' && (
          <div className="sheet-grip" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
            <span className="grip-bar" />
          </div>
        )}
        {/* Не landmark: под подменю открыто «Ещё» со своей шапкой — двух «banner» на странице быть не должно */}
        <header className="sheet-head" role="none" {...(variant !== 'page' ? { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp } : {})}>
          {(onBack || push || variant === 'page') && (
            <button className="icon-btn" onClick={onBack || (push ? goBack : close)} aria-label={onBack || push ? t('Назад') : t('Назад к чтению')}>
              <ChevronLeft size={22} />
            </button>
          )}
          <div className="sheet-titles">
            <div className="sheet-title">{title}</div>
            {subtitle && <div className="sheet-sub">{subtitle}</div>}
          </div>
          {headerExtra}
          {variant !== 'page' && (
            <button className="icon-btn" onClick={close} aria-label={t('Закрыть')}>
              <X size={22} />
            </button>
          )}
        </header>
        <div className="sheet-body" data-swipe-back={onBack || push ? '' : undefined} data-swipe-side={onSide ? '' : undefined} ref={bodyRef} onAnimationEnd={(e) => e.target === bodyRef.current && bodyRef.current.classList.remove('tab-in-l', 'tab-in-r')}>
          {children}
        </div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}
