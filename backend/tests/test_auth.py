from __future__ import annotations

import json
import logging
import sys
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi.testclient import TestClient

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

import config  # noqa: E402
from main import app  # noqa: E402
from services import auth_service  # noqa: E402
from services.auth_store import (  # noqa: E402
    InMemoryAuthStore,
    LoginRateLimiter,
    auth_store,
    login_rate_limiter,
    register_rate_limiter,
)
from services.session_store import session_store  # noqa: E402
from services.telemetry import JsonLogFormatter, app_logger, log_event  # noqa: E402


class _CaptureLogHandler(logging.Handler):
    def __init__(self) -> None:
        super().__init__(level=logging.INFO)
        self.formatter = JsonLogFormatter()
        self.records: list[dict[str, object]] = []

    def emit(self, record: logging.LogRecord) -> None:
        self.records.append(json.loads(self.format(record)))


class AuthenticationAndAuthorizationTests(unittest.TestCase):
    def setUp(self) -> None:
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()
        self.client = TestClient(app, raise_server_exceptions=False)
        self.log_handler = _CaptureLogHandler()
        app_logger.addHandler(self.log_handler)

    def tearDown(self) -> None:
        app_logger.removeHandler(self.log_handler)
        session_store.clear()
        auth_store.clear()
        login_rate_limiter.clear()
        register_rate_limiter.clear()

    def _register(
        self,
        name: str = "Alice Candidate",
        email: str = "alice@example.com",
        password: str = "StrongPass1",
    ):
        return self.client.post(
            "/api/auth/register",
            json={"name": name, "email": email, "password": password},
        )

    def test_register_login_me_and_password_hashing(self) -> None:
        reg = self._register()
        self.assertEqual(reg.status_code, 201)
        reg_body = reg.json()
        self.assertEqual(reg_body["token_type"], "bearer")
        self.assertEqual(reg_body["user"]["email"], "alice@example.com")
        self.assertEqual(reg_body["user"]["name"], "Alice Candidate")
        token = reg_body["access_token"]

        # Password must be scrypt-hashed, never plaintext
        stored = auth_store.get_user_by_email("alice@example.com")
        assert stored is not None
        self.assertTrue(stored.password_hash.startswith("scrypt$"))
        self.assertNotIn("StrongPass1", stored.password_hash)

        # /me works with bearer token
        me_res = self.client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {token}"}
        )
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.json()["id"], stored.user_id)

        # Login is case-insensitive on email and issues valid token
        login_res = self.client.post(
            "/api/auth/login",
            json={"email": "  ALICE@Example.COM ", "password": "StrongPass1"},
        )
        self.assertEqual(login_res.status_code, 200)
        self.assertEqual(login_res.json()["user"]["id"], stored.user_id)

        # Logs must never contain plaintext passwords or raw tokens
        serialized_logs = json.dumps(self.log_handler.records)
        self.assertNotIn("StrongPass1", serialized_logs)
        self.assertNotIn(token, serialized_logs)

    def test_duplicate_registration_rejected_with_409(self) -> None:
        first = self._register(email="dup@example.com")
        self.assertEqual(first.status_code, 201)

        second = self._register(name="Other Name", email="DUP@example.com")
        self.assertEqual(second.status_code, 409)

    def test_invalid_credentials_and_malformed_requests(self) -> None:
        self._register(email="bob@example.com", password="ValidPass1")

        # Wrong password & unknown email return uniform generic 401
        wrong_pw = self.client.post(
            "/api/auth/login",
            json={"email": "bob@example.com", "password": "WrongPassword9"},
        )
        unknown = self.client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "WrongPassword9"},
        )
        self.assertEqual(wrong_pw.status_code, 401)
        self.assertEqual(unknown.status_code, 401)
        self.assertEqual(wrong_pw.json()["detail"], unknown.json()["detail"])

        # Malformed registration payloads
        for bad_payload in [
            {"name": "A", "email": "x@example.com", "password": "ValidPass1"},
            {"name": "Valid", "email": "not-an-email", "password": "ValidPass1"},
            {"name": "Valid", "email": "x@example.com", "password": "short"},
            {"name": "Valid", "email": "x@example.com", "password": "onlyletters"},
            {"name": "Valid", "email": "x@example.com", "password": "12345678"},
            {
                "name": "Valid",
                "email": "x@example.com",
                "password": "ValidPass1",
                "role": "admin",
            },
        ]:
            with self.subTest(bad_payload=bad_payload):
                res = self.client.post("/api/auth/register", json=bad_payload)
                self.assertEqual(res.status_code, 422)

    def test_logout_revokes_session_immediately(self) -> None:
        reg = self._register(email="logout@example.com")
        token = reg.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        self.assertEqual(self.client.get("/api/auth/me", headers=headers).status_code, 200)

        out = self.client.post("/api/auth/logout", headers=headers)
        self.assertEqual(out.status_code, 200)

        # Subsequent use of revoked token is rejected
        after = self.client.get("/api/auth/me", headers=headers)
        self.assertEqual(after.status_code, 401)

    def test_expired_and_tampered_tokens_rejected(self) -> None:
        reg = self._register(email="exp@example.com")
        user_id = reg.json()["user"]["id"]

        expired_token, _jti, _ttl = auth_service.create_access_token(
            user_id=user_id, ttl_seconds=-5
        )
        res_exp = self.client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {expired_token}"}
        )
        self.assertEqual(res_exp.status_code, 401)
        self.assertIn("expired", res_exp.json()["detail"].lower())

        tampered = f"{reg.json()['access_token']}tamper"
        res_tampered = self.client.get(
            "/api/auth/me", headers={"Authorization": f"Bearer {tampered}"}
        )
        self.assertEqual(res_tampered.status_code, 401)

    def test_unauthenticated_requests_rejected_across_protected_endpoints(self) -> None:
        fake_id = str(uuid4())
        protected_calls = [
            ("GET", "/api/auth/me", None),
            ("POST", "/api/auth/logout", None),
            ("POST", "/api/interview/start", {"topic": "Python", "difficulty": "Easy"}),
            ("GET", f"/api/interview/{fake_id}", None),
            ("POST", "/api/interview/message", {"interview_id": fake_id, "answer": "hi"}),
            ("POST", "/api/interview/end", {"interview_id": fake_id}),
            ("POST", "/api/report/generate", {"interview_id": fake_id}),
        ]
        for method, url, body in protected_calls:
            with self.subTest(method=method, url=url):
                res = self.client.request(method, url, json=body)
                self.assertEqual(res.status_code, 401)

    @patch("services.llm_service.generate_interview_report")
    @patch("services.llm_service.get_next_interviewer_message")
    def test_cross_user_access_attempts_blocked_with_403(
        self, mock_next: MagicMock, mock_report: MagicMock
    ) -> None:
        mock_next.return_value = ("Explain Python decorators.", False)
        user_a = self._register(name="User A", email="usera@example.com").json()
        user_b = self._register(name="User B", email="userb@example.com").json()

        headers_a = {"Authorization": f"Bearer {user_a['access_token']}"}
        headers_b = {"Authorization": f"Bearer {user_b['access_token']}"}

        start = self.client.post(
            "/api/interview/start",
            headers=headers_a,
            json={"topic": "Python", "difficulty": "Easy"},
        )
        self.assertEqual(start.status_code, 201)
        interview_id = start.json()["interview_id"]

        # User B cannot read, answer, end, or generate report for User A's session
        self.assertEqual(
            self.client.get(f"/api/interview/{interview_id}", headers=headers_b).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/interview/message",
                headers=headers_b,
                json={"interview_id": interview_id, "answer": "Hijack"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/interview/end",
                headers=headers_b,
                json={"interview_id": interview_id},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/report/generate",
                headers=headers_b,
                json={"interview_id": interview_id},
            ).status_code,
            403,
        )
        mock_report.assert_not_called()

        events = [r.get("event") for r in self.log_handler.records]
        self.assertIn("unauthorized_session_access", events)

    def test_login_rate_limiting_blocks_after_repeated_failures(self) -> None:
        self._register(email="ratelimit@example.com", password="CorrectPass1")
        with patch.object(config, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 3):
            for _ in range(3):
                fail = self.client.post(
                    "/api/auth/login",
                    json={"email": "ratelimit@example.com", "password": "Wrong1"},
                )
                self.assertEqual(fail.status_code, 401)

            blocked = self.client.post(
                "/api/auth/login",
                json={"email": "ratelimit@example.com", "password": "CorrectPass1"},
            )
            self.assertEqual(blocked.status_code, 429)

    def test_auth_store_failure_returns_safe_500_without_leaking_secrets(self) -> None:
        with patch.object(
            auth_store, "create_user", side_effect=RuntimeError("db failure secret=12345")
        ):
            res = self._register(email="err@example.com")
            self.assertEqual(res.status_code, 500)
            self.assertNotIn("secret=12345", res.text)
            self.assertNotIn("Traceback", res.text)

    def test_per_email_rate_limit_blocks_rotating_forwarded_ip_spoofing(self) -> None:
        self._register(email="victim@example.com", password="CorrectPass1")
        with (
            patch.object(config, "TRUSTED_PROXY_COUNT", 1),
            patch.object(config, "LOGIN_RATE_LIMIT_MAX_ATTEMPTS", 10),
            patch.object(config, "LOGIN_RATE_LIMIT_EMAIL_MAX_ATTEMPTS", 4),
        ):
            for idx in range(4):
                fail = self.client.post(
                    "/api/auth/login",
                    headers={"X-Forwarded-For": f"198.51.100.{idx + 1}"},
                    json={"email": "victim@example.com", "password": "Wrong1"},
                )
                self.assertEqual(fail.status_code, 401)

            blocked = self.client.post(
                "/api/auth/login",
                headers={"X-Forwarded-For": "203.0.113.99"},
                json={"email": "victim@example.com", "password": "CorrectPass1"},
            )
            self.assertEqual(blocked.status_code, 429)

    def test_trusted_proxy_ip_extraction_ignores_leftmost_spoofed_hops(self) -> None:
        from starlette.requests import Request as StarletteRequest
        from routers.auth import _extract_client_ip

        def make_request(xff: str) -> StarletteRequest:
            return StarletteRequest(
                {
                    "type": "http",
                    "method": "POST",
                    "path": "/api/auth/login",
                    "headers": [(b"x-forwarded-for", xff.encode("latin-1"))],
                    "client": ("127.0.0.1", 12345),
                }
            )

        with patch.object(config, "TRUSTED_PROXY_COUNT", 0):
            self.assertEqual(_extract_client_ip(make_request("9.9.9.9, 198.51.100.7")), "127.0.0.1")

        with patch.object(config, "TRUSTED_PROXY_COUNT", 1):
            self.assertEqual(
                _extract_client_ip(make_request("9.9.9.9, 203.0.113.42")),
                "203.0.113.42",
            )
            self.assertEqual(
                _extract_client_ip(make_request("not-an-ip-" + "x" * 200)),
                "unknown",
            )

    def test_register_rate_limiting_blocks_abusive_bursts(self) -> None:
        with patch.object(config, "REGISTER_RATE_LIMIT_MAX_ATTEMPTS", 2):
            r1 = self._register(email="reg1@example.com")
            r2 = self._register(email="reg2@example.com")
            r3 = self._register(email="reg3@example.com")
            self.assertEqual(r1.status_code, 201)
            self.assertEqual(r2.status_code, 201)
            self.assertEqual(r3.status_code, 429)

    def test_non_ascii_oversized_and_boolean_exp_tokens_return_401_without_500(self) -> None:
        import httpx
        from fastapi import HTTPException

        with self.assertRaises(HTTPException) as ctx:
            auth_service.resolve_user_from_token("caf\u00e9.abc.def")
        self.assertEqual(ctx.exception.status_code, 401)

        non_ascii_headers = httpx.Headers([(b"authorization", b"Bearer caf\xe9.abc.def")])
        res_me = self.client.get("/api/auth/me", headers=non_ascii_headers)
        self.assertEqual(res_me.status_code, 401)

        res_tel = self.client.post(
            "/api/telemetry/log",
            headers=non_ascii_headers,
            json={"level": "info", "event": "ping", "action": "test", "message": "ok"},
        )
        self.assertEqual(res_tel.status_code, 202)

        oversized_header = {"Authorization": "Bearer " + ("a." * 2500) + "sig"}
        self.assertEqual(self.client.get("/api/auth/me", headers=oversized_header).status_code, 401)

        # Boolean exp must be rejected even if validly signed
        import base64
        import hashlib
        import hmac as py_hmac

        h_seg = base64.urlsafe_b64encode(b'{"alg":"HS256","typ":"JWT"}').rstrip(b"=").decode()
        p_seg = base64.urlsafe_b64encode(
            b'{"sub":"u1","jti":"j1","iat":1,"exp":true}'
        ).rstrip(b"=").decode()
        sig = py_hmac.new(
            config.AUTH_SECRET_KEY.encode("utf-8"),
            f"{h_seg}.{p_seg}".encode("ascii"),
            hashlib.sha256,
        ).digest()
        s_seg = base64.urlsafe_b64encode(sig).rstrip(b"=").decode()
        with self.assertRaises(ValueError):
            auth_service.decode_and_verify_token(f"{h_seg}.{p_seg}.{s_seg}")

    def test_auth_secret_validation_rejects_weak_placeholder_or_missing_in_prod(self) -> None:
        with self.assertRaises(RuntimeError):
            config.resolve_auth_secret(None, production=True)
        with self.assertRaises(RuntimeError):
            config.resolve_auth_secret("replace_with_a_long_random_secret", production=False)
        with self.assertRaises(RuntimeError):
            config.resolve_auth_secret("too-short", production=True)

        ephemeral_val, is_ephemeral = config.resolve_auth_secret("", production=False)
        self.assertTrue(is_ephemeral)
        self.assertGreaterEqual(len(ephemeral_val), 32)

        strong = "a" * 40
        prod_val, is_ephemeral_prod = config.resolve_auth_secret(strong, production=True)
        self.assertEqual(prod_val, strong)
        self.assertFalse(is_ephemeral_prod)

    def test_store_and_rate_limiter_evict_expired_entries(self) -> None:
        store = InMemoryAuthStore()
        past = time.time() - 10
        future = time.time() + 600
        for idx in range(260):
            store.create_session(f"expired-{idx}", "u1", expires_at=past)
        store.create_session("active-1", "u1", expires_at=future)
        self.assertIsNone(store.get_session("expired-0"))
        self.assertIsNotNone(store.get_session("active-1"))

        limiter = LoginRateLimiter(max_attempts=3, window_seconds=1)
        for idx in range(260):
            limiter._attempts[f"stale:{idx}"] = [time.monotonic() - 10]
        limiter._last_sweep = 0.0
        limiter.record_failure("fresh:user@example.com")
        self.assertEqual(len(limiter._attempts), 1)
        self.assertIn("fresh:user@example.com", limiter._attempts)

    def test_telemetry_redacts_sensitive_keys_and_json_passwords(self) -> None:
        log_event(
            level="warning",
            event="redaction_check",
            action="test",
            message='Payload {"password": "MySecretPassword1", "token": "tok_999"}',
            details={"password": "RawPassword99", "safe_note": "ok"},
        )
        matching = [r for r in self.log_handler.records if r.get("event") == "redaction_check"]
        self.assertTrue(matching)
        record = matching[-1]
        self.assertNotIn("MySecretPassword1", str(record))
        self.assertNotIn("tok_999", str(record))
        self.assertNotIn("RawPassword99", str(record))

    def test_scrypt_auth_does_not_block_async_health_endpoint(self) -> None:
        import asyncio
        import httpx

        async def _run_concurrent() -> tuple[httpx.Response, httpx.Response]:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
                reg_task = asyncio.create_task(
                    client.post(
                        "/api/auth/register",
                        json={
                            "name": "Async Candidate",
                            "email": "async@example.com",
                            "password": "AsyncPassword1",
                        },
                    )
                )
                health_task = asyncio.create_task(client.get("/health"))
                return await asyncio.gather(reg_task, health_task)

        reg_res, health_res = asyncio.run(_run_concurrent())
        self.assertEqual(reg_res.status_code, 201)
        self.assertEqual(health_res.status_code, 200)
        self.assertEqual(health_res.json(), {"status": "ok"})


if __name__ == "__main__":
    unittest.main()
