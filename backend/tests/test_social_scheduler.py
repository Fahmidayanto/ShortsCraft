import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import AsyncMock, patch

import services.social_scheduler as social_scheduler


class SocialSchedulerTimeTest(unittest.TestCase):
    def test_naive_local_time_uses_declared_timezone(self):
        parsed = social_scheduler._parse_iso_to_utc(
            "2026-09-11T19:00:00", "Asia/Jakarta"
        )

        self.assertEqual(parsed, datetime(2026, 9, 11, 12, 0, tzinfo=timezone.utc))

    def test_explicit_offset_remains_authoritative(self):
        parsed = social_scheduler._parse_iso_to_utc(
            "2026-09-11T19:00:00+07:00", "America/New_York"
        )

        self.assertEqual(parsed, datetime(2026, 9, 11, 12, 0, tzinfo=timezone.utc))


class SocialSchedulerRetryTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tempdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tempdir.cleanup)
        self.store = Path(self.tempdir.name) / "scheduled.json"
        self.store_patch = patch.object(social_scheduler, "SCHEDULED_FILE", self.store)
        self.store_patch.start()
        self.addCleanup(self.store_patch.stop)

        self.post = social_scheduler.add_scheduled_post(
            job_id="job-1",
            clip_index=0,
            video_path="clip.mp4",
            title="Title",
            description="Caption",
            platforms=["tiktok", "youtube"],
            scheduled_date="2026-09-11T19:00:00",
            timezone_name="Asia/Jakarta",
        )
        self.due = datetime(2026, 9, 11, 12, 1, tzinfo=timezone.utc)

    async def test_retries_only_failed_platform_without_duplicate_publish(self):
        first_result = {
            "success": False,
            "results": {
                "tiktok": {"platform": "tiktok", "success": True},
                "youtube": {"platform": "youtube", "success": False, "error": "temporary"},
            },
        }
        second_result = {
            "success": True,
            "results": {"youtube": {"platform": "youtube", "success": True}},
        }

        with patch.object(
            social_scheduler,
            "publish_clip_native",
            new=AsyncMock(side_effect=[first_result, second_result]),
        ) as publish:
            await social_scheduler.check_and_run_due_posts(now_utc=self.due)
            pending = social_scheduler.get_scheduled_post(self.post["id"])

            self.assertEqual(pending["status"], "pending")
            self.assertEqual(pending["attempts"], 1)
            self.assertTrue(pending["platform_results"]["tiktok"]["success"])
            self.assertGreater(
                social_scheduler._parse_iso_to_utc(pending["next_attempt_at"]),
                self.due,
            )

            await social_scheduler.check_and_run_due_posts(
                now_utc=self.due + timedelta(minutes=2)
            )

        calls = publish.await_args_list
        self.assertEqual(calls[0].kwargs["platforms"], ["tiktok", "youtube"])
        self.assertEqual(calls[1].kwargs["platforms"], ["youtube"])
        complete = social_scheduler.get_scheduled_post(self.post["id"])
        self.assertEqual(complete["status"], "published")
        self.assertIsNotNone(complete["published_at"])

    async def test_stops_after_three_failed_attempts(self):
        failure = {
            "success": False,
            "results": {
                "tiktok": {"platform": "tiktok", "success": False, "error": "network"},
                "youtube": {"platform": "youtube", "success": False, "error": "network"},
            },
        }
        times = [self.due, self.due + timedelta(minutes=2), self.due + timedelta(minutes=8)]

        with patch.object(
            social_scheduler,
            "publish_clip_native",
            new=AsyncMock(return_value=failure),
        ) as publish:
            for now in times:
                await social_scheduler.check_and_run_due_posts(now_utc=now)

        failed = social_scheduler.get_scheduled_post(self.post["id"])
        self.assertEqual(publish.await_count, 3)
        self.assertEqual(failed["attempts"], 3)
        self.assertEqual(failed["status"], "failed")

    async def test_processing_platform_is_refreshed_without_reupload(self):
        processing = {
            "success": False,
            "results": {
                "tiktok": {
                    "platform": "tiktok",
                    "success": False,
                    "pending": True,
                    "publish_id": "publish-1",
                    "provider_status": "PROCESSING_UPLOAD",
                },
                "youtube": {"platform": "youtube", "success": True},
            },
        }
        completed = {
            "platform": "tiktok",
            "success": True,
            "pending": False,
            "publish_id": "publish-1",
            "provider_status": "PUBLISH_COMPLETE",
        }

        with patch.object(
            social_scheduler,
            "publish_clip_native",
            new=AsyncMock(return_value=processing),
        ) as publish, patch.object(
            social_scheduler,
            "refresh_platform_publish_status",
            new=AsyncMock(return_value=completed),
        ) as refresh:
            await social_scheduler.check_and_run_due_posts(now_utc=self.due)
            queued = social_scheduler.get_scheduled_post(self.post["id"])
            self.assertEqual(queued["status"], "processing")

            await social_scheduler.check_and_run_due_posts(
                now_utc=self.due + timedelta(minutes=1)
            )

        self.assertEqual(publish.await_count, 1)
        refresh.assert_awaited_once()
        complete = social_scheduler.get_scheduled_post(self.post["id"])
        self.assertEqual(complete["status"], "published")


if __name__ == "__main__":
    unittest.main()
