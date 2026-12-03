"""Старые русские переводы с ph4.ru (общественное достояние) -> модули-Библии aob-module.

Запуск:  python -I -X utf8 scripts/build_ph4.py [fetch] [build] [--write]
  fetch — скачать архивы модулей «Цитаты из Библии» в data-src/ph4/ (пауза 1,5 с);
  build — разобрать и показать отчёт (сколько глав и стихов против синодального);
  --write — записать модули в public/modules/ и каталог.

Берём только переводы, авторы которых умерли давно (XVIII — начало XX в.). Современные переводы с того же сайта
защищены авторским правом и не берутся. Дореформенная орфография переводится в современную (ru_old_orth).
Стихи — по номеру в начале абзаца; абзац без номера присоединяется к предыдущему стиху.
"""
import html
import json
import re
import sys
import time
import urllib.request
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_ru_old import RST, RSTDC, SYN_COUNTS, book_obj, make_module  # noqa: E402
from extra_lib import merge_catalog, write_module  # noqa: E402
from ru_old_orth import modernize  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data-src" / "ph4"
UA = "Kolos/1.0"

NAMES = {
    "бытие": "Gen", "брейшит": "Gen", "бырэйшит": "Gen", "исход": "Exod", "шемот": "Exod", "шмот": "Exod",
    "левит": "Lev", "левитов": "Lev", "ваикра": "Lev", "числа": "Num", "бымидбар": "Num", "бемидбар": "Num",
    "второзаконие": "Deut", "дыварим": "Deut", "дварим": "Deut", "иисус навин": "Josh", "судьи": "Judg",
    "книга судей": "Judg", "руфь": "Ruth", "1 царств": "1Sam", "1-я царств": "1Sam", "1-я книга царств": "1Sam",
    "1-я книга самуилова": "1Sam", "2 царств": "2Sam", "2-я царств": "2Sam", "2-я книга самуилова": "2Sam",
    "3 царств": "1Kgs", "3-я царств": "1Kgs", "1-я книга царей": "1Kgs", "4 царств": "2Kgs", "4-я царств": "2Kgs",
    "2-я книга царей": "2Kgs", "1 паралипоменон": "1Chr", "1-я паралипоменон": "1Chr", "2 паралипоменон": "2Chr",
    "2-я паралипоменон": "2Chr", "ездра": "Ezra", "эздра": "Ezra", "неемия": "Neh", "нехемiя": "Neh",
    "есфирь": "Esth", "естеръ": "Esth", "иов": "Job", "псалтирь": "Ps", "псалмы": "Ps", "притчи": "Prov",
    "екклесиаст": "Eccl", "екклисиаст": "Eccl", "песни песней": "Song", "песнь песней": "Song",
    "песня песней": "Song", "песня песней царя соломона": "Song", "премудрость иисуса, сына сирахова": "Sir",
    "исайя": "Isa", "исаия": "Isa", "плач иеремии": "Lam", "иезекииль": "Ezek", "даниил": "Dan", "осия": "Hos",
    "иоиль": "Joel", "амос": "Amos", "авдий": "Obad", "иона": "Jonah", "михей": "Mic", "наум": "Nah",
    "аввакум": "Hab", "софония": "Zeph", "аггей": "Hag", "захария": "Zech", "малахия": "Mal",
    "1-я книга маккавейская": "1Macc", "2-я книга маккавейская": "2Macc", "о маккавеях слово третье": "3Macc",
    "матфея": "Matt", "марка": "Mark", "луки": "Luke", "иоанна": "John", "деяния": "Acts", "иакова": "Jas",
    "1 петра": "1Pet", "2 петра": "2Pet", "1 иоанна": "1John", "2 иоанна": "2John", "3 иоанна": "3John",
    "иуды": "Jude", "римлянам": "Rom", "к римлянам": "Rom", "1 коринфянам": "1Cor", "2 коринфянам": "2Cor",
    "галатам": "Gal", "ефесянам": "Eph", "филиппийцам": "Phil", "колоссянам": "Col", "1 фессалоникийцам": "1Thess",
    "2 фессалоникийцам": "2Thess", "1 тимофею": "1Tim", "2 тимофею": "2Tim", "титу": "Titus", "филимону": "Phlm",
    "евреям": "Heb", "откровение": "Rev",
}

