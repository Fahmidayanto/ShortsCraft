import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

import services.social_oauth as social_oauth
import services.social_publishers as social_publishers


class TikTokPublishStatusTest(unittest.TestCase):
    def test_tiktok_connection_requests_direct_publish_scope(self):
        with patch.object(
            social_oauth,
            "get_app_credentials",
            return_value={"client_id": "client", "client_secret": "secret"},
        ), patch.object(social_oauth, "get_redirect_base", return_value=None):
            url = social_oauth.get_auth_url("tiktok", "https://app.example/callback")

        scopes = parse_qs(urlparse(url).query)["scope"][0].split(",")
        self.assertIn("video.publish", scopes)

    def test_publish_complete_is_the_only_success_state(self):
        result = social_publishers._tiktok_status_result(
            {"status": "PUBLISH_COMPLETE", "publicaly_available_post_id": [123]},
            "publish-1",
        )

        self.assertTrue(result["success"])
        self.assertFalse(result["pending"])
        self.assertEqual(result["post_ids"], [123])

    def test_processing_upload_is_not_reported_as_published(self):
        result = social_publishers._tiktok_status_result(
            {"status": "PROCESSING_UPLOAD", "uploaded_bytes": 500},
            "publish-2",
        )

        self.assertFalse(result["success"])
        self.assertTrue(result["pending"])
        self.assertEqual(result["provider_status"], "PROCESSING_UPLOAD")

    def test_inbox_delivery_requires_user_action(self):
        result = social_publishers._tiktok_status_result(
            {"status": "SEND_TO_USER_INBOX"},
            "publish-3",
        )

        self.assertFalse(result["success"])
        self.assertTrue(result["pending"])
        self.assertTrue(result["requires_user_action"])

    def test_failed_status_preserves_provider_reason(self):
        result = social_publishers._tiktok_status_result(
            {"status": "FAILED", "fail_reason": "spam_risk"},
            "publish-4",
        )

        self.assertFalse(result["success"])
        self.assertFalse(result["pending"])
        self.assertEqual(result["error"], "spam_risk")

    def test_direct_post_uses_live_creator_permissions(self):
        post_info = social_publishers._tiktok_post_info(
            "Caption",
            {
                "privacy_level_options": ["SELF_ONLY", "PUBLIC_TO_EVERYONE"],
                "comment_disabled": True,
                "duet_disabled": False,
                "stitch_disabled": True,
            },
        )

        self.assertEqual(post_info["privacy_level"], "PUBLIC_TO_EVERYONE")
        self.assertTrue(post_info["disable_comment"])
        self.assertTrue(post_info["disable_stitch"])

    def test_direct_post_refuses_to_claim_public_when_not_allowed(self):
        with self.assertRaisesRegex(ValueError, "public direct posts"):
            social_publishers._tiktok_post_info(
                "Caption", {"privacy_level_options": ["SELF_ONLY"]}
            )

    def test_missing_publish_scope_falls_back_to_tiktok_inbox(self):
        mode = social_publishers._tiktok_upload_mode(
            {"error": {"code": "scope_not_authorized"}}
        )

        self.assertEqual(mode, "inbox")

    def test_creator_capabilities_enable_direct_post(self):
        mode = social_publishers._tiktok_upload_mode(
            {
                "data": {"privacy_level_options": ["PUBLIC_TO_EVERYONE"]},
                "error": {"code": "ok"},
            }
        )

        self.assertEqual(mode, "direct")


if __name__ == "__main__":
    unittest.main()
