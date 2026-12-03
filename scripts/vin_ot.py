"""Ветхий Завет (Септуагинта) подстрочника А. Винокурова — книги для модуля vin-interlinear (собирает build_vin.py).

Источники русских слов:
  * модуль «Библия, подстрочный перевод» (VIN-EL, 2015) для программы «Цитата из Библии» — 25 книг Ветхого Завета;
    архив data-src/vin/ph4/Bible_Russian_VIN-el_Strong.zip (скачивается с ph4.ru командой `python -I scripts/build_vin.py
    --fetch`); в файле каждое слово: греческое <font>русское</font> номер Стронга <m>морфология</m>;
  * страницы Азбуки веры (тот же перевод) — Товит, Иудифь, Послание Иеремии и Варух, которых в модуле нет.

Греческий текст — Свит (lxx-swete: общественное достояние, синодальная нумерация, номера Стронга). Перевод сделан с
Ральфса, нумерация у него своя, поэтому русские слова кладутся на слова Свита: для каждого стиха Свита берутся стихи
Винокурова, где больше всего тех же греческих слов (рядом с предыдущим найденным), и слова сопоставляются функцией
build_vin.align (по написанию, затем по номеру Стронга, затем похожие имена). Слово Свита без пары получает «·».
В модуле слово стиха Свита записано так же, как у Нового Завета: {русское|номер||греческое}, в порядке и числе слов Свита —
поэтому приложение может брать русское слово по номеру слова в стихе Свита.
"""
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
ITEM = re.compile(r"(.*?)<m>[^<]*</m>", re.S)
FONT = re.compile(r"<font[^>]*>(.*?)</font>", re.S)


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


def parse_el_book(text):
    """{(глава, стих): [(русское, номер, греческое)]} из файла книги модуля VIN-EL"""
    out = {}
    parts = H4.split(text)
    for i in range(1, len(parts) - 1, 2):
        ch = int(parts[i])
        for vm in VERSE.finditer(parts[i + 1]):
            words = []
            for im in ITEM.finditer(vm.group(2)):
                body = im.group(1)
                fm = FONT.search(body)
                rus = _clean(fm.group(1)) if fm else ""
                rest = _clean(FONT.sub(" ", body)).split()
                num = next((t for t in reversed(rest) if t.isdigit()), "")
                greek = " ".join(t for t in rest if not t.isdigit()).strip(V.PUNCT + " \"'")
                if greek:
                    words.append((rus, num, greek))
            out[(ch, int(vm.group(1)))] = words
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


def build_book(bid, sw_book, vin_rows, stats):
    keys = [Counter(V.norm_greek(w[2]) for w in ws) for _, ws in vin_rows]
    pos = {ref: i for i, (ref, _) in enumerate(vin_rows)}
    ptr = -1
    chapters = []
    for ci, ch in enumerate(sw_book["chapters"]):
        row = []
        for vi, text in enumerate(ch):
            sw = parse_swete(text)
            if not sw:
                row.append(text)
                continue
            need = Counter(V.norm_greek(w[0]) for w in sw)
            # кандидаты: тот же номер стиха и окрестность предыдущего найденного
            cand = set(range(max(0, ptr - 5), min(len(vin_rows), ptr + 40)))
            if (ci + 1, vi + 1) in pos:
                cand.add(pos[(ci + 1, vi + 1)])
            best, bs = None, 0.0
            for k in cand:
                s = sum((need & keys[k]).values())
                s -= 0.01 * abs(k - (ptr + 1))
                if s > bs:
                    best, bs = k, s
            if best is None or bs < max(1.0, len(sw) * 0.25):
                # не нашлось рядом — по всей книге
                for k in range(len(vin_rows)):
                    s = sum((need & keys[k]).values())
                    if s > bs:
                        best, bs = k, s
            picks = []
            if best is not None and bs >= max(1.0, len(sw) * 0.25):
                picks = [best]
                got = sum((need & keys[best]).values())
                # стих Свита может состоять из частей двух соседних стихов Ральфса
                for k in (best + 1, best - 1):
                    if 0 <= k < len(vin_rows) and got < len(sw) * 0.8:
                        extra = sum(((need - keys[best]) & keys[k]).values())
                        if extra >= 2:
                            picks.append(k)
                            got += extra
                ptr = max(picks)
            vin_words = [(r, n, g, "") for k in sorted(picks) for r, n, g in vin_rows[k][1]]
            res, _ = V.align([(g, n.lstrip("G") if n.startswith("G") else "", "") for g, n, _ in sw], vin_words) if vin_words else ([None] * len(sw), [])
            parts = []
            for (greek, num, after), k in zip(sw, res):
                rus = "·"
                if k is not None:
                    r = vin_words[k][0]
                    while len(r) > 1 and r[-1] in ",.;:··;!?":
                        r = r[:-1]
                    rus = r.replace("{", "(").replace("}", ")").replace("|", "/") or "·"
                stats["words"] += 1
                stats["ru"] += rus != "·"
                parts.append("{" + f"{rus}|{num}||{greek}" + "}" + after)
            row.append("".join(parts).strip())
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
        st = {"words": 0, "ru": 0}
        chapters = build_book(bid, sw[bid], vin[bid], st)
        info = bookinfo[bid]
        out.append({"id": bid, "number": info["number"], "name": info["name"], "short": info["short"], "chapters": chapters})
        print(f"  {bid}: слов Свита {st['words']}, с русским словом {st['ru'] / max(1, st['words']):.1%}")
    return out