# id модуля, архив, название, полное название, автор, год
PLAN = [
    ("rus-zhukovsky", "NT_Russian_JKVSK", "Жуковский", "Новый Завет в переводе В. А. Жуковского", "В. А. Жуковский (1783–1852)", "1895"),
    ("rus-pavsky", "OT_Russian_PAVSK", "Павский", "Ветхий Завет в переводе Г. П. Павского", "Г. П. Павский (1787–1863)", "1864"),
    ("rus-porfiry", "OT_Russian_PRFR", "Порфирий", "Книги Ветхого Завета в переводе еп. Порфирия (Успенского)", "Еп. Порфирий (Успенский, 1804–1885)", "1876"),
    ("rus-spbda", "OT_Russian_SPDA", "СПбДА", "Книги Ветхого Завета в переводе Санкт-Петербургской духовной академии", "Санкт-Петербургская духовная академия", "1876"),
    ("rus-gulyaev", "B_Russian_GLV", "Гуляев", "Исторические книги Ветхого Завета в переводе М. С. Гуляева", "М. С. Гуляев (1828–1866)", "1866"),
    ("rus-maksimovich", "OT_Russian_Mxmvch", "Максимович", "Книги Ветхого Завета в переводе И. П. Максимовича", "И. П. Максимович (Руднев)", "1861"),
    ("rus-mandelstam", "Tora_Russian_MNDL", "Мандельштам", "Тора и Псалтирь в переводе Л. И. Мандельштама", "Л. И. Мандельштам (1819–1889)", "1862"),
    ("rus-steinberg", "Tora_Russian_Shteinberg", "Штейнберг", "Тора и Исаия в переводе О. Н. Штейнберга", "О. Н. Штейнберг (1830–1908)", "1914"),
    ("rus-vadim", "Tora_Russian_Vadim", "Вадим", "Пятикнижие в переводе Вадима (В. И. Кельсиева)", "В. И. Кельсиев (1835–1872)", "1860"),
    ("rus-hvolson", "B_Russian_Hvolson", "Хвольсон", "Книги Ветхого Завета в переводе Д. А. Хвольсона", "Д. А. Хвольсон (1819–1911)", "XIX в."),
    ("rus-levinson", "B_Russian_Levinson", "Левисон", "Пророки в переводе В. А. Левисона", "В. А. Левисон (1807–1869)", "XIX в."),
    ("rus-olesnitsky", "B_Russian_OLNK", "Олесницкий", "Исаия и Даниил в переводе А. А. Олесницкого", "А. А. Олесницкий (1842–1907)", "1873"),
    ("rus-gorsky", "B_Russian_GRSK", "Горский-Платонов", "Исход и Псалмы в переводе П. И. Горского-Платонова", "П. И. Горский-Платонов (1835–1904)", "1880–1890"),
    ("rus-agafangel", "B_Russian_AGFNGL", "Агафангел", "Иов и Сирах в переводе архиеп. Агафангела (Соловьёва)", "Архиеп. Агафангел (Соловьёв, 1812–1876)", "1861"),
    ("rus-blostein", "B_Russian_BLSTN", "Блоштейн", "Песнь песней в переводе А. Л. Блоштейна", "А. Л. Блоштейн", "1899"),
    ("rus-london-song", "B_Russian_London", "Лондонский", "Песнь песней, лондонское издание принца Л.-Л. Бонапарта", "Перевод изд. 1858 г.", "1858"),
]


def fetch():
    SRC.mkdir(parents=True, exist_ok=True)
    for _, zid, *_rest in PLAN:
        p = SRC / f"{zid}.zip"
        if p.exists() and p.stat().st_size > 1000:
            continue
        req = urllib.request.Request(f"https://www.ph4.ru/_dl.php?back=bbl&a={zid}&b=bq&c", headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=600) as r:
            p.write_bytes(r.read())
        time.sleep(1.5)


def dec(b):
    if b[:3] == b"\xef\xbb\xbf":
        return b[3:].decode("utf-8", "replace")
    try:
        return b.decode("utf-8")
    except UnicodeDecodeError:
        return b.decode("cp1251", "replace")


def plain(s):
    s = re.sub(r'<a [^>]*>\s*(?:<sup>)?\s*\[\d+\]\s*(?:</sup>)?\s*</a>', "", s, flags=re.I)  # знаки сносок
    s = re.sub(r"<br\s*/?>", " ", s, flags=re.I)
    s = re.sub(r"<[^>]*>", "", s)
    s = html.unescape(s).replace("\xa0", " ")
    s = re.sub(r"\[\d+\]", "", s)
    # особенности этих архивов: «ј» вместо ять, латинская i вместо і
    s = s.replace("ј", "ѣ").replace("Ј", "Ѣ")
    s = re.sub(r"(?<=[А-Яа-яѣѲѳѵ])i|i(?=[А-Яа-яѣѲѳѵ])", "і", s)
    s = re.sub(r"\bI(?=[а-яѣ])", "І", s)
    return re.sub(r"\s+", " ", s).strip()


