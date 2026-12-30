"""Runs the tool against a stand-in for the Looptake API. `python -m unittest discover tests` in open-webui/."""

import json
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import ClassVar

sys.path.insert(0, str(Path(__file__).parent.parent))

from looptake import Tools

RUN = {"id": "run-1", "status": "queued", "items": [{"model": "lab/image", "outputs": [], "error": None}]}
DONE = {"kind": "image", "url": "https://cdn.example.com/a.png"}


class Api(BaseHTTPRequestHandler):
    calls: ClassVar[list[tuple[str, str, dict]]] = []
    failed = False

    def answer(self, status: int, body: dict) -> None:
        self.send_response(status)
        self.end_headers()
        self.wfile.write(json.dumps(body).encode())

    def handle_call(self) -> None:
        size = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(size) or "{}")
        self.calls.append((self.command, self.path, body))
        if self.headers["Authorization"] != "Bearer lt_live_ok":
            return self.answer(401, {"success": False, "error": {"message": "Authentication failed."}})
        if self.path == "/api/v1/providers":
            return self.answer(200, {"data": {"defaults": [{"role": "image", "model": "lab/image"}]}})
        if self.command == "POST":
            return self.answer(202, {"data": RUN})
        item = {**RUN["items"][0], **({"error": "the model refused"} if self.failed else {"outputs": [DONE]})}
        self.answer(200, {"data": {**RUN, "status": "failed" if self.failed else "succeeded", "items": [item]}})

    do_GET = do_POST = handle_call

    def log_message(self, *_: object) -> None:
        pass


class ToolTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        Api.calls, Api.failed = [], False
        self.server = HTTPServer(("127.0.0.1", 0), Api)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.tools = Tools()
        self.tools.valves = Tools.Valves(
            api_url=f"http://127.0.0.1:{self.server.server_port}/api/v1/", api_key="lt_live_ok"
        )

    def tearDown(self) -> None:
        self.server.shutdown()
        self.server.server_close()

    async def test_shows_the_image_and_tells_the_model_its_url(self) -> None:
        events: list[dict] = []

        async def emit(event: dict) -> None:
            events.append(event["data"])

        page, context = await self.tools.generate_image('a "mug" <b>', "9:16", 2, __event_emitter__=emit)
        self.assertEqual(page.headers["content-disposition"], "inline")
        self.assertIn('src="https://cdn.example.com/a.png"', page.body.decode())
        self.assertNotIn("<b>", page.body.decode())
        self.assertEqual(context["shown_to_the_user"], [DONE])
        self.assertTrue(events[-1]["done"])
        sent = next(body for method, _, body in Api.calls if method == "POST")
        self.assertEqual((sent["kind"], sent["models"], sent["count"]), ("image", ["lab/image"], 2))

    async def test_a_failed_job_gives_the_reason(self) -> None:
        Api.failed = True
        self.assertIn("the model refused", await self.tools.generate_image("a mug"))

    async def test_a_key_problem_gives_the_next_step(self) -> None:
        own = {"valves": Tools.UserValves(api_key="lt_live_wrong")}
        self.assertIn("key is not valid", await self.tools.generate_speech("hi", __user__=own))
        self.tools.valves.api_key = ""
        self.assertIn("Set a Looptake API key", await self.tools.generate_speech("hi"))


if __name__ == "__main__":
    unittest.main()
