from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import canada

MONDAY = date(2024, 12, 30)
NEXT = MONDAY + timedelta(days=7)


def article(rank, title, project="en.wikipedia"):
    return {"rank": rank, "title": title, "project": project}


def week(start=MONDAY):
    return [
        {"date": (start + timedelta(days=i)).isoformat(),
         "country": {"articles": [article(j, f"Item {j}") for j in range(1, 11)]}}
        for i in range(7)
    ]


class CanadaTests(unittest.TestCase):
    def test_daily_eligibility_and_source_order(self):
        articles = [
            article(1, "Main_Page"), article(2, "الصفحة الرئيسة", "ar.wikipedia"),
            article(3, "Spécial:Recherche", "fr.wikipedia"), article(4, "wiki.phtml"),
            article(5, "特殊:近期變更", "hak.wikipedia"), article(6, "MediaWiki:Message"),
            article(7, "Wikidata", "www.wikidata"), article(8, "Spoof", "evil/x.wikipedia"),
            article(9, "Canada"), article(9, "Canada", "fr.wikipedia"), article(9, "Canada"),
            article(12, "Film:_A_story"), article(11, "Canada Day"),
        ] + [article(j, f"Extra {j}") for j in range(13, 25)]
        scores = canada.daily(articles)
        self.assertEqual(list(scores.values()), list(range(10, 0, -1)))
        self.assertEqual(list(scores)[:4], ["en.wikipedia:Canada", "fr.wikipedia:Canada",
                                            "en.wikipedia:Canada Day", "en.wikipedia:Film: A story"])

    def test_article_url(self):
        item = canada.entry("fr.wikipedia:Été #1?", [5] * 7)
        self.assertEqual(item["subtitle"], "French Wikipedia")
        self.assertEqual(item["url"], "https://fr.wikipedia.org/wiki/%C3%89t%C3%A9_%231%3F")

    def test_completed_weeks_with_gaps_and_across_years(self):
        days = week()
        self.assertEqual(canada.weekly(days, NEXT - timedelta(days=1)), [])
        result = canada.weekly(reversed(days), NEXT)
        self.assertEqual((result[0]["start"], result[0]["end"]), ("2024-12-30", "2025-01-05"))
        self.assertEqual(result[0]["rows"][0]["value"], 70)
        self.assertEqual(canada.weekly(days[1:], NEXT), [])
        days[4]["country"]["articles"].pop()
        self.assertEqual(canada.weekly(days, NEXT), [])
        later = canada.weekly(days + week(NEXT), NEXT + timedelta(days=7))
        self.assertEqual([entry["start"] for entry in later], [NEXT.isoformat()])

    def test_weekly_ties_and_limit(self):
        days = week()
        for i, day in enumerate(days):
            for item in day["country"]["articles"]:
                item["title"] += f" on day {i}"
        # 10 points each. Two days beat one day, 8+2 beats 6+4.
        for index, title, rank in [(0, "A", 3), (1, "A", 9), (0, "B", 5), (1, "B", 7),
                                   (0, "Z", 1), (1, "C", 1)]:
            days[index]["country"]["articles"][rank - 1]["title"] = title
        rows = canada.weekly(days, NEXT)[0]["rows"]
        self.assertEqual(len(rows), 20)
        self.assertEqual([row["title"] for row in rows[:3]], ["A", "B", "C"])
        self.assertEqual(rows[0]["days"], [8, 2, 0, 0, 0, 0, 0])

    def test_cache_and_checksum(self):
        data = b'{"schema_version":1,"month":"2025-01","days":[]}'
        record = {"month": "2025-01", "dates": [], "path": "./data/history/2025-01.json",
                  "bytes": len(data), "sha256": sha256(data).hexdigest()}
        with tempfile.TemporaryDirectory() as temp, patch.object(canada, "CACHE", Path(temp)), \
                patch.object(canada, "fetch", return_value=data) as fetch:
            canada.month_data(record)
            canada.month_data(record)
            fetch.assert_called_once_with("2025-01.json")
            (Path(temp) / "2025-01.json").write_bytes(b"bad cache")
            fetch.return_value = b"x" * len(data)
            with self.assertRaisesRegex(ValueError, "checksum"):
                canada.month_data(record)

    def test_refresh_protects_existing_weeks(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(canada, "OUTPUT", Path(temp) / "output.json"), \
                patch.object(canada, "months", return_value=[week(), week(NEXT)]) as months:
            canada.refresh()
            before = canada.OUTPUT.read_bytes()
            self.assertEqual(len(json.loads(before)["weeks"]), 2)
            months.return_value = [week(NEXT)]
            with self.assertRaisesRegex(ValueError, "drop"):
                canada.refresh()
            self.assertEqual(canada.OUTPUT.read_bytes(), before)
