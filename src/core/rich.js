// Оформление в проповеди. Хранится обычный текст с метками: **жирный**, *курсив*, __подчёркнутый__, ==маркер==;
// списки — строки, начинающиеся с «• » или «1. ». Метки не переходят на новую строку. Те же правила и тот же порядок
// меток, что в приложениях (RichMarkup на iPhone, rich_edit.dart на Android) — проповеди переносятся между ними.
export const BOLD = 1;
export const ITALIC = 2;
export const UNDER = 4;
export const MARK = 8;

// Метки по порядку проверки: «**» раньше «*»
const MARKERS = [['**', BOLD], ['__', UNDER], ['==', MARK], ['*', ITALIC]];
const LIST = /^(• |\d{1,3}\. )/gm;

// переводы строк и метки списков всегда без оформления: иначе «• » перестанет узнаваться
function clean(text, st) {
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') st[i] = 0;
  for (const m of text.matchAll(LIST)) st.fill(0, m.index, m.index + m[0].length);
  return st;
}

// Текст с метками → { text, st } (оформление каждого знака)
export function parseRich(marked) {
  const src = String(marked ?? '');
  // метка открывает оформление, только если дальше в этой же строке есть парная; иначе это обычный символ
  const later = (from, mk) => {
    const end = src.indexOf('\n', from);
    const k = src.indexOf(mk, from);
    return k >= 0 && (end < 0 || k < end);
  };
  let text = '';
  const st = [];
  let cur = 0;
  for (let p = 0; p < src.length; ) {
    if (src[p] === '\n') {
      text += '\n';
      st.push(0);
      cur = 0;
      p++;
      continue;
    }
    const hit = MARKERS.find(([mk, bit]) => src.startsWith(mk, p) && (cur & bit || later(p + mk.length, mk)));
    if (hit) {
      cur ^= hit[1];
      p += hit[0].length;
    } else {
      text += src[p];
      st.push(cur);
      p++;
    }
  }
  return { text, st: clean(text, st) };
}

// Обратно: метки там, где оформление меняется, и закрываются в конце каждой строки
export function serializeRich({ text, st }) {
  let out = '';
  let cur = 0;
  const to = (next) => {
    const ci = cur & ITALIC, ni = next & ITALIC;
    if (ci && !ni) out += '*';
    if ((cur ^ next) & BOLD) out += '**';
    if ((cur ^ next) & UNDER) out += '__';
    if ((cur ^ next) & MARK) out += '==';
    if (!ci && ni) out += '*';
    cur = next;
  };
  for (let i = 0; i < text.length; i++) {
    const s = text[i] === '\n' ? 0 : st[i];
    if (s !== cur) to(s);
    out += text[i];
  }
  to(0);
  return out;
}

// Куски с одинаковым оформлением: [{ t, b, i, u, m }]
export function runs({ text, st }) {
  const out = [];
  for (let i = 0, from = 0; i < text.length; i++) {
    if (i + 1 < text.length && st[i + 1] === st[from]) continue;
    const s = st[from];
    out.push({ t: text.slice(from, i + 1), b: !!(s & BOLD), i: !!(s & ITALIC), u: !!(s & UNDER), m: !!(s & MARK) });
    from = i + 1;
  }
  return out;
}
export const fmtParts = (marked) => runs(parseRich(marked));
export const plainFmt = (marked) => parseRich(marked).text;

export const escHtml = (x) => String(x ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const partHtml = (p) => {
  let h = escHtml(p.t);
  if (p.i) h = `<i>${h}</i>`;
  if (p.b) h = `<b>${h}</b>`;
  if (p.u) h = `<u>${h}</u>`;
  if (p.m) h = `<mark>${h}</mark>`;
  return h;
};
export const richHtml = (model) => runs(model).map(partHtml).join('');

// Замена куска [a, z) на ins; новые буквы — с оформлением bits (не задано — как заменённые или как буква слева)
export function splice(model, a, z, ins, bits) {
  const s = bits ?? (z > a ? model.st[a] : a > 0 ? model.st[a - 1] : 0);
  const text = model.text.slice(0, a) + ins + model.text.slice(z);
  const st = [...model.st.slice(0, a), ...Array(ins.length).fill(s || 0), ...model.st.slice(z)];
  return { text, st: clean(text, st) };
}

// Что изменилось после набора: курсор не даёт спутать, какая из одинаковых букв новая
export function applyTyped(model, text, caret, bits) {
  const a = model.text;
  const maxSuf = Math.min(a.length, text.length, text.length - caret);
  let suf = 0;
  while (suf < maxSuf && a[a.length - 1 - suf] === text[text.length - 1 - suf]) suf++;
  let pre = 0;
  while (pre < Math.min(a.length, text.length) - suf && a[pre] === text[pre]) pre++;
  return splice(model, pre, a.length - suf, text.slice(pre, text.length - suf), bits);
}

export function isOn(model, a, z, bit) {
  if (a === z) return !!((a > 0 ? model.st[a - 1] : 0) & bit);
  for (let i = a; i < z; i++) if (model.text[i] !== '\n' && !(model.st[i] & bit)) return false;
  return true;
}

// Выделение оформляется целиком; если уже всё оформлено — снимается
export function toggleRange(model, a, z, bit) {
  const on = !isOn(model, a, z, bit);
  const st = model.st.map((s, i) => (i < a || i >= z ? s : on ? s | bit : s & ~bit));
  return { text: model.text, st: clean(model.text, st) };
}

// Список: строки выделения получают «• » или номера; если уже все такие — метки снимаются
export function toggleList(model, a, z, bullet) {
  const t0 = model.text;
  const start = a <= 0 ? 0 : t0.lastIndexOf('\n', a - 1) + 1;
  let end = t0.indexOf('\n', z);
  if (end < 0) end = t0.length;
  const lines = t0.slice(start, end).split('\n');
  const kind = bullet ? /^• / : /^\d{1,3}\. /;
  const all = lines.every((l) => kind.test(l));
  let out = '';
  const st = [];
  let at = start;
  lines.forEach((line, i) => {
    if (i) {
      out += '\n';
      st.push(0);
    }
    const old = line.match(/^(• |\d{1,3}\. )/)?.[0].length || 0;
    const mark = all ? '' : bullet ? '• ' : `${i + 1}. `;
    out += mark + line.slice(old);
    st.push(...Array(mark.length).fill(0), ...model.st.slice(at + old, at + line.length));
    at += line.length + 1;
  });
  const text = t0.slice(0, start) + out + t0.slice(end);
  return { model: { text, st: [...model.st.slice(0, start), ...st, ...model.st.slice(end)] }, caret: start + out.length };
}

// Enter: в списке следующая строка получает «• » или следующий номер; на пустом пункте — выход из списка
export function pressEnter(model, a, z) {
  const m0 = splice(model, a, z, '');
  const start = a <= 0 ? 0 : m0.text.lastIndexOf('\n', a - 1) + 1;
  const mk = m0.text.slice(start, a).match(/^(• |(\d{1,3})\. )/);
  if (mk) {
    let end = m0.text.indexOf('\n', a);
    if (end < 0) end = m0.text.length;
    if (!m0.text.slice(start + mk[0].length, end).trim()) return { model: splice(m0, start, start + mk[0].length, ''), caret: start };
  }
  const next = mk ? (mk[2] ? `${Number(mk[2]) + 1}. ` : '• ') : '';
  return { model: splice(m0, a, a, `\n${next}`, 0), caret: a + 1 + next.length };
}