ROMAN = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100}


def roman(s):
    n = prev = 0
    for ch in reversed(s):
        v = ROMAN[ch]
        n = n - v if v < prev else n + v
        prev = max(prev, v)
    return n


def chapter_no(head, fallback):
    h = plain(head).replace("І", "I").replace("і", "I").replace("Х", "X").replace("С", "C")
    m = re.search(r"\d+", h)
    if m:
        return int(m.group(0))
    m = re.search(r"\b([IVXLC]+)\b", h)
    return roman(m.group(1)) if m else fallback


def parse_book(text, chap_sign):
    """{глава: {стих: текст}}"""
    tag = re.match(r"<\s*(\w+)", chap_sign).group(1)
    parts = re.split(r"(?i)<%s\b[^>]*>" % tag, text)
    out = {}
    if len(parts) == 1:
        parts = ["", text]
    last = 0
    if len(parts) > 1 and len(re.findall(r"(?i)<p\b[^>]*>\s*(?:<b>)?\s*\d", parts[0])) >= 5:
        verses = split_plain(plain(re.sub(r"(?is)<center\b.*?</center>", " ", re.sub(r"(?i)<p\b[^>]*>|</p>", " ", parts[0]))))
        if verses:
            out[1], last = verses, 1
    for part in parts[1:]:
        m = re.match(r"(?is)(.*?)</%s>(.*)" % tag, part)
        head, body = (m.group(1), m.group(2)) if m else (part.split("\n", 1)[0], part.split("\n", 1)[-1])
        ch = chapter_no(head, last + 1)
        last = ch
        verses, cur = out.get(ch, {}), 0
        for para in re.split(r"(?i)<p\b[^>]*>|</p>", body):
            t = plain(para)
            if not t:
                continue
            vm = re.match(r"^(\d{1,3})\s*[\.\)]?\s*(?!\d)(.*)$", t)
            if vm and (int(vm.group(1)) >= cur or int(vm.group(1)) == 1) and int(vm.group(1)) <= 180:
                cur = int(vm.group(1))
                verses[cur] = (verses.get(cur, "") + " " + vm.group(2)).strip()
            elif cur:
                verses[cur] = (verses[cur] + " " + t).strip()
        if verses:
            out[ch] = verses
    return out


def real_names(z):
    """имя файла внутри архива -> запись; русские имена в этих архивах записаны в кодировке DOS (cp866)"""
    out = {}
    for info in z.infolist():
        name = info.filename
        if not info.flag_bits & 0x800:
            try:
                name = name.encode("cp437").decode("cp866")
            except UnicodeError:
                pass
        out[name.rsplit("/", 1)[-1].lower()] = info.filename
    return out


# начало примечаний под главой: всё дальше — не текст перевода
NOTES = (r'(?i)<hr\b|-{8,}\s*(?:<[^>]*>\s*)*(?:\[1\]|1\))|<h6\b|<b>\s*Прим.{1,2}чан|<a name="\d+"\s*>\s*<a href'
         r'|<p[^>]*>\s*<font color="?red"?>\s*\d+\s*</font>[ 	]*(?=[А-ЯѢІ«])')


def split_plain(t):
    """{стих: текст} из сплошного текста главы: номера стихов идут по порядку"""

    def find(n, start):
        return re.compile(r"(?<![\w\d,:\-–])%d(?!\d)\s*[\.\)]?\s*(?=[А-Яа-яЁёѢѣѲѳѴѵІіA-Z«\"„\(\[—–])" % n).search(t, start)

    marks, cur, pos = [], 0, 0
    while cur < 180:
        found = [(m.start(), n, m) for n in range(cur + 1, cur + 5) if (m := find(n, pos))]
        if not found:
            break
        nxt = next((f for f in found if f[1] == cur + 1), None)
        # следующий по счёту, если он не дальше следующего за ним; иначе стих пропущен или слит с соседним
        after = [f for f in found if f[1] > cur + 1]
        if nxt is None or (after and after[0][0] < nxt[0] and nxt[0] - after[0][0] > 1500):
            nxt = min(after)
        _, cur, m = nxt
        marks.append((cur, m.start(), m.end()))
        pos = m.end()
    verses = {}
    for i, (n, a, b) in enumerate(marks):
        end = marks[i + 1][1] if i + 1 < len(marks) else len(t)
        verses[n] = t[b:end].strip()
    if marks and marks[0][0] == 2 and len(t[: marks[0][1]].strip()) > 20:
        verses[1] = t[: marks[0][1]].strip()  # первый стих напечатан без номера
    return verses


