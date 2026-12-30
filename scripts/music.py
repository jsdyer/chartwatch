"""Preserve completed ListenBrainz rankings by credit, chart and calendar period."""
from collections import Counter
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
from http.client import IncompleteRead
import json
from pathlib import Path
import time
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from uuid import UUID

ARCHIVE = Path(__file__).resolve().parents[1] / "web/data/artists.json"
SOURCE = "https://api.listenbrainz.org/1/stats/sitewide/artists?range=week&count=100"
LIMIT = 100
MAX_RESPONSE = 2_000_000
CHARTS = ("artists", "recordings", "releases")
MONTHS = {"month": 1, "quarter": 3, "half_yearly": 6, "year": 12}
UTC = timezone.utc
WEEK = timedelta(days=7)


def endpoint(chart, period, limit=LIMIT):
    if chart not in CHARTS or period not in ("week", *MONTHS) or type(limit) is not int or not 1 <= limit <= 100:
        raise ValueError("Unexpected ListenBrainz chart, period or size")
    return f"https://api.listenbrainz.org/1/stats/sitewide/{chart}?range={period}&count={limit}"


def fetch(url=SOURCE):
    request = Request(url, headers={
        "User-Agent": "CoolCodeChartWatch/1.0 (https://coolcode.ca/chartwatch/)",
        "Accept": "application/json",
    })
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response:
                if response.headers.get("Retry-After") is not None:
                    raise ValueError(f"ListenBrainz requested a wait for {url}")
                raw = response.read(MAX_RESPONSE + 1)
                if len(raw) > MAX_RESPONSE:
                    raise ValueError(f"Oversized ListenBrainz response for {url}")
                try:
                    document = json.loads(raw)
                except (json.JSONDecodeError, UnicodeDecodeError):
                    # Empty and interrupted JSON downloads can arrive with HTTP 200.
                    # Do not retry challenge pages, denials or explicit rate limits.
                    prefix = raw.lstrip()[:128].lower()
                    if (prefix and not prefix.startswith(b"{")) or response.headers.get("X-RateLimit-Remaining") == "0":
                        raise ValueError(f"Unexpected ListenBrainz response for {url} ({len(raw)} bytes)") from None
                    raise
                if not isinstance(document, dict) or not isinstance(document.get("payload"), dict):
                    raise ValueError(f"Missing ListenBrainz payload for {url}")
                return document["payload"]
        except (URLError, TimeoutError, ConnectionError, IncompleteRead,
                json.JSONDecodeError, UnicodeDecodeError) as error:
            if isinstance(error, HTTPError) and (
                    error.code not in (500, 502, 503, 504) or (error.headers or {}).get("Retry-After") is not None):
                raise
            if attempt == 2:
                raise RuntimeError(f"ListenBrainz download failed after 3 attempts for {url}") from error
            delay = 2 ** (attempt + 1)
            print(f"ListenBrainz {type(error).__name__} for {url}. Retrying in {delay}s.", flush=True)
            time.sleep(delay)


def credit(name, mbid, listens):
    if (not isinstance(name, str) or not name.strip()
            or any(unicodedata.category(c) in {"Cc", "Cs"} for c in name)):
        raise ValueError("Invalid artist name")
    if type(listens) is not int or not 0 < listens <= 2**53 - 1:
        raise ValueError("Invalid listen count")
    name = name.strip()
    row = {"title": name, "value": listens}
    if mbid is not None:
        if not isinstance(mbid, str) or str(UUID(mbid)) != mbid or UUID(mbid).int == 0:
            raise ValueError("Invalid artist MBID")
        return dict(row, id=mbid, url=f"https://musicbrainz.org/artist/{mbid}")

    # The source can rank an unlinked credit and an identified artist with
    # exactly the same spelling. Never assign the former to the latter.
    key = " ".join(unicodedata.normalize("NFKC", name).casefold().split())
    query = urlencode({"query": name, "type": "artist", "method": "indexed"})
    return dict(row, id="name-" + sha256(key.encode()).hexdigest(),
                subtitle="Unlinked artist credit", url=f"https://musicbrainz.org/search?{query}")


