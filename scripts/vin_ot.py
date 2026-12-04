"""Ветхий Завет (Септуагинта) подстрочника А. Винокурова — книги для модуля vin-interlinear (собирает build_vin.py).

Источники (тот же перевод, что на bible.by/vin):
  * модуль «Библия, подстрочный перевод» (VIN-EL, 2015) для программы «Цитата из Библии» — 25 книг Ветхого Завета;
    архив data-src/vin/ph4/Bible_Russian_VIN-el_Strong.zip (скачивается с ph4.ru командой `python -I scripts/build_vin.py
    --fetch`); в файле: греческое слово, русское в <font> (бывает из нескольких кусков), номер Стронга, <m>разбор</m>;
  * страницы Азбуки веры (тот же перевод) — Товит, Иудифь, Послание Иеремии и Варух, которых в модуле нет.

Слова идут КАК У ВИНОКУРОВА: его греческий текст (Ральфс), его порядок, его русские слова и номера. Меняется только
разбивка на стихи — по синодальной нумерации: она берётся из Свита (lxx-swete), для каждого стиха Свита находятся стихи
Винокурова с теми же греческими словами. Каждое слово Винокурова попадает ровно в один стих. Морфологический разбор
(данные CATSS) в модуль не берётся.
Запись слова та же, что у Нового Завета: {русское|G<номер>||греческое}; номера у слова может не быть.
"""
import difflib
import json
import re
import urllib.request
import zipfile
from collections import Counter
from pathlib import Path

import build_vin as V

ROOT = Path(__file__).resolve().parent.parent
MOD = ROOT / "public" / "modules"
PH4 = ROOT / "data-src" / "vin" / "ph4"
VIN_EL = PH4 / "Bible_Russian_VIN-el_Strong.zip"
VIN_EL_URL = "https://www.ph4.ru/_dl.php?back=bbl&a=Bible_Russian_VIN-el_Strong&b=bq&c"

# номер файла в модуле -> id книги
FILES = {
    "01": "Gen", "02": "Exod", "03": "Lev", "04": "Num", "05": "Deut", "08": "Ruth", "15": "Ezra", "17": "Esth",
    "21": "Eccl", "22": "Song", "23": "Isa", "25": "Lam", "27": "Dan", "28": "Hos", "29": "Joel", "30": "Amos",
    "31": "Obad", "32": "Jonah", "33": "Mic", "34": "Nah", "35": "Hab", "36": "Zeph", "37": "Hag", "38": "Zech",
    "39": "Mal",
}
# книги только на Азбуке веры: id -> код страницы
AZ_ONLY = {"Tob": "Tov", "Jdt": "Judf", "EpJer": "pJer", "Bar": "Bar"}

SW_TOKEN = re.compile(r"\{([^|{}]*)\|([^{}]*)\}([^{]*)")
H4 = re.compile(r"<h4>\s*(\d+)\s*</h4>")
VERSE = re.compile(r"<p><sup>(\d+)</sup>(.*?)(?=<p><sup>|\Z)", re.S)
PIECE = re.compile(r"(<font[^>]*>.*?</font>|<m>.*?</m>)", re.S)


def fetch():
    if VIN_EL.exists() and VIN_EL.stat().st_size > 1_000_000:
        pass
    else:
        PH4.mkdir(parents=True, exist_ok=True)
        req = urllib.request.Request(VIN_EL_URL, headers={"User-Agent": V.UA})
        with urllib.request.urlopen(req, timeout=600) as r:
            VIN_EL.write_bytes(r.read())
    sw = {b["id"]: b for b in json.loads((MOD / "lxx-swete.json").read_text(encoding="utf-8"))["books"]}
    for bid, code in AZ_ONLY.items():
        for ch in range(1, len(sw[bid]["chapters"]) + 1):
            V.fetch(code, ch)


def _clean(s):
    return re.sub(r"\s+", " ", V.html.unescape(re.sub(r"<[^>]+>", " ", s))).strip()


