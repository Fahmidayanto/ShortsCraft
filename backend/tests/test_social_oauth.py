import unittest
from unittest.mock import patch

import services.social_oauth as social_oauth


class _Response:
    status_code = 200

    def json(self):
        return {
            "access_token": "new-access-token",
            "refresh_token": "new-refresh-token",
            "expires_in": 86400,
        }


class _Client:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return None

    async def post(self, *_args, **_kwargs):
        return _Response()


class SocialOAuthRefreshTest(unittest.IsolatedAsyncioTestCase):
    async def test_force_refresh_replaces_unexpired_but_rejected_tiktok_token(self):
        store = {
            "tiktok": {
                "connected": True,
                "access_token": "rejected-token",
                "refresh_token": "refresh-token",
                "expires_at": 9999999999,
            }
        }

        with patch.object(social_oauth, "_load_json", return_value=store), patch.object(
            social_oauth, "_save_json"
        ) as save, patch.object(
            social_oauth,
            "get_app_credentials",
            return_value={"client_id": "client", "client_secret": "secret"},
        ), patch.object(social_oauth.httpx, "AsyncClient", return_value=_Client()):
            token = await social_oauth.get_valid_token("tiktok", force_refresh=True)

        self.assertEqual(token, "new-access-token")
        self.assertEqual(store["tiktok"]["refresh_token"], "new-refresh-token")
        save.assert_called_once()


if __name__ == "__main__":
    unittest.main()