def inline_verses(segment):
    """список глав из куска между «<H2»: обычно одна; две, если в источнике потерян разделитель"""
    s = re.sub(r'(?is)<font[^>]*color[^>]*>\s*\d+\s*</font>', "", re.split(NOTES, segment)[0])  # знаки сносок
    s = re.sub(r"(?is)<sup>\s*\[?\d+\]?\s*\)?\s*</sup>", "", s)
    s = re.sub(r"(?is)<(center|h3|h4|h5)\b[^>]*>.*?</\1>", " ", s)  # подзаголовки
    s = re.sub(r"(?i)<p\b[^>]*>|</p>", " ", s)
    t = plain(s)
    t = re.sub(r"\s*-{5,}\s*$", "", t)
    cut = re.search(r"-{20,}", t)
    if cut and cut.start() > len(t) // 3:
        t = t[: cut.start()].strip()
    verses = split_plain(t)
    # нумерация внутри куска началась заново — в источнике потерян разделитель глав
    for n in sorted(verses):
        if len(verses[n]) < 900:
            continue
        first = re.search(r"(?<![\w\d])1\s*[\.\)]\s*(?=[А-ЯѢІ«\"])", verses[n])
        if first and len(split_plain(verses[n][first.start():])) >= 3:
            at = t.find(verses[n][first.start():][:80])
            if at > 0:
                return [split_plain(t[:at]), split_plain(t[at:])]
    return [verses]


def stems(texts):
    return {w[:5] for w in re.findall(r"[а-яё]{4,}", modernize(" ".join(texts)).lower())}


def syn_stems(bid):
    book = next((b for b in RST["books"] if b["id"] == bid), None) or next(b for b in RSTDC["books"] if b["id"] == bid)
    return [stems([re.sub(r"\{([^|{}]*)\|[^{}]*\}", r"\1", v) for v in ch]) for ch in book["chapters"]]


def sim(a, b):
    return len(a & b) / max(1, len(a | b))


def align(segs, ref):
    """{номер главы: стихи}: куски по порядку ставятся на те главы синодального, на которые похожи словами"""
    st = [stems(v.values()) for v in segs]
    K, C = len(segs), len(ref)
    score = [[sim(st[k], ref[c]) for c in range(C)] for k in range(K)]
    best = [[0.0] * (C + 1) for _ in range(K + 1)]
    step = [[""] * (C + 1) for _ in range(K + 1)]
    for k in range(1, K + 1):
        for c in range(1, C + 1):
            options = [(best[k - 1][c], "k"), (best[k][c - 1], "c")]
            x = score[k - 1][c - 1]
            if x >= 0.04:
                options.append((best[k - 1][c - 1] + x - 0.03 + (0.02 if c - 1 in (k - 1, k - 2) else 0), "t"))
            best[k][c], step[k][c] = max(options)
    out, k, c = {}, K, C
    while k and c:
        if step[k][c] == "t":
            out[c] = segs[k - 1]
            k, c = k - 1, c - 1
        elif step[k][c] == "k":
            k -= 1
        else:
            c -= 1
    return out


def heb_psalms(by_heb):
    """псалмы с еврейской нумерацией -> синодальная (стихи объединяемых и делимых псалмов перенумеровываются)"""
    out = {}

    def put(n, verses, shift=0):
        out.setdefault(n, {}).update({v + shift: t for v, t in verses.items()})

    for h, vs in sorted(by_heb.items()):
        if h <= 9:
            put(h, vs)
        elif h == 10:
            put(9, vs, max(out.get(9, {0: ""})) if out.get(9) else 21)
        elif 11 <= h <= 113:
            put(h - 1, vs)
        elif h == 114:
            put(113, vs)
        elif h == 115:
            put(113, vs, 8)
        elif h == 116:
            put(114, {v: t for v, t in vs.items() if v <= 9})
            put(115, {v - 9: t for v, t in vs.items() if v > 9})
        elif 117 <= h <= 146:
            put(h - 1, vs)
        elif h == 147:
            put(146, {v: t for v, t in vs.items() if v <= 11})
            put(147, {v - 11: t for v, t in vs.items() if v > 11})
        else:
            put(h, vs)
    return out