def parse_el_words(body):
    """[(русское, номер, греческое)] из разметки стиха. Слово — это греческое слово вне тегов; за ним русские куски,
    номер и разбор. Разбора и номера у слова может не быть, поэтому новое греческое слово тоже закрывает прежнее."""
    words, cur = [], None  # cur = [русские куски, номер, греческое]

    def flush():
        if cur:
            words.append((" ".join(filter(None, cur[0])), cur[1], cur[2]))

    for piece in PIECE.split(body):
        if piece.startswith("<font"):
            if cur:
                cur[0].append(_clean(piece))
        elif piece.startswith("<m>"):
            flush()
            cur = None
        else:
            for t in _clean(piece).split():
                bare = t.strip(V.PUNCT + " \"'")
                if bare.isdigit():
                    if cur:
                        cur[1] = bare
                elif re.search(r"[^\W\d_]", bare):
                    flush()
                    cur = [[], "", bare]
    flush()
    return words


def parse_el_book(text):
    """{(глава, стих): [(русское, номер, греческое)]} из файла книги модуля VIN-EL"""
    out = {}
    # ударение, оставшееся за закрывающим тегом, возвращаем внутрь русского слова
    text = re.sub(r"</font>([\u0300-\u036f]+)", r"\1</font>", text)
    parts = H4.split(text)
    for i in range(1, len(parts) - 1, 2):
        ch = int(parts[i])
        for vm in VERSE.finditer(parts[i + 1]):
            out[(ch, int(vm.group(1)))] = parse_el_words(vm.group(2))
    return out


def load_vin():
    """{id книги: [((глава, стих), [(русское, номер, греческое)])] по порядку}"""
    books = {}
    with zipfile.ZipFile(VIN_EL) as z:
        for name in z.namelist():
            m = re.search(r"/(\d\d)_[^/]+\.htm$", name)
            if not m or m.group(1) not in FILES:
                continue
            raw = z.read(name)
            text = raw.decode("utf-8-sig", errors="replace")
            books[FILES[m.group(1)]] = sorted(parse_el_book(text).items())
    sw = {b["id"]: b for b in json.loads((MOD / "lxx-swete.json").read_text(encoding="utf-8"))["books"]}
    for bid, code in AZ_ONLY.items():
        rows = []
        for ch in range(1, len(sw[bid]["chapters"]) + 1):
            p = V.cache_path(code, ch)
            if not p.exists():
                continue
            for v, ws in sorted(V.parse_chapter(p.read_text(encoding="utf-8")).items()):
                rows.append(((ch, v), [(r, n, g) for r, n, g, _ in ws]))
        books[bid] = rows
    return books


def parse_swete(text):
    """[(греческое, номер Стронга (G…/L…), текст после слова)]"""
    return [(m.group(1), m.group(2).split()[0] if m.group(2) else "", m.group(3)) for m in SW_TOKEN.finditer(text)]


def key(greek):
    """Написание для сравнения изданий: без ударений, «ει» как «ι» (имена у Свита и Ральфса пишутся по-разному)"""
    return V.norm_greek(greek).replace("ει", "ι")


def match_verses(sw_book, vin_rows):
    """{номер строки Винокурова: [стихи Свита (глава, стих), в которых есть её слова]}. Ищем по всей книге: местами
    порядок стихов у Ральфса другой; из равных по сходству берётся ближайший к предыдущему найденному."""
    keys = [Counter(key(w[2]) for w in ws) for _, ws in vin_rows]
    size = [max(1, sum(k.values())) for k in keys]
    owners, ptr = {}, -1
    verses = {}
    for ci, ch in enumerate(sw_book["chapters"]):
        for vi, text in enumerate(ch):
            need = Counter(key(w[0]) for w in parse_swete(text))
            if need:
                verses[(ci, vi)] = need
    for ref, need in verses.items():
        n = sum(need.values())
        best, bs, common = None, 0.0, 0
        for k in range(len(vin_rows)):
            c = sum((need & keys[k]).values())
            if not c:
                continue
            score = 2 * c / (n + size[k]) - 0.00002 * abs(k - (ptr + 1))
            if vin_rows[k][0] == (ref[0] + 1, ref[1] + 1):
                score += 0.03
            if score > bs:
                best, bs, common = k, score, c
        if best is None or (bs < 0.3 and common < n * 0.5):
            continue
        picks = [best]
        # стих Свита может состоять из частей двух соседних стихов Ральфса
        for k in (best + 1, best - 1):
            if 0 <= k < len(vin_rows) and common < n * 0.8:
                extra = sum(((need - keys[best]) & keys[k]).values())
                if extra >= max(3, n * 0.2):
                    picks.append(k)
                    common += extra
        for k in picks:
            owners.setdefault(k, []).append(ref)
        ptr = max(picks)
    # строки, не выбранные ни одним стихом (второй стих Ральфса внутри одного стиха Свита): ищем стих, где их слова
    for k in range(len(vin_rows)):
        if k in owners:
            continue
        found = max(verses, key=lambda ref: (sum((verses[ref] & keys[k]).values()), ref[0] + 1 == vin_rows[k][0][0]), default=None)
        if found and sum((verses[found] & keys[k]).values()) >= size[k] * 0.6:
            owners[k] = [found]
    return owners


