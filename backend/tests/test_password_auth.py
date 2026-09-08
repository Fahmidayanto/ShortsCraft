"""Real Neon integration check; creates and cleans only uniquely named test accounts.
Run inside the backend container: python -m unittest discover -s tests -p test_password_auth.py -v
"""
import os
import secrets
import unittest
import uuid
from datetime import timedelta

from dotenv import load_dotenv
load_dotenv('/app/.env')
import httpx
from sqlalchemy import delete, select
from cloud import database
from cloud.models import User, PasswordCredential, BrowserSession, PasswordAttempt
from cloud.password_auth import COOKIE, digest, now, password_hash, password_matches


class PasswordUnitTest(unittest.TestCase):
    def test_hashing(self):
        raw = secrets.token_urlsafe(24)
        encoded = password_hash(raw)
        self.assertTrue(password_matches(raw, encoded))
        self.assertFalse(password_matches(raw + 'wrong', encoded))
        self.assertFalse(password_matches(raw, 'corrupt'))
        self.assertNotEqual(encoded, password_hash(raw))
        self.assertNotIn(raw, encoded)


class PasswordIntegrationTest(unittest.IsolatedAsyncioTestCase):
    async def test_account_and_session_lifecycle(self):
        await database.init_engine()
        origin = os.environ.get('FRONTEND_URL', 'http://localhost:5175')
        email = f'auth-e2e-{uuid.uuid4().hex}@example.com'
        payload = {'email': email, 'password': secrets.token_urlsafe(24), 'name': 'Test Creator', 'terms_accepted': True}
        account_id = None
        async with httpx.AsyncClient(base_url='http://127.0.0.1:8000', headers={'Origin': origin}, timeout=20) as client:
            try:
                self.assertEqual((await client.get('/api/me')).status_code, 401)
                invalid = await client.post('/api/auth/sign-up', json={**payload, 'password': 'short'})
                self.assertEqual(invalid.status_code, 422)
                self.assertNotIn('short', invalid.text)
                self.assertEqual((await client.post('/api/auth/sign-up', json={**payload, 'terms_accepted': False})).status_code, 400)
                self.assertEqual((await client.post('/api/auth/sign-up', json=payload, headers={'Origin': 'https://evil.example'})).status_code, 403)
                created = await client.post('/api/auth/sign-up', json=payload)
                self.assertEqual(created.status_code, 201, created.text)
                token = client.cookies.get(COOKIE)
                self.assertTrue(token)
                self.assertIn('HttpOnly', created.headers['set-cookie'])
                self.assertIn('SameSite=strict', created.headers['set-cookie'])
                self.assertNotIn('Max-Age', created.headers['set-cookie'])
                me = (await client.get('/api/me')).json()
                account_id = uuid.UUID(me['user']['id'])
                self.assertEqual(me['user']['name'], 'Test Creator')
                async with database.session() as session:
                    credential = await session.get(PasswordCredential, account_id)
                    self.assertNotEqual(credential.password_hash, payload['password'])
                    self.assertIsNotNone(await session.get(BrowserSession, digest(token)))
                    self.assertIsNone(await session.get(BrowserSession, token))
                self.assertEqual((await client.post('/api/auth/sign-up', json=payload)).status_code, 409)
                self.assertEqual((await client.post('/api/auth/logout', headers={'Origin': 'https://evil.example'})).status_code, 403)
                self.assertEqual((await client.post('/api/auth/logout')).status_code, 200)
                self.assertEqual((await client.get('/api/me')).status_code, 401)
                client.cookies.set(COOKIE, token)
                self.assertEqual((await client.get('/api/me')).status_code, 401, 'Revoked cookie must fail')
                client.cookies.clear()
                bad = await client.post('/api/auth/sign-in', json={**payload, 'password': 'bad-password'})
                self.assertEqual(bad.status_code, 401)
                good = await client.post('/api/auth/sign-in', json={**payload, 'email': email.upper(), 'remember': True})
                self.assertEqual(good.status_code, 200, good.text)
                self.assertIn('Max-Age=2592000', good.headers['set-cookie'])
                token = client.cookies.get(COOKIE)
                self.assertEqual((await client.get('/api/me')).status_code, 200)
                async with database.session() as session:
                    async with session.begin():
                        row = await session.get(BrowserSession, digest(token))
                        row.expires_at = now() - timedelta(seconds=1)
                self.assertEqual((await client.get('/api/me')).status_code, 401, 'Expired cookie must fail')
                # Rate limit is persisted in Postgres, including failed attempts.
                statuses = [(await client.post('/api/auth/sign-in', json={**payload, 'password': 'bad-password'})).status_code for _ in range(8)]
                self.assertIn(429, statuses)
            finally:
                async with database.session() as session:
                    async with session.begin():
                        await session.execute(delete(User).where(User.email == email))
                        await session.execute(delete(PasswordAttempt).where(PasswordAttempt.email_hash == digest(email)))
                await database._engine.dispose()


if __name__ == '__main__':
    unittest.main()
