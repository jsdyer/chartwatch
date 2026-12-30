from io import BytesIO
from datetime import datetime, timedelta, timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import music


MONDAY = datetime(2024, 1, 1, tzinfo=timezone.utc)
CHECK = MONDAY + timedelta(days=11)
MBID = "0d79fe8e-ba27-4859-bb8c-2f255f346853"


def report(start=MONDAY):
    begin = int(start.timestamp())
    stop = begin + 7 * 86400
    artists = [{"artist_name": f"Artist {i}", "artist_mbid": None, "listen_count": 300 - i}
               for i in range(100)]
    artists[0].update(artist_name="Artist 1", artist_mbid=MBID)
    return {"range": "week", "offset": 0, "from_ts": begin, "to_ts": stop,
            "last_updated": stop + 3600, "count": len(artists), "artists": artists}


class MusicTests(unittest.TestCase):
    def test_no_immediate_retries_after_rate_limit(self):
        limited = music.HTTPError(music.SOURCE, 429, "Slow down", {}, None)
        with patch.object(music, "urlopen", side_effect=limited) as request:
            with self.assertRaises(music.HTTPError):
                music.fetch()
            request.assert_called_once()

    @staticmethod
    def response(body, headers=None):
        stream = BytesIO(body)
        stream.headers = headers or {}
        return stream

    @patch.object(music.time, "sleep")
    def test_retries_empty_then_truncated_json(self, pause):
        replies = [self.response(raw) for raw in
                   (b"", b'{"payload":', b'{"payload":{"count":100}}')]
        with patch.object(music, "urlopen", side_effect=replies) as request:
            self.assertEqual(music.fetch(), {"count": 100})
        self.assertEqual(request.call_count, 3)
        self.assertEqual([call.args[0] for call in pause.call_args_list], [2, 4])

    @patch.object(music.time, "sleep")
    def test_repeated_incomplete_json_stops_and_identifies_the_chart(self, pause):
        with patch.object(music, "urlopen", side_effect=lambda *a, **kw: self.response(b"{")) as request:
            with self.assertRaisesRegex(RuntimeError, "3 attempts.*recordings"):
                music.fetch(music.endpoint("recordings", "week"))
        self.assertEqual(request.call_count, 3)
        self.assertEqual(pause.call_count, 2)

    @patch.object(music.time, "sleep")
    def test_waits_invalid_envelopes_and_oversize_are_not_retried(self, pause):
        for reply in [self.response(b"", {"Retry-After": "120"}),
                      self.response(b"{", {"X-RateLimit-Remaining": "0"}),
                      self.response(b"<html>Access denied</html>"),
                      self.response(b'{"status":"unavailable"}'),
                      self.response(b'{"payload":{}}' + b' ' * music.MAX_RESPONSE),
                      music.HTTPError(music.SOURCE, 503, "Wait", {"Retry-After": "20"}, None)]:
            with self.subTest(reply=reply), patch.object(music, "urlopen", side_effect=[reply]) as request:
                with self.assertRaises((ValueError, music.HTTPError)):
                    music.fetch()
                request.assert_called_once()
        pause.assert_not_called()

    def test_utc_dates_and_separate_credits_with_same_name(self):
        week = music.edition(report(), CHECK)
        self.assertEqual((week["start"], week["end"]), ("2024-01-01", "2024-01-07"))
        self.assertEqual(len(week["rows"]), 100)
        artist, other = week["rows"][:2]
        self.assertEqual(artist["id"], MBID)
        self.assertNotEqual(artist["id"], other["id"])
        self.assertEqual(artist["value"], 300)
        self.assertEqual(other["value"], 299)
        self.assertEqual(other["subtitle"], "Unlinked artist credit")
        self.assertEqual(other["id"], music.credit("ＡRTIST   1", None, 1)["id"])
        self.assertEqual(music.credit("New name", MBID, 1)["id"], artist["id"])

    def test_invalid_source_metadata_or_incomplete_week(self):
        payload = report()
        for changes in [{"offset": 1}, {"range": "this_week"}, {"count": 50},
                        {"last_updated": payload["to_ts"] - 1}, {"from_ts": True},
                        {"to_ts": payload["to_ts"] - 1}, {"last_updated": int(CHECK.timestamp()) + 1},
                        {"count": 49, "artists": payload["artists"][:49]}]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                music.edition({**payload, **changes}, CHECK)
        for delta in [timedelta(seconds=1), timedelta(days=1), timedelta(weeks=1)]:
            with self.subTest(delta=delta), self.assertRaises(ValueError):
                music.edition(report(MONDAY + delta), CHECK)

    def test_duplicate_ids_bad_names_counts_and_sort(self):
        for change in [{"artist_mbid": MBID}, {"artist_mbid": "not an ID"},
                       {"artist_name": "  ARTIST\u00a0 1 "}, {"artist_name": " "},
                       {"listen_count": 500}, {"listen_count": 0},
                       {"listen_count": True}, {"listen_count": "10"}]:
            payload = report()
            payload["artists"][2].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                music.edition(payload, CHECK)

    def test_archive_keeps_gaps_accepts_corrections_and_rejects_regressions(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(music, "fetch") as fetch:
            path = Path(tmp) / "artists.json"
            fetch.return_value = report()
            first = music.refresh(path)["weeks"][0]
            fetch.return_value = report(MONDAY + timedelta(weeks=2))
            music.refresh(path, limit=60)
            fetch.return_value["artists"][0]["listen_count"] = 600
            result = music.refresh(path, limit=60)
            self.assertEqual([w["start"] for w in result["weeks"]], ["2024-01-01", "2024-01-15"])
            self.assertEqual(result["weeks"][0], first)
            self.assertEqual(len(result["weeks"][-1]["rows"]), 60)
            self.assertEqual(result["weeks"][-1]["rows"][0]["value"], 600)
            original = path.read_bytes()
            for invalid in [report(), {**report(), "artists": []}]:
                fetch.return_value = invalid
                with self.assertRaises(ValueError):
                    music.refresh(path)
                self.assertEqual(path.read_bytes(), original)
            path.write_text('{"weeks":', encoding="utf-8")
            fetch.return_value = report()
            with self.assertRaises(ValueError):
                music.refresh(path)
            self.assertEqual(path.read_text(encoding="utf-8"), '{"weeks":')
