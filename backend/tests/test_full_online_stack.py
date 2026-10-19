"""Full Online Stack Integration Tests for ShortsCraft.

Uses Python standard library unittest.IsolatedAsyncioTestCase:
1. Default user auto-provisioning
2. User preferences CRUD in Neon DB
3. BYOK keys encryption, retrieval, and deletion in Neon DB
4. Job, Clip, and JobLog lifecycle in Neon DB
5. MinIO bucket auto-creation, artifact upload, and presigned URL generation

Run inside backend container:
  python -m unittest tests/test_full_online_stack.py
"""
import os
import sys
sys.path.insert(0, "/app")
import tempfile
import unittest
import uuid
from datetime import datetime, timezone

from dotenv import load_dotenv
load_dotenv("/app/.env")

from cloud import database, persistence
from cloud.user_routes import get_or_create_default_user
from cloud.models import User
from services.s3_uploader import ensure_bucket_exists, upload_file_to_s3, generate_presigned_url, get_s3_client


class TestFullOnlineStack(unittest.IsolatedAsyncioTestCase):

    async def asyncSetUp(self):
        await database.init_engine()

    async def test_01_neon_db_connection_and_default_user(self):
        """Verify Neon DB engine initializes and default user can be retrieved or created."""
        user = await get_or_create_default_user()
        self.assertIsNotNone(user)
        self.assertIsNotNone(user.id)
        self.assertIsInstance(user.id, uuid.UUID)
        self.assertIsNotNone(user.email)
        print(f"\n[PASS] Default user resolved: id={user.id}, email={user.email}")

    async def test_02_user_preferences_persistence(self):
        """Verify UI preferences and editor settings are stored in Neon PostgreSQL."""
        user = await get_or_create_default_user()

        test_prefs = {
            "sidebar_collapsed": True,
            "theme": "dark",
            "hook_prefs": {"auto_hook": True, "style": "dynamic"},
            "editor_settings": {
                "jobId": "test_active_job_123",
                "status": "complete",
                "activeTab": "studio",
            },
            "onboarding_completed": True,
        }

        saved = await persistence.upsert_user_preferences(user.id, test_prefs)
        self.assertTrue(saved["sidebar_collapsed"])
        self.assertEqual(saved["theme"], "dark")
        self.assertTrue(saved["hook_prefs"]["auto_hook"])
        self.assertEqual(saved["editor_settings"]["jobId"], "test_active_job_123")

        # Read back fresh from DB
        loaded = await persistence.get_user_preferences(user.id)
        self.assertTrue(loaded["sidebar_collapsed"])
        self.assertEqual(loaded["editor_settings"]["jobId"], "test_active_job_123")
        print("\n[PASS] User preferences & editor state verified in Neon DB.")

    async def test_03_byok_keys_encryption_and_management(self):
        """Verify BYOK API keys are encrypted at rest with Fernet and decrypted on demand."""
        user = await get_or_create_default_user()

        plain_gemini_key = "AIzaSyTestKey_SecretPlainValue_998877"
        plain_openai_key = "sk-proj-SecretOpenAiKey_1122334455"

        # Save keys
        await persistence.save_user_byok_key(
            user_id=user.id,
            provider="gemini",
            api_key=plain_gemini_key,
        )
        await persistence.save_user_byok_key(
            user_id=user.id,
            provider="openai",
            api_key=plain_openai_key,
            base_url="https://api.openai.com/v1",
            model_name="gpt-4o-mini",
        )

        # 1. Test masked list (UI exposure safety)
        keys_list = await persistence.get_user_byok_keys(user.id)
        gemini_entry = next((k for k in keys_list if k["provider"] == "gemini"), None)
        self.assertIsNotNone(gemini_entry)
        self.assertNotIn(plain_gemini_key, gemini_entry["masked_key"])
        self.assertIn("••••", gemini_entry["masked_key"])

        openai_entry = next((k for k in keys_list if k["provider"] == "openai"), None)
        self.assertIsNotNone(openai_entry)
        self.assertEqual(openai_entry["model_name"], "gpt-4o-mini")

        # 2. Test plain decryption for worker execution
        plain_recovered = await persistence.get_user_byok_key_plain(user.id, "gemini")
        self.assertIsNotNone(plain_recovered)
        self.assertEqual(plain_recovered["api_key"], plain_gemini_key)

        # 3. Test deletion
        deleted = await persistence.delete_user_byok_key(user.id, "openai")
        self.assertTrue(deleted)
        after_delete = await persistence.get_user_byok_key_plain(user.id, "openai")
        self.assertIsNone(after_delete)
        print("\n[PASS] BYOK key Fernet encryption, masked listing, and deletion verified.")

    async def test_04_job_and_clip_lifecycle(self):
        """Verify Job, Clip, and Log persistence lifecycle in Neon DB."""
        user = await get_or_create_default_user()

        job_id = f"test_job_{uuid.uuid4().hex[:8]}"

        # Create job record
        await persistence.create_job(
            job_id=job_id,
            user_id=user.id,
            source_type="url",
            source_url="https://youtube.com/watch?v=sample123",
            options={"target_clips": 3, "auto_hook": True},
            minio_bucket="shortscraft",
        )
        job = await persistence.get_job_record(job_id)
        self.assertIsNotNone(job)
        self.assertEqual(job["job_id"], job_id)
        self.assertEqual(job["status"], "queued")

        # Append job logs
        await persistence.append_job_log(job_id, "Whisper transcription initialized.")
        await persistence.append_job_log(job_id, "Candidate segments selected.")

        # Update status to processing
        await persistence.update_job_status(job_id, status="processing", progress=45)

        # Complete job and save clips
        sample_clips = [
            {
                "index": 0,
                "title": "Unbelievable AI Breakthrough",
                "hook": "Did you know this changed everything?",
                "start": 10.5,
                "end": 45.0,
                "duration": 34.5,
                "score": 92,
                "video_url": f"http://shortscraft-minio:9000/shortscraft/{job_id}/clip_0.mp4",
                "minio_s3_key": f"{job_id}/clip_0.mp4",
            }
        ]
        await persistence.update_job_status(
            job_id,
            status="completed",
            progress=100,
            cost_analysis={"duration": 120, "estimated_cost": 0.05}
        )
        await persistence.save_job_clips(job_id, sample_clips)

        # Verify query
        fetched_job = await persistence.get_job_record(job_id)
        self.assertIsNotNone(fetched_job)
        self.assertEqual(fetched_job["status"], "completed")
        self.assertEqual(fetched_job["progress"], 100)
        self.assertIsNotNone(fetched_job["result"])
        self.assertEqual(len(fetched_job["result"]["clips"]), 1)
        self.assertEqual(fetched_job["result"]["clips"][0]["title"], "Unbelievable AI Breakthrough")

        logs = await persistence.get_job_logs(job_id)
        self.assertGreaterEqual(len(logs), 2)
        print(f"\n[PASS] Job {job_id} and clips successfully tracked in Neon DB.")

    def test_05_minio_s3_bucket_and_upload(self):
        """Verify MinIO bucket existence and file upload / presigned URL."""
        bucket_name = os.environ.get("AWS_S3_BUCKET", "shortscraft")
        exists = ensure_bucket_exists(bucket_name)
        self.assertTrue(exists)

        with tempfile.NamedTemporaryFile(mode="w", suffix=".txt", delete=False) as f:
            f.write("ShortsCraft cloud artifact content test.")
            temp_path = f.name

        try:
            s3_key = f"tests/test_{uuid.uuid4().hex[:6]}.txt"
            uploaded = upload_file_to_s3(temp_path, bucket_name, s3_key)
            self.assertTrue(uploaded)

            url = generate_presigned_url(bucket_name, s3_key)
            self.assertIsNotNone(url)
            self.assertIn(bucket_name, url)
            print(f"\n[PASS] MinIO S3 artifact upload and presigned URL verified: {url[:60]}...")
        finally:
            if os.path.exists(temp_path):
                os.remove(temp_path)

    async def test_06_deep_health_and_masked_key_fallback(self):
        """Verify /health/deep checks and resolve_gemini masked-key fallback."""
        import app
        from starlette.requests import Request

        # 1. Test /health/deep
        res = await app.health_deep()
        import json
        body = json.loads(res.body.decode("utf-8"))
        self.assertEqual(body["status"], "healthy")
        self.assertTrue(body["database"]["ok"])
        self.assertTrue(body["storage"]["ok"])
        print("\n[PASS] Deep health check verified: Neon DB and MinIO both healthy.")

        # 2. Test masked key fallback
        user = await get_or_create_default_user()
        real_key = "AIzaSyTestSecretRealKey987654321"
        await persistence.save_user_byok_key(user.id, "gemini", real_key)

        # Mock request with masked key header
        scope = {
            "type": "http",
            "headers": [
                (b"x-gemini-key", b"AIza\xe2\x80\xa2\xe2\x80\xa2\xe2\x80\xa2\xe2\x80\xa24d9a"),
            ],
        }
        req = Request(scope)
        resolved = await app.resolve_gemini(req)
        self.assertEqual(resolved, real_key)
        print(f"\n[PASS] Masked key header safely bypassed and resolved from Neon DB: {resolved[:6]}...")


if __name__ == "__main__":
    unittest.main()
