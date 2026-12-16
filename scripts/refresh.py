"""Refresh all Chart Watch archives before publishing any of them."""

from datetime import UTC, date, datetime, timedelta
import json
from pathlib import Path
import shutil
from tempfile import TemporaryDirectory

import canada
import music

DATA = Path(__file__).resolve().parents[1] / "web/data"
FILES = ("canada.json", *(key + ".json" for key in music.CHARTS), "status.json")
MAX_AGE = timedelta(days=13)


def checked_weeks(path, prior, today):
    weeks = json.loads(path.read_bytes())["weeks"]
    if not weeks:
        raise ValueError(f"{path.name} has no complete weeks")
    dates = []
    for week in weeks:
        start, end = date.fromisoformat(week["start"]), date.fromisoformat(week["end"])
        if (start.weekday() != 0 or end - start != timedelta(days=6) or end >= today
                or not week["rows"] or (dates and end <= dates[-1])):
            raise ValueError(f"{path.name} has an invalid week ending {end}")
        dates.append(end)
    if prior.exists():
        previous = json.loads(prior.read_bytes())["weeks"]
        if {date.fromisoformat(week["end"]) for week in previous} - set(dates):
            raise ValueError(f"{path.name} would drop archived weeks")
    if today - dates[-1] > MAX_AGE:
        raise ValueError(f"Stale {path.name}: most recent week ended {dates[-1]}")
    return weeks


def refresh(folder=DATA):
    folder.mkdir(parents=True, exist_ok=True)
    # Work on copies. Each collector can read its previous history, and a
    # failure fetching or validating any source leaves the site untouched.
    with TemporaryDirectory(dir=folder.parent) as work:
        stage = Path(work)
        backup = stage / "backup"
        backup.mkdir()
        for name in FILES:
            if (folder / name).exists():
                shutil.copyfile(folder / name, backup / name)
                shutil.copyfile(folder / name, stage / name)

        canada.refresh(stage / "canada.json")
        for key in music.CHARTS:
            music.refresh(stage / f"{key}.json", chart=key, include_periods=True)
        now = datetime.now(UTC).replace(microsecond=0)
        canadian, *rankings = [checked_weeks(stage / name, backup / name, now.date()) for name in FILES[:-1]]
        artists = rankings[0]
        if len({rows[-1]["end"] for rows in rankings}) != 1:
            raise ValueError("Music charts cover different weeks")
        calendar = {}
        for key in music.CHARTS:
            dates = {period: series[-1]["end"] for period, series in
                     json.loads((stage / f"{key}.json").read_bytes()).get("periods", {}).items()}
            if key != music.CHARTS[0] and dates != calendar:
                raise ValueError("Music charts cover different calendar periods")
            calendar = dates
        status = {
            "checked_at": now.isoformat().replace("+00:00", "Z"),
            "week_count": len(canadian),
            "earliest": canadian[0]["start"],
            "latest": canadian[-1]["end"],
            "artist_latest": artists[-1]["end"],
            "music": {key: {"weeks": len(series), "latest": series[-1]["end"],
                            "entries": len(series[-1]["rows"])}
                      for key, series in zip(music.CHARTS, rankings)},
            "calendar_latest": calendar,
        }
        (stage / "status.json").write_text(json.dumps(status, indent=2) + "\n", encoding="utf-8")

        written = []
        try:
            for name in FILES:
                (stage / name).replace(folder / name)
                written.append(name)
        except BaseException:
            for name in reversed(written):
                if (backup / name).exists():
                    (backup / name).replace(folder / name)
                else:
                    (folder / name).unlink(missing_ok=True)
            raise
        return status


if __name__ == "__main__":
    print(json.dumps(refresh(), indent=2))
