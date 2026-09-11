"""Test suite for database persistence (UserPreference, UserApiKey, Job, Clip, JobLog).

Tests encryption, CRUD lifecycle on Neon PostgreSQL, and schema compliance.
Run inside backend container:
  python -m unittest tests/test_database_persistence.py
"""
import os
import unittest
import uuid
from decimal import Decimal
from datetime import datetime, timezone

from dotenv import load_dotenv
load_dotenv("/app/.env")

from sqlalchemy import delete
from cloud import database, models, persistence


class TestDatabasePersistence(unittest.IsolatedAsyncioTestCase):

    async def asyncSetUp(self):
        await database.init_engine()
        self.test_user_id = uuid.uuid4()
        self.test_email = f"test-persist-{uuid.uuid4().hex[:8]}@example.com"
        self.test_job_id = f"job-test-{uuid.uuid4().hex[:12]}"

        # Seed a test user
        async with database.session() as s:
            user = models.User(
                id=self.test_user_id,
                email=self.test_email,
                created_at=datetime.now(timezone.utc)
            )
            s.add(user)
            await s.commit()

    async def asyncTearDown(self):
        # Clean up seeded test records (Cascade handles preferences, keys, clips, logs)
        async with database.session() as s:
            await s.execute(delete(models.Job).where(models.Job.id == self.test_job_id))
            await s.execute(delete(models.User).where(models.User.id == self.test_user_id))
            await s.commit()

    def test_secret_encryption_and_masking(self):
        raw_key = "AIzaSyD-1234567890abcdefghijklmno"
        encrypted = persistence.encrypt_secret(raw_key)
        self.assertNotEqual(raw_key, encrypted)
        
        decrypted = persistence.decrypt_secret(encrypted)
        self.assertEqual(raw_key, decrypted)

        masked = persistence.mask_key(raw_key)
        self.assertTrue(masked.startswith("AIza"))
        self.assertTrue(masked.endswith("lmno"))
        self.assertIn("••••••••", masked)

    async def test_user_preferences_lifecycle(self):
        # 1. Default preferences on miss
        prefs = await persistence.get_user_preferences(self.test_user_id)
        self.assertFalse(prefs["sidebar_collapsed"])
        self.assertEqual(prefs["theme"], "dark")

        # 2. Update preferences
        updates = {
            "sidebar_collapsed": True,
            "theme": "nordic-glacier",
            "hook_prefs": {"style": "question_hook", "duration": 3.0},
            "editor_settings": {"hide_source": True},
            "onboarding_completed": True,
        }
        saved = await persistence.upsert_user_preferences(self.test_user_id, updates)
        self.assertTrue(saved["sidebar_collapsed"])
        self.assertEqual(saved["theme"], "nordic-glacier")
        self.assertEqual(saved["hook_prefs"]["style"], "question_hook")
        self.assertTrue(saved["onboarding_completed"])

        # 3. Fetch again to verify persistence
        fetched = await persistence.get_user_preferences(self.test_user_id)
        self.assertEqual(fetched["theme"], "nordic-glacier")
        self.assertTrue(fetched["sidebar_collapsed"])

    async def test_user_byok_keys_lifecycle(self):
        # 1. Save Gemini API key
        await persistence.save_user_byok_key(
            user_id=self.test_user_id,
            provider="gemini",
            api_key="AIzaSyD-fake-gemini-key-12345678",
        )

        # 2. Save Custom LLM configuration
        await persistence.save_user_byok_key(
            user_id=self.test_user_id,
            provider="custom_llm",
            api_key="sk-openai-custom-token-abcdef",
            base_url="https://llm.suniesis.ai/v1",
            model_name="gpt-5.6-sol",
            extra_config={"temperature": 0.7}
        )

        # 3. Retrieve keys list (masked for frontend security)
        keys_list = await persistence.get_user_byok_keys(self.test_user_id)
        self.assertEqual(len(keys_list), 2)
        gemini_item = next(k for k in keys_list if k["provider"] == "gemini")
        self.assertIn("••••••••", gemini_item["masked_key"])
        self.assertNotIn("AIzaSyD-fake-gemini-key-12345678", gemini_item["masked_key"])

        # 4. Retrieve plain key for worker execution
        plain_custom = await persistence.get_user_byok_key_plain(self.test_user_id, "custom_llm")
        self.assertIsNotNone(plain_custom)
        self.assertEqual(plain_custom["api_key"], "sk-openai-custom-token-abcdef")
        self.assertEqual(plain_custom["base_url"], "https://llm.suniesis.ai/v1")
        self.assertEqual(plain_custom["model_name"], "gpt-5.6-sol")

        # 5. Delete a key
        deleted = await persistence.delete_user_byok_key(self.test_user_id, "gemini")
        self.assertTrue(deleted)
        remaining = await persistence.get_user_byok_keys(self.test_user_id)
        self.assertEqual(len(remaining), 1)

    async def test_job_and_clips_lifecycle(self):
        # 1. Create Job (queued)
        await persistence.create_job(
            job_id=self.test_job_id,
            user_id=self.test_user_id,
            source_type="url",
            source_url="https://youtube.com/watch?v=sample123",
            options={"layouts": ["split", "camera_inset"], "auto_hook": True},
            minio_bucket="shortscraft"
        )

        job_data = await persistence.get_job_record(self.test_job_id)
        self.assertIsNotNone(job_data)
        self.assertEqual(job_data["status"], "queued")
        self.assertEqual(job_data["progress"], 0)

        # 2. Update status to processing and append logs
        await persistence.update_job_status(
            job_id=self.test_job_id,
            status="processing",
            progress=45
        )
        await persistence.append_job_log(self.test_job_id, "Audio transcription started via Whisper.")
        await persistence.append_job_log(self.test_job_id, "Analyzing viral hooks with AI.")

        logs = await persistence.get_job_logs(self.test_job_id)
        self.assertEqual(len(logs), 2)
        self.assertIn("transcription started", logs[0]["message"])

        # 3. Save generated clips
        clips_payload = [
            {
                "index": 0,
                "title": "Secrets of High-Performance Systems",
                "start": 12.5,
                "end": 42.0,
                "duration": 29.5,
                "hook": "Why 99% of developers miss this database pattern:",
                "score": 94,
                "video_url": f"/videos/{self.test_job_id}/clip_1.mp4",
                "thumbnail_url": f"/videos/{self.test_job_id}/thumb_1.jpg",
                "minio_s3_key": f"jobs/{self.test_job_id}/clip_1.mp4",
                "metadata": {"words_count": 82}
            },
            {
                "index": 1,
                "title": "Zero Latency Scaling",
                "start": 55.0,
                "end": 90.0,
                "duration": 35.0,
                "hook": "Stop using local storage for sensitive tokens:",
                "score": 88,
                "video_url": f"/videos/{self.test_job_id}/clip_2.mp4",
                "thumbnail_url": f"/videos/{self.test_job_id}/thumb_2.jpg",
                "minio_s3_key": f"jobs/{self.test_job_id}/clip_2.mp4",
                "metadata": {"words_count": 95}
            }
        ]
        await persistence.save_job_clips(self.test_job_id, clips_payload)

        # 4. Mark job as completed
        await persistence.update_job_status(
            job_id=self.test_job_id,
            status="completed",
            progress=100,
            cost_analysis={"tokens": 1520, "estimated_cost_usd": 0.003}
        )

        # 5. Fetch full job record and verify frontend structure
        completed_job = await persistence.get_job_record(self.test_job_id)
        self.assertEqual(completed_job["status"], "completed")
        self.assertEqual(completed_job["progress"], 100)
        self.assertIsNotNone(completed_job["result"])
        self.assertEqual(len(completed_job["result"]["clips"]), 2)
        
        first_clip = completed_job["result"]["clips"][0]
        self.assertEqual(first_clip["title"], "Secrets of High-Performance Systems")
        self.assertEqual(first_clip["score"], 94)
        self.assertEqual(first_clip["duration"], 29.5)
        self.assertIn("clip_1.mp4", first_clip["video_url"])
        self.assertEqual(len(completed_job["logs"]), 2)


if __name__ == "__main__":
    unittest.main()

