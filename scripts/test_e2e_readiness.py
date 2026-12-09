"""Exercise the DOT-17 readiness client against only test-owned loopback endpoints."""
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread
import unittest
from unittest.mock import Mock

from run_e2e import wait_http


@contextmanager
def endpoint(status=200, location=None):
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.headers.get("X-Dot17-Control"))
            self.send_response(status)
            if location is not None:
                self.send_header("Location", location)
            self.end_headers()
            self.wfile.write(b"ready")

        def log_message(self, format, *args):
            pass

    with HTTPServer(("127.0.0.1", 0), Handler) as server:
        worker = Thread(target=server.serve_forever, kwargs={"poll_interval": 0.05})
        worker.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}/probe", requests
        finally:
            server.shutdown()
            worker.join()


class ReadinessTests(unittest.TestCase):
    def test_successful_probe_accepts_expected_body_and_passes_marker(self):
        with endpoint() as (url, requests):
            wait_http(Mock(poll=Mock(return_value=None)), url, b"ready", "test-marker")
            self.assertEqual(requests, ["test-marker"])

    def test_redirect_aborts_without_contacting_target(self):
        with endpoint() as (target, target_requests):
            for status in (301, 302, 303, 307, 308):
                with self.subTest(status=status), endpoint(status, target) as (url, requests):
                    with self.assertRaisesRegex(RuntimeError, "rejected an HTTP redirect"):
                        wait_http(Mock(poll=Mock(return_value=None)), url, b"ready", "test-marker")
                    self.assertEqual(requests, ["test-marker"])
                    self.assertEqual(target_requests, [])


if __name__ == "__main__":
    unittest.main()
