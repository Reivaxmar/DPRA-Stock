import json
import unittest

from dpra_stock_sdk import DpraStockClient, DpraStockError


def response(payload, status=200, status_text="OK"):
    return status, status_text, "" if payload is None else json.dumps(payload)


class ClientTests(unittest.TestCase):
    def test_market_overview_uses_rpc_and_authenticated_headers(self):
        requests = []

        def transport(url, method, headers, body, timeout):
            requests.append((url, method, headers, body, timeout))
            return response([{"symbol": "TLSC", "price": 120}])

        client = DpraStockClient(
            supabase_url="https://example.supabase.co/",
            anon_key="public-key",
            access_token="user-token",
            transport=transport,
        )
        self.assertEqual(client.get_market_overview(), [{"symbol": "TLSC", "price": 120}])
        self.assertEqual(
            requests[0][0],
            "https://example.supabase.co/rest/v1/rpc/market_overview",
        )
        self.assertEqual(requests[0][1], "POST")
        self.assertEqual(requests[0][2]["Authorization"], "Bearer user-token")
        self.assertEqual(requests[0][3], "{}")

    def test_buy_normalizes_symbol_and_never_retries(self):
        requests = []

        def transport(url, method, headers, body, timeout):
            requests.append((url, body))
            return response([{"bought": 2, "paid": 51}])

        client = DpraStockClient(
            supabase_url="https://example.supabase.co",
            anon_key="public-key",
            access_token="user-token",
            transport=transport,
        )
        self.assertEqual(client.buy(" tlsc ", 2), {"bought": 2, "paid": 51})
        self.assertEqual(len(requests), 1)
        self.assertEqual(
            requests[0][0],
            "https://example.supabase.co/rest/v1/rpc/market_buy",
        )
        self.assertEqual(json.loads(requests[0][1]), {"company": "TLSC", "shares": 2})

    def test_invalid_inputs_fail_before_request(self):
        requests = []
        client = DpraStockClient(
            supabase_url="https://example.supabase.co",
            anon_key="public-key",
            transport=lambda *args: requests.append(args) or response([]),
        )
        with self.assertRaises(TypeError):
            client.buy("bad-symbol", 1)
        with self.assertRaises(ValueError):
            client.sell("TLSC", 0)
        with self.assertRaises(ValueError):
            client.get_market_history("TLSC", hours=9000)
        self.assertEqual(requests, [])

    def test_supabase_error_details_are_preserved(self):
        client = DpraStockClient(
            supabase_url="https://example.supabase.co",
            anon_key="public-key",
            access_token="user-token",
            transport=lambda *args: response(
                {"code": "P0001", "message": "insufficient_coins", "details": "balance too low"},
                status=400,
                status_text="Bad Request",
            ),
        )
        with self.assertRaises(DpraStockError) as raised:
            client.buy("TLSC", 1)
        self.assertEqual(raised.exception.status, 400)
        self.assertEqual(raised.exception.code, "P0001")
        self.assertEqual(raised.exception.details, "balance too low")
        self.assertEqual(str(raised.exception), "insufficient_coins")

    def test_sign_in_stores_session_tokens(self):
        requests = []

        def transport(url, method, headers, body, timeout):
            requests.append((url, headers))
            if "auth/v1/token" in url:
                return response(
                    {
                        "access_token": "signed-in-token",
                        "refresh_token": "refresh-token",
                        "expires_in": 3600,
                        "user": {"id": "user-id"},
                    }
                )
            return response([])

        client = DpraStockClient.sign_in_with_password(
            supabase_url="https://example.supabase.co",
            anon_key="public-key",
            email="trader@example.test",
            password="example-password",
            transport=transport,
        )
        self.assertEqual(client.get_companies(), [])
        self.assertEqual(requests[0][0], "https://example.supabase.co/auth/v1/token?grant_type=password")
        self.assertEqual(requests[1][1]["Authorization"], "Bearer signed-in-token")

    def test_get_account_uses_authenticated_profile(self):
        requests = []

        def transport(url, method, headers, body, timeout):
            requests.append((url, headers))
            if url.endswith("/auth/v1/user"):
                return response({"id": "current-user"})
            if "/rest/v1/profiles?" in url:
                return response([{"coins": 125}])
            if "/rest/v1/market_holdings?" in url:
                return response([{"symbol": "TLSC", "shares": 2, "cost": "40.00"}])
            raise AssertionError(f"Unexpected request: {url}")

        client = DpraStockClient(
            supabase_url="https://example.supabase.co",
            anon_key="public-key",
            access_token="user-token",
            transport=transport,
        )
        self.assertEqual(
            client.get_account(),
            {
                "user": {"id": "current-user"},
                "coins": 125,
                "holdings": [{"symbol": "TLSC", "shares": 2, "cost": 40}],
            },
        )
        profile_url, headers = next(item for item in requests if "/rest/v1/profiles?" in item[0])
        self.assertIn("id=eq.current-user", profile_url)
        self.assertEqual(headers["Authorization"], "Bearer user-token")


if __name__ == "__main__":
    unittest.main()
