from datetime import UTC, date, datetime, timedelta
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import refresh


def archive(end):
    return json.dumps({"weeks": [{"start": (end - timedelta(days=6)).isoformat(),
                                  "end": end.isoformat(), "rows": [{"title": "Example"}]}]})


class RefreshTests(unittest.TestCase):
    def setUp(self):
        work = tempfile.TemporaryDirectory()
        self.addCleanup(work.cleanup)
        self.folder = Path(work.name) / "data"
        self.folder.mkdir()
        # Saturday keeps the two completed Sundays 6 and 13 days old. On
        # Sunday the older week is stale before the mismatch can be tested.
        clock = patch.object(refresh, "datetime")
        self.now = clock.start().now
        self.addCleanup(clock.stop)
        self.now.return_value = datetime(2026, 12, 26, 23, 59, tzinfo=UTC)
        self.end = date(2026, 12, 20)
        self.valid = archive(self.end)
        for source in [refresh.canada, refresh.music]:
            collector = patch.object(source, "refresh", side_effect=lambda path, **kw: path.write_text(self.valid))
            self.addCleanup(collector.stop)
            collector.start()

    def test_full_status(self):
        status = refresh.refresh(self.folder)
        self.assertEqual(status, json.loads((self.folder / "status.json").read_bytes()))
        self.assertEqual(status["week_count"], 1)
        self.assertEqual(status["earliest"], (self.end - timedelta(days=6)).isoformat())
        self.assertEqual(status["latest"], self.end.isoformat())
        self.assertEqual(status["artist_latest"], self.end.isoformat())
        self.assertEqual(datetime.fromisoformat(status["checked_at"]).tzinfo, UTC)

    def test_error_after_first_collector_does_not_publish(self):
        saved = self.folder / "canada.json"
        saved.write_text("unchanged")
        with patch.object(refresh.music, "refresh", side_effect=TimeoutError), self.assertRaises(TimeoutError):
            refresh.refresh(self.folder)
        self.assertEqual(saved.read_text(), "unchanged")
        self.assertFalse((self.folder / "status.json").exists())

    def test_status_rejects_stale_archive_and_loss_of_weeks(self):
        prior = self.folder / "artists.json"
        prior.write_text(archive(self.end - timedelta(days=7)))
        with self.assertRaisesRegex(ValueError, "drop"):
            refresh.refresh(self.folder)
        prior.unlink()
        self.valid = archive(self.end - timedelta(days=14))
        with self.assertRaisesRegex(ValueError, "Stale"):
            refresh.refresh(self.folder)
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_thirteen_days_allowed(self):
        path = self.folder / "canada.json"
        path.write_text(archive(date(2026, 12, 13)))
        self.assertTrue(refresh.checked_weeks(path, self.folder / "prior", date(2026, 12, 26)))
        with self.assertRaisesRegex(ValueError, "Stale"):
            refresh.checked_weeks(path, self.folder / "prior", date(2026, 12, 27))

    def test_different_music_weeks_do_not_publish(self):
        def collect(path, **kwargs):
            end = self.end - timedelta(days=7 if path.stem == 'releases' else 0)
            path.write_text(archive(end))
        with patch.object(refresh.music, "refresh", side_effect=collect):
            with self.assertRaisesRegex(ValueError, "different weeks"):
                refresh.refresh(self.folder)
            self.now.return_value = datetime(2026, 12, 27, 0, 59, tzinfo=UTC)
            with self.assertRaisesRegex(ValueError, r"Stale releases\.json"):
                refresh.refresh(self.folder)
        self.assertFalse(list(self.folder.iterdir()))

    def test_different_music_years_do_not_publish(self):
        def collect(path, **kwargs):
            doc = json.loads(self.valid)
            doc['periods'] = {'year': [{'end': '2024-12-31' if path.stem=='releases' else '2025-12-31'}]}
            path.write_text(json.dumps(doc))
        with patch.object(refresh.music, "refresh", side_effect=collect):
            with self.assertRaisesRegex(ValueError, "different calendar"):
                refresh.refresh(self.folder)
        self.assertFalse(list(self.folder.iterdir()))

    def test_second_replace_failure_restores_previous_files(self):
        saved = self.folder / "canada.json"
        before = self.valid + "\n"
        saved.write_text(before)
        replace = Path.replace

        def fail_second(path, target):
            if path.name == "artists.json":
                raise OSError("write failed")
            return replace(path, target)

        with patch.object(Path, "replace", fail_second), self.assertRaises(OSError):
            refresh.refresh(self.folder)
        self.assertEqual(saved.read_text(), before)
        self.assertEqual(list(self.folder.iterdir()), [saved])
