"""Archive ListenBrainz's completed sitewide weeks, preserving its artist credits."""
from datetime import date, datetime, timedelta, timezone
from hashlib import sha256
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
LIMIT = 50
UTC = timezone.utc
WEEK = timedelta(days=7)


def fetch():
    request = Request(SOURCE, headers={
        "User-Agent": "CoolCodeChartWatch/1.0 (https://coolcode.ca/chartwatch/)",
        "Accept": "application/json",
    })
    for attempt in range(3):
        try:
            with urlopen(request, timeout=30) as response:
                return json.loads(response.read(2_000_000))["payload"]
        except (URLError, TimeoutError) as error:
            # Leave rate-limited requests for the next scheduled run.
            if attempt == 2 or (isinstance(error, HTTPError) and error.code < 500):
                raise
            time.sleep(2 ** (attempt + 1))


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


def validate_ranks(rows):
    if len(set(row["id"] for row in rows)) != len(rows):
        raise ValueError("Repeated MBID or ambiguous unlinked artist credit")
    if any(a["value"] < b["value"] for a, b in zip(rows, rows[1:])):
        raise ValueError("Listen counts out of order")


def edition(payload, now, limit=LIMIT):
    if payload["range"] != "week" or type(payload["offset"]) is not int or payload["offset"] != 0:
        raise ValueError("Expected the top of a completed weekly chart")
    if any(type(payload[key]) is not int for key in ("from_ts", "to_ts", "last_updated")):
        raise ValueError("Invalid source timestamps")
    start, stop, updated = (datetime.fromtimestamp(payload[key], UTC)
                            for key in ("from_ts", "to_ts", "last_updated"))
    if (start.weekday() != 0 or start.time() != datetime.min.time()
            or stop - start != WEEK or not stop <= updated <= now):
        raise ValueError("Expected a full Monday through Sunday in UTC")
    artists = payload["artists"]
    if (type(limit) is not int or not isinstance(artists, list) or type(payload["count"]) is not int
            or payload["count"] != len(artists) or not 1 <= limit <= len(artists)):
        raise ValueError("Short or inconsistent weekly artist chart")
    rows = [credit(a["artist_name"], a["artist_mbid"], a["listen_count"]) for a in artists[:limit]]
    validate_ranks(rows)
    return {"start": start.date().isoformat(), "end": (stop.date() - timedelta(days=1)).isoformat(),
            "rows": rows}


def read_weeks(path, now):
    if not path.exists():
        return []
    data = json.loads(path.read_text(encoding="utf-8"))
    checked = datetime.fromisoformat(data["checked"].replace("Z", "+00:00"))
    weeks = data["weeks"]
    if checked > now or not isinstance(weeks, list) or not weeks:
        raise ValueError("Invalid artist archive")
    previous = None
    for week in weeks:
        start = date.fromisoformat(week["start"])
        end = date.fromisoformat(week["end"])
        if (start.weekday() or end != start + timedelta(days=6) or end >= checked.astimezone(UTC).date()
                or (previous and start <= previous) or not week["rows"]):
            raise ValueError("Invalid artist archive week")
        previous = start
        for row in week["rows"]:
            mbid = None if row["id"].startswith("name-") else row["id"]
            if row != credit(row["title"], mbid, row["value"]):
                raise ValueError("Inconsistent artist record")
        validate_ranks(week["rows"])
    return weeks


def refresh(path=ARCHIVE, *, limit=LIMIT):
    payload = fetch()
    now = datetime.now(UTC).replace(microsecond=0)
    current = edition(payload, now, limit)
    weeks = read_weeks(path, now)
    if weeks and current["start"] < weeks[-1]["start"]:
        raise ValueError("ListenBrainz returned an older chart")
    if weeks and current["start"] == weeks[-1]["start"]:
        weeks[-1] = current
    else:
        weeks.append(current)
    data = {"checked": now.isoformat().replace("+00:00", "Z"), "weeks": weeks}
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(".tmp")
    try:
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temp.replace(path)
    finally:
        temp.unlink(missing_ok=True)
    return data


if __name__ == "__main__":
    print("Saved artist chart for week ending", refresh()["weeks"][-1]["end"])
