"""Build Canadian Wikipedia charts from Canada Pulse's first-saved lists.

Monday through Sunday in UTC, give the first ten distinct articles each day
10 through 1 points in rank order, using source order for tied daily ranks.
Count editions separately. A day with fewer than ten eligible articles is a gap.
Rank by total points, then days in the ten, then best daily score (all highest
first), then project:title in Unicode order. Omit weeks with any day missing.
"""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, date, datetime, timedelta
import hashlib
from http.client import IncompleteRead
import json
from pathlib import Path
import re
import time
from urllib.error import URLError
from urllib.parse import quote
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache/canada"
OUTPUT = ROOT / "web/data/canada.json"
SOURCE = "https://coolcode.ca/canadapulse/data/history/"


def fetch(filename):
    request = Request(SOURCE + filename, headers={"User-Agent": "ChartWatch/1.0 (+https://coolcode.ca/chartwatch/)"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=40) as response:
                return response.read()
        except (URLError, TimeoutError, IncompleteRead):
            if attempt == 2:
                raise
            time.sleep(2**attempt)


def month_data(record):
    """Accept only canonical monthly files matching the manifest."""
    month = record["month"]
    if not re.fullmatch(r"\d{4}-(?:0[1-9]|1[0-2])", month) or record["path"] != f"./data/history/{month}.json":
        raise ValueError(f"Invalid month in manifest: {month}")

    def verified(data):
        return len(data) == record["bytes"] and hashlib.sha256(data).hexdigest() == record["sha256"]

    path = CACHE / f"{month}.json"
    data = path.read_bytes() if path.exists() else b""
    if not verified(data):
        data = fetch(path.name)
        if not verified(data):
            raise ValueError(f"Canada Pulse checksum mismatch for {month}")
        CACHE.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    payload = json.loads(data)
    expected = {day["date"] for day in record["dates"] if day["country"]}
    available = {day["date"] for day in payload["days"] if day.get("country")}
    if (payload["schema_version"] != 1 or payload["month"] != month or expected != available
            or any(not day.startswith(month + "-") for day in available)):
        raise ValueError(f"Unexpected archive for {month}")
    return payload["days"]


def months():
    manifest = json.loads(fetch("manifest.json"))
    if manifest["schema_version"] != 1:
        raise ValueError("Unsupported Canada Pulse manifest")
    records = [m for m in manifest["months"] if m["month"] >= "2021-01"
               and any(day["country"] for day in m["dates"])]
    with ThreadPoolExecutor(max_workers=5) as pool:
        yield from pool.map(month_data, records)


# Observed home pages and namespace aliases, including requests to localized
# RecentChanges pages. A colon alone is valid in movie and other article titles.
SKIP = {name.casefold() for name in (
    "Main Page", "Home Page", "Accueil", "Accueil principal", "Portada", "Página principal",
    "Pagina principale", "Hauptseite", "Halaman Utama", "Hoofdpagina", "Strona główna",
    "Заглавная страница", "Головна сторінка", "Trang Chính", "Anasayfa", "Etusivu",
    "Huvudsida", "Forside", "メインページ", "首页", "首頁", "위키백과:대문", "主页", "主頁",
    "الصفحة الرئيسة", "الصفحة الرئيسية", "صفحهٔ اصلی", "صفحه اصلی", "मुखपृष्ठ",
    "wiki.phtml", "index.php", "404.php", "Special", "-", ".", "..",
)}
NAMESPACES = {name.casefold() for name in (
    "MediaWiki", "Wikipedia", "Wikipédia", "WP", "Event", "Talk", "Help", "Aide",
    "User", "Utilisateur", "User talk", "File", "Fichier", "Ficheiro", "Image", "Media",
    "Template", "Modèle", "Module", "Portal", "Portail", "Category", "Catégorie", "Draft",
    "Special", "Spécial", "Spezial", "Especial", "Speciale", "Speciaal", "Специальная",
    "السجل", "خاص", "ویژه", "特殊", "特別", "특수", "Istimewa", "Esese", "Faphegileng",
    "Kasi’iked", "sazumaay", "khaas", "ilo", "Özel", "Đặc biệt", "Specjalna",
    "Spesial", "Speciální", "Speciális", "Ειδικό", "Служебная", "Службова", "विशेष",
    "维基百科", "維基百科", "ウィキペディア", "Википедия", "Вікіпедія", "ويكيبيديا",
)}
LANGUAGES = {
    "en": "English", "fr": "French", "zh": "Chinese", "es": "Spanish", "de": "German",
    "ru": "Russian", "id": "Indonesian", "vi": "Vietnamese", "fa": "Persian", "ar": "Arabic",
    "it": "Italian", "fi": "Finnish", "da": "Danish", "tr": "Turkish", "pt": "Portuguese",
    "simple": "Simple English", "ja": "Japanese", "nl": "Dutch", "pl": "Polish",
}


def daily(articles):
    """Keep source order within tied ranks. A missing/short list is a gap."""
    if any(type(item["rank"]) is not int or item["rank"] < 1 for item in articles):
        raise ValueError("Invalid Canada Pulse rank")
    scores = {}
    for item in sorted(articles, key=lambda article: article["rank"]):
        project = item["project"]
        if not re.fullmatch(r"[a-z][a-z0-9-]*\.wikipedia", project) or project == "thankyou.wikipedia":
            continue
        title = item["title"].replace("_", " ").strip()
        prefix, sep, _ = title.partition(":")
        if not title or title.casefold() in SKIP or (sep and prefix.strip().casefold() in NAMESPACES):
            continue
        scores.setdefault(f"{project}:{title}", 10 - len(scores))
        if len(scores) == 10:
            return scores
    return {}


def entry(key, days):
    project, title = key.split(":", 1)
    lang = project.split(".")[0]
    return {
        "id": key,
        "title": title,
        "subtitle": LANGUAGES.get(lang, lang) + " Wikipedia",
        "value": sum(days),
        "days": days,
        "url": f"https://{project}.org/wiki/{quote(title.replace(' ', '_'), safe=':(),/')}",
    }


def weekly(days, today):
    """Combine a flat stream of Canada Pulse days across month/year boundaries."""
    scores = {}
    for item in days:
        day = date.fromisoformat(item["date"])
        if day.year < 2021 or day >= today or not item.get("country"):
            continue
        if day in scores:
            raise ValueError(f"Duplicate list for {day}")
        scores[day] = daily(item["country"]["articles"])

    weeks = []
    for start in sorted(day for day in scores if day.weekday() == 0):
        week = [scores.get(start + timedelta(days=i)) for i in range(7)]
        if not all(week):
            continue
        rows = [entry(key, [day.get(key, 0) for day in week]) for key in set().union(*week)]
        rows.sort(key=lambda row: (-row["value"], row["days"].count(0), -max(row["days"]), row["id"]))
        weeks.append({"start": start.isoformat(), "end": (start + timedelta(days=6)).isoformat(),
                      "rows": rows[:20]})
    return weeks


def refresh(path=None):
    path = OUTPUT if path is None else path
    now = datetime.now(UTC)
    weeks = weekly((day for month in months() for day in month), now.date())
    if not weeks:
        raise ValueError("No complete Canada Pulse weeks")
    if path.exists():
        previous = json.loads(path.read_bytes())["weeks"]
        if {week["start"] for week in previous} - {week["start"] for week in weeks}:
            raise ValueError("Refusing to drop previously available Canada Pulse weeks")
    payload = {"checked": now.isoformat(timespec="seconds"), "weeks": weeks}
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    temp.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    temp.replace(path)


if __name__ == "__main__":
    refresh()
