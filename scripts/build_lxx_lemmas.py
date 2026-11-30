"""Модуль «Леммы Септуагинты» (public/modules/lxx-lemmas.json и .gz): статьи для слов Септуагинты, которых нет в словаре Стронга
(имена, «ἀκατασκεύαστος», «διάψαλμα»…). Ключи — те же номера, что стоят у слов в модуле lxx-swete:
«G6000…» (расширенный Стронг STEP Bible, TBESG) и «L0001…» (собственные номера AO Bible).

Источники:
  • data-src/lxx/lemmas.json — леммы, номера, английские значения (scripts/lxx_own_lemmas.py);
  • data-src/lxx/ru/out-NN.json — русские значения (составлены для AO Bible, scripts/… агентом с проверкой выборкой);
  • английские значения — LSJ (Perseus Digital Library, CC BY-SA 4.0; https://github.com/PerseusDL/lexica; сайт https://lsj.gr)
    и TBESG (STEP Bible, CC BY 4.0).
Статья: lemma, xlit (латиницей), definition (русское значение), derivation («LSJ: …» / «STEP Bible: …» — английское значение
с указанием источника; у имён — без LSJ, там у омонимов бывают чужие значения).

Запуск: python -I -X utf8 scripts/build_lxx_lemmas.py
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from extra_lib import merge_catalog, write_module  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data-src" / "lxx"
APPROVED = ROOT / "scripts" / "approved-modules.json"
MID = "lxx-lemmas"

LAT = {"α": "a", "β": "b", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "ē", "θ": "th", "ι": "i", "κ": "k", "λ": "l",
       "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "ph",
       "χ": "ch", "ψ": "ps", "ω": "ō"}


def xlit(w):
    out = ""
    for c in unicodedata.normalize("NFD", w.lower()):
        if unicodedata.category(c)[0] != "L":
            continue
        out += LAT.get(c, c)
    out = out.replace("gg", "ng").replace("gk", "nk").replace("gx", "nx").replace("gch", "nch")
    return out


def main():
    lemmas = json.loads((SRC / "lemmas.json").read_text(encoding="utf-8"))
    # русские значения привязаны к лемме (а не к номеру: номера L… могут сдвинуться при пересборке лемм)
    ru = {}
    for f in sorted((SRC / "ru").glob("out-[0-9]*.json")):
        pair = json.loads((SRC / "ru" / f.name.replace("out-", "in-")).read_text(encoding="utf-8"))
        for i, e in zip(pair, json.loads(f.read_text(encoding="utf-8"))):
            assert i["id"] == e["id"], f.name
            ru[i["lemma"]] = e
    entries = {}
    skipped = 0
    for x in lemmas:
        r = ru.get(x["lemma"])
        has_ru = bool(r and r.get("ru"))
        if not has_ru and not (x["tbesg"] or x["lsj"]):
            skipped += 1
            continue
        lemma = x["lemma"]
        is_name = x.get("name", False)
        if is_name:
            lemma = lemma[:1].upper() + lemma[1:]
        notes = []
        if x["tbesg"]:
            notes.append(f"STEP Bible (TBESG): {x['tbesg']}")
        if x["lsj"] and not is_name:
            notes.append(f"LSJ: {x['lsj']}")
        entry = {
            "lemma": lemma, "xlit": xlit(lemma),
            "derivation": "; ".join(notes) if notes else "Слово Септуагинты; в словаре Стронга его нет.",
        }
        # русского значения нет (составлено пока для самых частых слов) — только английское из LSJ / STEP Bible в строке выше
        if has_ru:
            entry["definition"] = r["ru"]
        entries[x["id"]] = entry
    n_ru = sum(1 for e in entries.values() if "definition" in e)
    print(f"статей: {len(entries)} из {len(lemmas)} лемм; с русским значением: {n_ru}; пропущено (нет ничего): {skipped}")
    module = {
        "format": "aob-module", "formatVersion": 1, "type": "dictionary", "dictionaryKind": "strongs",
        "id": MID, "name": "Леммы Септуагинты",
        "title": "Слова Септуагинты, которых нет у Стронга: имена и редкие слова",
        "language": "ru",
        "description": ("Статьи к словам греческого Ветхого Завета (модуль «Септуагинта»), у которых нет номера в словаре Стронга: "
                        "имена и слова, встречающиеся только в Септуагинте. Номера: расширенный Стронг STEP Bible (G6000 и выше) "
                        "или собственный (L0001…). Русские значения составлены для AO Bible."),
        "version": "1.0",
        "author": "AO Bible; на основе LSJ (Perseus Digital Library), STEP Bible (Tyndale House), Open Scriptures",
        "source": "https://github.com/PerseusDL/lexica; https://lsj.gr; https://github.com/STEPBible/STEPBible-Data; https://github.com/openscriptures/GreekResources",
        "license": ("CC BY-SA 4.0: английские значения — LSJ (Perseus Digital Library, CC BY-SA 4.0) и TBESG (STEP Bible, CC BY 4.0); "
                    "леммы — Open Scriptures (CC BY 4.0); русские значения и собственные номера — AO Bible, на тех же условиях"),
        "entries": entries,
    }
    entry = write_module(module)
    merge_catalog([entry], in_place=True)
    approved = json.loads(APPROVED.read_text(encoding="utf-8"))
    if MID not in approved["ids"]:
        approved["ids"].append(MID)
        APPROVED.write_text(json.dumps(approved, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