def psalms(segs, ref):
    """номер псалма — порядковый номер куска; выбирается нумерация и наличие предисловия, при которых слова сходятся"""
    best = None
    for skip in (0, 1):
        numbered = {i + 1: v for i, v in enumerate(segs[skip:]) if len(v) >= 2}
        for chmap in (numbered, heb_psalms(numbered)):
            total = sum(sim(stems(v.values()), ref[n - 1]) for n, v in chmap.items() if n <= len(ref))
            if best is None or total > best[0]:
                best = (total, chmap)
    return best[1]


def renumber_psalms(chmap):
    ref = syn_stems("Ps")

    def total(m):
        return sum(sim(stems(v.values()), ref[n - 1]) for n, v in m.items() if 0 < n <= len(ref))

    return max((chmap, heb_psalms(chmap)), key=total)


def parse_h2(text, bid):
    """{глава: {стих: текст}} для файлов, где каждая глава начинается с «<H2»"""
    parts = re.split(r"(?i)<h2\b[^>\r\n<]*>?", text)[1:] or [text]
    if bid == "Ps":
        return psalms([inline_verses(x)[0] for x in parts], syn_stems(bid))
    segs = [v for x in parts for v in inline_verses(x) if len(v) >= 2]
    return align(segs, syn_stems(bid))


def build_module(mid, zid, name, title, author, year):
    z = zipfile.ZipFile(SRC / f"{zid}.zip")
    ini_name = [n for n in z.namelist() if n.lower().endswith("bibleqt.ini")][0]
    ini = dec(z.read(ini_name))
    chap_sign = re.search(r"^\s*ChapterSign\s*=\s*(.*)$", ini, re.M | re.I).group(1).strip()
    names = real_names(z)
    books, notes = [], []
    for path, full in re.findall(r"PathName\s*=\s*([^\r\n]+?)\s*\r?\n\s*FullName\s*=\s*([^\r\n]*)", ini):
        key = re.sub(r"\s*\(.*\)", "", full.strip()).strip(" .").lower()
        bid = NAMES.get(key)
        if not bid:
            continue
        real = names.get(path.strip().lower())
        if not real or bid not in SYN_COUNTS:
            notes.append(f"{bid}: " + ("нет файла" if not real else "нет в счёте стихов"))
            continue
        text = dec(z.read(real))
        chmap = parse_h2(text, bid) if re.match(r"(?i)<h2", chap_sign) else parse_book(text, chap_sign)
        if bid == "Ps" and not re.match(r"(?i)<h2", chap_sign):
            chmap = renumber_psalms(chmap)
        syn = SYN_COUNTS[bid]
        chapters, have, expected = [], 0, 0
        for c in range(1, len(syn) + 1):
            vm = {v: t for v, t in chmap.get(c, {}).items() if v <= syn[c - 1] + 8}
            if not vm:
                chapters.append([])
                continue
            row = [modernize(vm.get(v, "")) for v in range(1, max(max(vm), 1) + 1)]
            have += sum(1 for x in row if x)
            expected += syn[c - 1]
            chapters.append(row)
        nch = sum(1 for c in chapters if c)
        ratio = have / expected if expected else 0
        notes.append(f"{bid}: глав {nch}/{len(syn)}, стихов в них {ratio:.0%}")
        if nch and ratio >= 0.7:
            while chapters and not chapters[-1]:
                chapters.pop()
            books.append(book_obj(bid, chapters))
    mod = make_module(
        mid, name, title,
        f"{title}. Перевод издания XIX — начала XX века (общественное достояние); текст приведён к современной орфографии. "
        "Здесь только те книги и главы, что есть в источнике; нумерация стихов местами отличается от синодальной.",
        author, "Модуль «Цитата из Библии», ph4.ru", "Public Domain (издание XIX — начала XX века)", books, version=year)
    return mod, notes


def main(args):
    if "fetch" in args:
        fetch()
    entries = []
    for row in PLAN:
        mod, notes = build_module(*row)
        n = sum(len(c) for b in mod["books"] for c in b["chapters"])
        print(f"== {row[0]}: книг {len(mod['books'])}, стихов {n}")
        print("   " + "; ".join(notes))
        if mod["books"] and n >= 50:
            if "--write" in args:
                entries.append(write_module(mod))
    if entries:
        merge_catalog(entries, in_place=True)
        approved = ROOT / "scripts" / "approved-modules.json"
        a = json.loads(approved.read_text(encoding="utf-8"))
        a["ids"] += [e["id"] for e in entries if e["id"] not in a["ids"]]
        approved.write_text(json.dumps(a, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1:])