def split_row(words, verses, sw_book):
    """В какой из стихов Свита идёт каждое слово строки, которую делят несколько стихов"""
    flat = [(key(w[0]), ref) for ref in verses for w in parse_swete(sw_book["chapters"][ref[0]][ref[1]])]
    a = [key(w[2]) for w in words]
    dest = [None] * len(words)
    for m in difflib.SequenceMatcher(None, a, [g for g, _ in flat], autojunk=False).get_matching_blocks():
        for k in range(m.size):
            dest[m.a + k] = flat[m.b + k][1]
    last = next((d for d in dest if d is not None), verses[0])
    for i, d in enumerate(dest):
        if d is None:
            dest[i] = last
        else:
            last = d
    return dest


def build_book(bid, sw_book, vin_rows, stats):
    owners = match_verses(sw_book, vin_rows)
    taken = {ref for refs in owners.values() for ref in refs}
    out, prev = {}, (0, 0)
    for k, (ref, words) in enumerate(vin_rows):
        verses = sorted(owners.get(k, []))
        if not verses:  # стиха нет в Свите: свой номер, если он свободен, иначе — к предыдущему
            own = (ref[0] - 1, ref[1] - 1)
            free = own not in taken and own[0] < len(sw_book["chapters"]) and own[1] < len(sw_book["chapters"][own[0]])
            verses = [own if free else prev]
            stats["loose"] += 1
        dest = [verses[0]] * len(words) if len(verses) == 1 else split_row(words, verses, sw_book)
        for word, d in zip(words, dest):
            out.setdefault(d, []).append(word)
            prev = d
    chapters = []
    for ci, ch in enumerate(sw_book["chapters"]):
        row = []
        for vi, text in enumerate(ch):
            words = out.get((ci, vi), [])
            stats["words"] += len(words)
            stats["ru"] += sum(1 for r, _, _ in words if r)
            sw = Counter(key(w[0]) for w in parse_swete(text))
            if sw:
                stats["verses"] += 1
                same = sum((sw & Counter(key(w[2]) for w in words)).values())
                if same < sum(sw.values()) * 0.5:
                    stats["odd"].append(f"{ci + 1}:{vi + 1}")
            row.append(V.verse_text([(r, n, g, "") for r, n, g in words]))
        chapters.append(row)
    return chapters


def books(bookinfo):
    """Книги Ветхого Завета модуля (в синодальной нумерации Свита), печатает покрытие"""
    if not VIN_EL.exists():
        raise SystemExit(f"нет {VIN_EL}; запустите build_vin.py --fetch")
    sw = {b["id"]: b for b in json.loads((MOD / "lxx-swete.json").read_text(encoding="utf-8"))["books"]}
    vin = load_vin()
    order = [b["id"] for b in sw.values()]
    out = []
    for bid in sorted(vin, key=order.index):
        if not vin[bid]:
            print(f"  {bid}: нет текста")
            continue
        st = {"words": 0, "ru": 0, "verses": 0, "loose": 0, "odd": []}
        chapters = build_book(bid, sw[bid], vin[bid], st)
        info = bookinfo[bid]
        out.append({"id": bid, "number": info["number"], "name": info["name"], "short": info["short"], "chapters": chapters})
        total = sum(len(ws) for _, ws in vin[bid])
        assert st["words"] == total, f"{bid}: слов Винокурова {total}, в модуле {st['words']}"
        print(f"  {bid}: слов {st['words']}, с русским {st['ru'] / max(1, st['words']):.1%}; стихов {st['verses']}, "
              f"сомнительных {len(st['odd'])} {st['odd'][:6]}; строк без пары {st['loose']}")
    return out
