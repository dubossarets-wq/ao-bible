"""Слова Септуагинты без номера Стронга: леммы, расширенные номера и значения (первый шаг сборки «Лемм Септуагинты»).

Модуль «Септуагинта (Свит)» (lxx-swete) строится scripts/build_lxx.py; у слов, которых нет в Новом Завете, номера Стронга
нет (6,8 % слов: имена, «ἀκατασκεύαστος», «διάψαλμα»…). Здесь для этих слов:
  • лемма — та же, что получает build_lxx.lemmatize (по леммам Open Scriptures, CC BY 4.0);
  • номер — расширенный Стронг STEP Bible (TBESG, CC BY; номера выше 5624, в основном имена и слова Септуагинты), если лемма
    там есть; иначе собственный номер «L0001…» (по убыванию частоты — стабильный порядок при пересборке из тех же данных);
  • английское значение — из LSJ (Perseus, CC BY-SA 4.0; https://github.com/PerseusDL/lexica), короткая выжимка из первых
    переводов статьи; в статью словаря она идёт со ссылкой на источник.
Результат: data-src/lxx/lemmas.json — список лемм со счётчиками, формами, примерами и найденными значениями. Русские
значения (поле ru) добавляются следующим шагом (scripts/lxx_own_ru.py) и подмешиваются сюда же.

Запуск: python -I -X utf8 scripts/lxx_own_lemmas.py
"""
import collections
import html
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import build_lxx as B  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data-src" / "lxx"
OUT = SRC / "lemmas.json"
TBESG = ROOT / "data-src" / "extra" / "stepbible" / "TBESG - Translators Brief lexicon of Extended Strongs for Greek - STEPBible.org CC BY.txt"


def bare(w):
    return "".join(c for c in unicodedata.normalize("NFD", w) if unicodedata.category(c)[0] == "L").lower().replace("ς", "σ")


def load_tbesg():
    """(bare(лемма), имя ли) -> (номер, английское значение). Несколько слов в строке («α, Ἀλφα») — каждое отдельно.
    Имя — слово с заглавной буквы: «Ὢς» (имя) не должно получить номер слова «ὡς» (как), а вот «καὶ» в начале предложения —
    обычное слово, хотя и написано с заглавной (это решает доля заглавных форм слова в тексте)."""
    out = {}
    for line in open(TBESG, encoding="utf-8-sig"):
        r = line.rstrip("\n").split("\t")
        if len(r) < 8 or not re.match(r"^G\d+$", r[0]):
            continue
        num = int(r[0][1:])
        gloss = r[6].strip()
        for part in re.split(r"[,;]\s*", r[3]):
            part = part.strip()
            k = (bare(part), part[:1].isupper())
            if k[0] and (k not in out or num < int(out[k][0][1:]) and int(out[k][0][1:]) > 5624):
                out[k] = (f"G{num}", gloss)
    return out


TR = re.compile(r"<tr[^>]*>(.*?)</tr>", re.S)
ENTRY = re.compile(r"<entryFree(?=[\s>])([^>]*)>(.*?)</entryFree>", re.S)
KEY = re.compile(r'key="([^"]*)"')
TAG = re.compile(r"<[^>]+>")
# бета-код LSJ -> греческие буквы (знаки ударения и придыхания не нужны: сравниваем слова без них)
BETA = dict(zip("abgdezhqiklmncoprstufxyw", "αβγδεζηθικλμνξοπρστυφχψω"))


def beta_bare(key):
    return "".join(BETA.get(c, "") for c in key.lower()).replace("ς", "σ")


def load_lsj():
    """bare(заглавное слово) -> короткое английское значение (первые переводы статьи)."""
    out = {}
    for f in sorted((SRC / "lsj").glob("grc.lsj.perseus-eng*.xml")):
        text = f.read_text(encoding="utf-8", errors="replace")
        for m in ENTRY.finditer(text):
            km = KEY.search(m.group(1))
            if not km:
                continue
            head = beta_bare(km.group(1))
            if not head:
                continue
            trs = []
            for t in TR.findall(m.group(2)):
                s = html.unescape(TAG.sub("", t)).strip(" ,;:.")
                if s and s not in trs and len(s) < 60:
                    trs.append(s)
                if len(trs) >= 4:
                    break
            if trs:
                out.setdefault(head, "; ".join(trs[:3]))
    return out


def main():
    verses = B.load_swete(SRC)
    lem = B.lemmatize(verses, SRC)
    tb = load_tbesg()
    lsj = load_lsj()
    print(f"TBESG: {len(tb)} лемм; LSJ: {len(lsj)} статей", flush=True)

    stat = collections.OrderedDict()
    total = bound = 0
    for (bk, c, v), row in lem.items():
        for w, k, s in row:
            total += 1
            if s or not k:
                continue
            base = k.split(".")[0]
            key = bare(base)
            e = stat.setdefault(key, {"lemma": base, "count": 0, "caps": 0, "forms": collections.Counter(), "first": f"{bk} {c}:{v}"})
            e["count"] += 1
            e["caps"] += 1 if w[:1].isupper() else 0
            e["forms"][re.sub(r"[^\w]", "", w)] += 1
            bound += 1
    print(f"слов в тексте {total}, без номера {bound}, лемм {len(stat)}", flush=True)

    items = sorted(stat.values(), key=lambda e: (-e["count"], bare(e["lemma"])))
    out = []
    n_ext = n_own = n_lsj = 0
    for i, e in enumerate(items, 1):
        key = bare(e["lemma"])
        is_name = e["caps"] >= 0.6 * e["count"]
        t = tb.get((key, is_name))
        if t:
            num, en_t = t
            n_ext += 1
        else:
            num, en_t = f"L{i:04d}", ""
            n_own += 1
        en = lsj.get(key, "")
        if en:
            n_lsj += 1
        out.append({
            "id": num, "lemma": e["lemma"], "count": e["count"], "first": e["first"], "name": is_name,
            "forms": [f for f, _ in e["forms"].most_common(4)],
            "tbesg": en_t, "lsj": en,
        })
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"лемм: {len(out)}; с расширенным номером TBESG: {n_ext}; с собственным L: {n_own}; со значением LSJ: {n_lsj}")
    cover = sum(x["count"] for x in out if x["lsj"] or x["tbesg"])
    print(f"вхождений, у которых есть английское значение: {cover} из {bound} ({100 * cover // max(1, bound)} %)")


if __name__ == "__main__":
    main()