def mbid(value):
    if value is not None and (not isinstance(value, str) or str(UUID(value)) != value or not UUID(value).int):
        raise ValueError("Invalid music identifier")
    return value


def text(value):
    if (not isinstance(value, str) or not value.strip()
            or any(unicodedata.category(c) in {"Cc", "Cs"} for c in value)):
        raise ValueError("Expected a nonempty music credit")
    return value.strip()


def digest(parts):
    return sha256(json.dumps(parts, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def music_row(item, chart):
    if chart == "artists":
        return credit(item["artist_name"], item["artist_mbid"], item["listen_count"])
    track = chart == "recordings"
    kind = "recording" if track else "release"
    title = text(item["track_name" if track else "release_name"])
    artist = text(item["artist_name"])
    count = item["listen_count"]
    if type(count) is not int or not 0 < count <= 2**53 - 1:
        raise ValueError("Invalid listen count")
    if not isinstance(item["artist_mbids"], list) or None in item["artist_mbids"]:
        raise ValueError("Invalid artist identifiers")
    artists = [mbid(v) for v in item["artist_mbids"]]
    release = text(item["release_name"]) if item["release_name"] is not None else None
    release_id = mbid(item["release_mbid"])
    target = mbid(item["recording_mbid"]) if track else release_id
    cover = item["caa_id"]
    if cover is not None and (type(cover) is not int or cover <= 0):
        raise ValueError("Invalid artwork identifier")
    # ListenBrainz sometimes separates otherwise identical credits by cover art.
    # Use a second key to flag these rows, never the rank or the play count.
    identity = digest([chart, target, title, artist, artists, release, release_id])
    key = digest([identity, cover, mbid(item["caa_release_mbid"])])
    url = "https://musicbrainz.org/" + (kind + "/" + target if target else "search?" + urlencode(
        {"query": f"{title} {artist}", "type": kind, "method": "indexed"}))
    row = dict(title=title, subtitle=artist, value=count, id=key, identity=identity, url=url)
    if track and release:
        row["release"] = release
    return row


def validate_ranks(rows):
    if not rows or len(set(row["id"] for row in rows)) != len(rows):
        raise ValueError("Repeated or missing ListenBrainz source credit")
    if any(a["value"] < b["value"] for a, b in zip(rows, rows[1:])):
        raise ValueError("Listen counts out of order")


def following(start, period):
    if period == "week":
        if start.weekday() != 0:
            raise ValueError("A week must start on Monday")
        return start + WEEK
    n = MONTHS[period]
    if start.day != 1 or (start.month - 1) % n:
        raise ValueError("Incomplete calendar period")
    year_delta, month = divmod(start.month - 1 + n, 12)
    return date(start.year + year_delta, month + 1, 1)


def iso(when):
    return when.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def edition(payload, now, limit=LIMIT, *, chart="artists", period="week"):
    if payload["range"] != period or type(payload["offset"]) is not int or payload["offset"] != 0:
        raise ValueError("Wrong ranking range or offset")
    if any(type(payload[key]) is not int for key in ("from_ts", "to_ts", "last_updated")):
        raise ValueError("Invalid source timestamps")
    start, stop, updated = (datetime.fromtimestamp(payload[key], UTC)
                            for key in ("from_ts", "to_ts", "last_updated"))
    if (start.time() != datetime.min.time() or stop.time() != datetime.min.time()
            or stop.date() != following(start.date(), period) or not stop <= updated <= now):
        raise ValueError("Expected a completed UTC calendar period")
    items = payload[chart]
    if (type(limit) is not int or not isinstance(items, list) or type(payload["count"]) is not int
            or payload["count"] != len(items) or not 1 <= limit <= len(items)):
        raise ValueError("Short or inconsistent music chart")
    rows = [music_row(item, chart) for item in items[:limit]]
    validate_ranks(rows)
    if chart != "artists":
        counts = Counter(r["identity"] for r in rows)
        for row in rows:
            if counts[row["identity"]] > 1:
                row.update(ambiguous=True, creditNote="ListenBrainz lists this credit more than once with different cover art.")
    return {"start": start.date().isoformat(), "end": (stop.date() - timedelta(days=1)).isoformat(),
            "checked": iso(now), "source": endpoint(chart, period, limit), "rows": rows}


def validate_series(editions, chart, period, checked):
    previous = None
    if not isinstance(editions, list) or not editions:
        raise ValueError("Empty saved series")
    for item in editions:
        start = date.fromisoformat(item["start"])
        end = date.fromisoformat(item["end"])
        if (following(start, period) != end + timedelta(days=1) or end >= checked.date()
                or (previous and start <= previous)):
            raise ValueError("Invalid archived period")
        previous = end
        rows = item["rows"]
        validate_ranks(rows)
        if "source" in item and item["source"] != endpoint(chart, period, len(rows)):
            raise ValueError("Archived source does not match chart")
        if "checked" in item and not end < datetime.fromisoformat(item["checked"]).date() <= checked.date():
            raise ValueError("Invalid capture date")
        if chart != "artists":
            counts = Counter(row["identity"] for row in rows)
        for row in rows:
            if chart == "artists":
                artist = None if row["id"].startswith("name-") else row["id"]
                if row != credit(row["title"], artist, row["value"]):
                    raise ValueError("Inconsistent artist record")
            elif (not text(row["title"]) or not text(row["subtitle"])
                  or type(row["value"]) is not int or row["value"] <= 0
                  or not row["url"].startswith("https://musicbrainz.org/")
                  or row.get("ambiguous", False) != (counts[row["identity"]] > 1)):
                raise ValueError("Inconsistent archived music credit")


def read_archive(path, chart, now):
    if not path.exists():
        return {"weeks": [], "periods": {}}
    data = json.loads(path.read_text(encoding="utf-8"))
    checked = datetime.fromisoformat(data["checked"]).astimezone(UTC)
    if checked > now:
        raise ValueError("Future archive check")
    validate_series(data["weeks"], chart, "week", checked)
    for period, entries in data.setdefault("periods", {}).items():
        if period not in MONTHS:
            raise ValueError("Unknown saved period")
        validate_series(entries, chart, period, checked)
    return data


def retain(entries, current):
    if entries and current["start"] < entries[-1]["start"]:
        raise ValueError("ListenBrainz returned an older chart")
    if entries and current["start"] == entries[-1]["start"]:
        if len(entries[-1]["rows"]) > len(current["rows"]):
            raise ValueError("Refusing to truncate a saved chart")
        entries[-1] = current
    else:
        entries.append(current)


def refresh(path=ARCHIVE, *, limit=LIMIT, chart="artists", include_periods=False):
    data = read_archive(path, chart, datetime.now(UTC))
    for period in ("week", *MONTHS) if include_periods else ("week",):
        entries = data["weeks"] if period == "week" else data["periods"].setdefault(period, [])
        # Check long ranges when another complete period can actually be available.
        if period != "week" and entries:
            next_start = date.fromisoformat(entries[-1]["end"]) + timedelta(days=1)
            if following(next_start, period) > datetime.now(UTC).date():
                continue
        payload = fetch(endpoint(chart, period, limit))
        now = datetime.now(UTC)
        current = edition(payload, now, limit, chart=chart, period=period)
        retain(entries, current)
        data["checked"] = iso(now)
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return data


if __name__ == "__main__":
    print("Saved artist chart for week ending", refresh(include_periods=True)["weeks"][-1]["end"])
