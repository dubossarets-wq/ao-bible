// Поле с оформлением в проповеди: выделить слова и нажать кнопку — оформление видно сразу, без меток.
// RichEditor — свой текст и заметка; VerseFormat — стих (текст не правится, только оформление).
import React, { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Bold, Italic, Underline, Highlighter, List, ListOrdered, Check } from 'lucide-react';
import { BOLD, ITALIC, UNDER, MARK, parseRich, serializeRich, richHtml, applyTyped, splice, isOn, toggleRange, toggleList, pressEnter } from '../core/rich.js';
import { t } from '../core/i18n.js';

// Текст узла без разметки: <br> — перевод строки (кроме нашего служебного в конце)
function textOf(node) {
  if (node.nodeType === 3) return node.nodeValue.replace(/ /g, ' ');
  if (node.nodeName === 'BR') return node.hasAttribute?.('data-end') ? '' : '\n';
  let out = '';
  for (const c of node.childNodes) out += textOf(c);
  return out;
}

// Выделение внутри элемента — в позициях текста; null — выделено не здесь
function getSel(el) {
  const s = window.getSelection();
  if (!s || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!el.contains(r.startContainer) || !el.contains(r.endContainer)) return null;
  const at = (node, offset) => {
    const x = document.createRange();
    x.setStart(el, 0);
    x.setEnd(node, offset);
    return textOf(x.cloneContents()).length;
  };
  return { a: at(r.startContainer, r.startOffset), z: at(r.endContainer, r.endOffset) };
}

function setSel(el, a, z = a) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const found = [];
  let pos = 0;
  let node;
  let last = null;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    if (found[0] === undefined && a <= pos + len) found[0] = [node, a - pos];
    if (found[1] === undefined && z <= pos + len) found[1] = [node, z - pos];
    pos += len;
    last = node;
  }
  const end = last ? [last, last.nodeValue.length] : [el, 0];
  const [s, e] = [found[0] || end, found[1] || end];
  const r = document.createRange();
  r.setStart(s[0], s[1]);
  r.setEnd(e[0], e[1]);
  // курсор после перевода строки в самом конце — перед служебным <br>
  if (a === z && last && a === pos && last.nodeValue.endsWith('\n')) {
    const br = el.querySelector('br[data-end]');
    if (br) {
      r.setStartBefore(br);
      r.setEndBefore(br);
    }
  }
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

const html = (model) => richHtml(model) + (model.text.endsWith('\n') ? '<br data-end="">' : '');

// Кнопка панели: нажатие не снимает ни фокус, ни выделение
const keep = (action) => ({
  onMouseDown: (e) => {
    e.preventDefault();
    action();
  },
  onClick: (e) => e.detail === 0 && action(), // с клавиатуры
});

export const RichEditor = forwardRef(function RichEditor({ value, onChange, placeholder, autoFocus, onBlur, ariaLabel, onState }, ref) {
  const el = useRef(null);
  const model = useRef(null);
  const stored = useRef(null); // что сейчас записано в проповеди (с метками)
  const pending = useRef(null); // включили без выделения — для следующих букв
  const caretAt = useRef(0);

  const report = () => {
    const sel = getSel(el.current);
    if (!sel) return;
    if (sel.a !== sel.z || sel.a !== caretAt.current) pending.current = null;
    const bits = pending.current;
    onState?.([BOLD, ITALIC, UNDER, MARK].reduce((n, bit) => n | ((bits != null && sel.a === sel.z ? bits & bit : isOn(model.current, sel.a, sel.z, bit)) ? bit : 0), 0));
  };
  const emit = () => {
    const m = serializeRich(model.current);
    if (m === stored.current) return;
    stored.current = m;
    onChange(m);
  };
  const show = (a, z = a) => {
    el.current.innerHTML = html(model.current);
    setSel(el.current, a, z);
    caretAt.current = a;
    emit();
    report();
  };

  useLayoutEffect(() => {
    if (value === stored.current) return; // своя правка; иначе открытие или «Отменить»
    stored.current = value;
    model.current = parseRich(value);
    el.current.innerHTML = html(model.current);
  }, [value]);

  // Курсор — в конец текста (поле открыли нажатием на готовый абзац)
  useEffect(() => {
    if (!autoFocus) return;
    el.current.focus();
    setSel(el.current, model.current.text.length);
    caretAt.current = model.current.text.length;
  }, []);

  // набор: берём текст из поля; наше оформление главнее того, что поставил браузер
  const sync = (composing) => {
    const sel = getSel(el.current);
    const text = textOf(el.current);
    const caret = sel ? sel.z : text.length;
    if (text !== model.current.text) {
      model.current = applyTyped(model.current, text, caret, pending.current);
      caretAt.current = caret;
    }
    if (!composing) {
      pending.current = null;
      if (el.current.innerHTML !== html(model.current)) return show(caret);
    }
    emit();
    report();
  };

  const api = {
    toggle(bit) {
      const sel = getSel(el.current);
      if (!sel) return;
      if (sel.a === sel.z) {
        const cur = pending.current ?? (sel.a > 0 ? model.current.st[sel.a - 1] : 0);
        pending.current = cur ^ bit;
        caretAt.current = sel.a;
        report();
        return;
      }
      model.current = toggleRange(model.current, sel.a, sel.z, bit);
      show(sel.a, sel.z);
    },
    list(bullet) {
      const sel = getSel(el.current) || { a: model.current.text.length, z: model.current.text.length };
      const r = toggleList(model.current, sel.a, sel.z, bullet);
      model.current = r.model;
      show(r.caret);
    },
  };
  useImperativeHandle(ref, () => api);

  const latest = useRef(null);
  latest.current = { sync, show, report, api };
  useEffect(() => {
    const box = el.current;
    const before = (e) => {
      const sel = getSel(box);
      if (!sel) return;
      const bit = { formatBold: BOLD, formatItalic: ITALIC, formatUnderline: UNDER }[e.inputType];
      if (bit) {
        e.preventDefault();
        latest.current.api.toggle(bit);
      } else if (e.inputType === 'insertParagraph' || e.inputType === 'insertLineBreak') {
        e.preventDefault();
        const r = pressEnter(model.current, sel.a, sel.z);
        model.current = r.model;
        latest.current.show(r.caret);
      } else if (e.inputType.startsWith('format')) e.preventDefault();
    };
    const select = () => document.activeElement === box && latest.current.report();
    box.addEventListener('beforeinput', before);
    document.addEventListener('selectionchange', select);
    return () => {
      box.removeEventListener('beforeinput', before);
      document.removeEventListener('selectionchange', select);
    };
  }, []);

  return (
    <div
      ref={el}
      className="sermon-text-input rich-edit"
      contentEditable
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      aria-label={ariaLabel || placeholder}
      data-placeholder={placeholder}
      autoCapitalize="sentences"
      onInput={(e) => sync(e.nativeEvent.isComposing)}
      onCompositionEnd={() => sync(false)}
      onBlur={() => onBlur?.(model.current.text)}
      // вставляется только обычный текст
      onPaste={(e) => {
        e.preventDefault();
        const ins = e.clipboardData.getData('text/plain').replace(/\r/g, '');
        const sel = getSel(el.current);
        if (!sel || !ins) return;
        model.current = splice(model.current, sel.a, sel.z, ins);
        show(sel.a + ins.length);
      }}
      onDrop={(e) => e.preventDefault()}
    />
  );
});

