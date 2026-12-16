from datetime import UTC, datetime
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import patch

from scripts import music

NOW = datetime(2026, 12, 16, tzinfo=UTC)
RID = "6f33dc05-cdc0-4a2f-8039-e8fed082eec6"


def ts(day):
    return int(datetime.fromisoformat(day).replace(tzinfo=UTC).timestamp())


def example(period="week", start="2026-12-07", stop="2026-12-14"):
    credit = dict(artist_name="Artist", artist_mbids=[], track_name="Recording",
                  release_name="Release", release_mbid=None, recording_mbid=RID,
                  caa_release_mbid=None, caa_id=None, listen_count=234)
    return dict(offset=0, range=period, from_ts=ts(start), to_ts=ts(stop), last_updated=ts(stop),
                count=2, recordings=[credit, dict(credit, caa_id=1234, caa_release_mbid=RID, listen_count=97)])


def read(report):
    return music.edition(report, NOW, 2, chart="recordings", period=report["range"])


class MusicArchiveTests(unittest.TestCase):
    def test_completed_periods_only(self):
        for kind, begin, end in [
            ("month", "2024-02-01", "2024-03-01"), ("quarter", "2026-07-01", "2026-10-01"),
            ("half_yearly", "2026-01-01", "2026-07-01"), ("year", "2025-01-01", "2026-01-01")
        ]:
            data = example(kind, begin, end)
            entry = read(data)
            self.assertEqual(entry["start"], begin)
            self.assertIn(f"range={kind}&count=2", entry["source"])
            for offset in (1, -86400):
                with self.assertRaises(ValueError):
                    read(dict(data, to_ts=ts(end)+offset))
        for kind, begin, end in [("year", "2026-01-01", "2027-01-01"),
                                 ("quarter", "2026-02-01", "2026-05-01")]:
            with self.assertRaises(ValueError):
                read(example(kind, begin, end))

    def test_do_not_add_counts_or_invent_a_match_for_split_credits(self):
        report = example()
        a, b = read(report)["rows"]
        self.assertEqual((a["value"], b["value"]), (234, 97))
        self.assertNotEqual(a["id"], b["id"])
        self.assertEqual(a["identity"], b["identity"])
        self.assertTrue(a["ambiguous"] and b["ambiguous"])
        report["recordings"][0]["listen_count"] += 1
        self.assertEqual(read(report)["rows"][0]["id"], a["id"])
        report["recordings"][1] = dict(report["recordings"][0], listen_count=97)
        with self.assertRaises(ValueError):
            read(report)

    def test_missing_musicbrainz_link_and_distinct_releases(self):
        report = example()
        report["recordings"][0].update(recording_mbid=None, release_name=None)
        a, b = read(report)["rows"]
        self.assertIn("/search?", a["url"])
        self.assertNotIn("release", a)
        self.assertTrue(b["url"].endswith("/recording/"+RID))
        self.assertNotEqual(a["identity"], b["identity"])
        self.assertNotIn("ambiguous", a)
        report["recordings"][0]["recording_mbid"] = RID
        self.assertNotEqual(read(report)["rows"][0]["identity"], b["identity"])

    def test_bad_fields_and_wrong_source_fail(self):
        for bad in [dict(artist_mbids=[None]), dict(caa_id=True), dict(release_mbid="bogus"),
                    dict(track_name=" "), dict(listen_count=0), dict(listen_count=1)]:
            data = example()
            data["recordings"][0].update(bad)
            with self.assertRaises(ValueError):
                read(data)
        with self.assertRaises(ValueError):
            music.edition(example(), NOW, 2, chart="recordings", period="year")
        with self.assertRaises(ValueError):
            music.edition(example(), NOW, 100, chart="recordings")

    def test_no_silent_shrinking_or_replacement_after_a_bad_calendar_download(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)/"recordings.json"
            with patch.object(music, "fetch", return_value=example()):
                music.refresh(path, chart="recordings", limit=2)
                prior = path.read_bytes()
                with self.assertRaises(ValueError):
                    music.refresh(path, chart="recordings", limit=1)
                self.assertEqual(path.read_bytes(), prior)
            with patch.object(music, "fetch", side_effect=[example(), TimeoutError()]):
                with self.assertRaises(TimeoutError):
                    music.refresh(path, chart="recordings", limit=2, include_periods=True)
                self.assertEqual(path.read_bytes(), prior)

    def test_every_saved_chart_and_edition(self):
        path = Path(__file__).resolve().parents[1]/"web/data"
        status = json.loads((path/"status.json").read_bytes())
        for key in music.CHARTS:
            data = music.read_archive(path/(key+".json"), key, datetime.now(UTC))
            self.assertEqual(data["weeks"][-1]["end"], status["music"][key]["latest"])
            self.assertEqual(len(data["weeks"][-1]["rows"]), status["music"][key]["entries"])
            self.assertEqual(set(data["periods"]), set(music.MONTHS))
            for period, editions in data["periods"].items():
                self.assertEqual(editions[-1]["end"], status["calendar_latest"][period])
