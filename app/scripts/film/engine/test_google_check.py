"""google_check's promise: each answer Google gives the two doors becomes the one thing to fix.

    python -m unittest discover -s app/scripts/film/engine -p "test_*.py"
"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from google_check import diagnose  # noqa: E402


def google_error(code, status, message, reason=None):
    details = [{"@type": "type.googleapis.com/google.rpc.ErrorInfo", "reason": reason}] if reason else []
    return json.dumps({"error": {"code": code, "status": status, "message": message, "details": details}})


class Diagnose(unittest.TestCase):
    def test_a_missing_key_says_the_secret_did_not_arrive(self):
        body = google_error(403, "PERMISSION_DENIED", "Method doesn't allow unregistered callers (callers without "
                            "established identity). Please use API Key or other form of API consumer identity.")
        self.assertIn("No key arrived", diagnose("studio", 403, body))

    def test_a_key_sent_as_bearer_says_rename_the_header(self):
        body = google_error(401, "UNAUTHENTICATED", "Request had invalid authentication credentials. Expected OAuth 2 "
                            "access token, login cookie or other valid authentication credential.")
        self.assertIn("x-goog-api-key", diagnose("studio", 401, body))

    def test_a_wrong_key_says_the_value_or_the_prefix(self):
        body = google_error(400, "INVALID_ARGUMENT", "API key not valid. Please pass a valid API key.", "API_KEY_INVALID")
        self.assertIn("clear the prefix", diagnose("studio", 400, body))

    def test_a_disabled_api_carries_googles_own_link(self):
        link = "https://console.developers.google.com/apis/api/aiplatform.googleapis.com/overview?project=123"
        body = google_error(403, "PERMISSION_DENIED", f"Vertex AI API has not been used in project 123 before or it is "
                            f"disabled. Enable it by visiting {link} then retry.", "SERVICE_DISABLED")
        line = diagnose("vertex", 403, body)
        self.assertIn("switched off", line)
        self.assertIn(link, line)

    def test_a_missing_role_names_vertex_ai_user(self):
        body = google_error(403, "PERMISSION_DENIED", "Permission 'aiplatform.endpoints.predict' denied on resource.",
                            "IAM_PERMISSION_DENIED")
        self.assertIn("roles/aiplatform.user", diagnose("vertex", 403, body))

    def test_a_vertex_call_with_no_token_names_the_secret_type(self):
        body = google_error(401, "UNAUTHENTICATED", "Request is missing required authentication credential.")
        self.assertIn("GCP access token", diagnose("vertex", 401, body))

    def test_a_proxy_that_cannot_mint_a_token_says_so(self):
        self.assertIn("service-account key", diagnose("vertex", 502, 'injection failed ("Vertex"): invalid_grant'))

    def test_an_unknown_error_passes_googles_message_through(self):
        body = google_error(409, "ABORTED", "Something new.")
        self.assertEqual(diagnose("studio", 409, body), "HTTP 409: Something new.")

    def test_success_and_silence(self):
        self.assertEqual(diagnose("studio", 200, "{}"), "works")
        self.assertIn("no answer", diagnose("vertex", 0, "Could not resolve host"))


if __name__ == "__main__":
    unittest.main()