// Панель под полем своего текста: меню телефона над выделенными словами не закрывает кнопки
export function FmtBar({ editor, on }) {
  const button = (label, Icon, run, active) => (
    <button type="button" className={active ? 'on' : undefined} aria-pressed={active} aria-label={label} title={label} {...keep(run)}>
      <Icon size={17} />
    </button>
  );
  return (
    <div className="sermon-fmt">
      {button(t('Жирный'), Bold, () => editor.current?.toggle(BOLD), !!(on & BOLD))}
      {button(t('Курсив'), Italic, () => editor.current?.toggle(ITALIC), !!(on & ITALIC))}
      {button(t('Подчёркнутый'), Underline, () => editor.current?.toggle(UNDER), !!(on & UNDER))}
      {button(t('Выделить цветом'), Highlighter, () => editor.current?.toggle(MARK), !!(on & MARK))}
      {button(t('Маркированный список'), List, () => editor.current?.list(true))}
      {button(t('Нумерованный список'), ListOrdered, () => editor.current?.list(false))}
    </div>
  );
}

// Оформление стиха: слова выделяются обычным образом, под ними панель
export function VerseFormat({ marked, number, onChange, onDone }) {
  const el = useRef(null);
  const picked = useRef(null); // последнее выделение: нажатие по кнопке на телефоне может его снять
  const [sel, setPicked] = useState(null);
  const model = parseRich(marked);
  const body = richHtml(model);

  const choose = (s) => {
    picked.current = s;
    setPicked(s);
  };
  useEffect(() => {
    const select = () => {
      const s = getSel(el.current);
      if (s) choose(s.a === s.z ? null : s);
    };
    document.addEventListener('selectionchange', select);
    return () => document.removeEventListener('selectionchange', select);
  }, []);
  // после перерисовки выделение остаётся
  useLayoutEffect(() => {
    if (picked.current) setSel(el.current, picked.current.a, picked.current.z);
  }, [body]);

  const button = (label, Icon, bit) => {
    const active = !!sel && isOn(model, sel.a, sel.z, bit);
    return (
      <button type="button" className={active ? 'on' : undefined} aria-pressed={active} disabled={!sel} {...keep(() => picked.current && onChange(serializeRich(toggleRange(model, picked.current.a, picked.current.z, bit))))}>
        <Icon size={20} />
        <span>{label}</span>
      </button>
    );
  };
  return (
    <div className="sv-fmt">
      <div className="sermon-verse-text editing">
        {number != null && <sup className="sv-num">{number}</sup>}
        <span ref={el} className="sv-fmt-text" dangerouslySetInnerHTML={{ __html: body }} />
      </div>
      {!sel && <p className="part-hint">{t('Зажмите слово и выделите, что оформить.')}</p>}
      <div className="sv-fmt-bar">
        {button(t('Жирный'), Bold, BOLD)}
        {button(t('Курсив'), Italic, ITALIC)}
        {button(t('Подчеркнуть'), Underline, UNDER)}
        {button(t('Маркер'), Highlighter, MARK)}
        <button type="button" onClick={onDone}>
          <Check size={20} />
          <span>{t('Готово')}</span>
        </button>
      </div>
    </div>
  );
}
