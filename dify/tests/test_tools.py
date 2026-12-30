"""Tests of the plugin: `python -m unittest discover tests` in this folder.

A small server in this process stands in for Looptake. With LOOPTAKE_API_KEY, LOOPTAKE_API_URL and
LOOPTAKE_IMAGE_MODEL, one test also makes an image on a real one.
"""

import contextlib
import importlib
import json
import os
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

import yaml

ROOT = Path(__file__).parents[1]
sys.path.insert(0, str(ROOT))

from dify_plugin import DifyPluginEnv, Tool
from dify_plugin.core.plugin_registration import PluginRegistration
from dify_plugin.errors.tool import ToolProviderCredentialValidationError

from looptake_api.client import LooptakeError
from provider.looptake import LooptakeProvider


def tool_class(name: str) -> type[Tool]:
    module = importlib.import_module(f"tools.{name}")
    return next(
        value
        for value in vars(module).values()
        if isinstance(value, type) and issubclass(value, Tool) and value.__module__ == module.__name__
    )


def run_tool(name: str, credentials: dict, **parameters):
    """The variables, the JSON and the files of the tool."""
    variables, answer, files = {}, None, []
    for message in tool_class(name).from_credentials(credentials).invoke(parameters):
        if message.type.value == "variable":
            variables[message.message.variable_name] = message.message.variable_value
        elif message.type.value == "json":
            answer = message.message.json_object
        elif message.type.value == "blob":
            files.append((message.meta["filename"], message.meta["mime_type"], message.message.blob))
    return variables, answer, files


class FilesTest(unittest.TestCase):
    def test_the_yaml_files(self):
        provider = yaml.safe_load((ROOT / "provider/looptake.yaml").read_text())
        files = {str(path.relative_to(ROOT)) for path in (ROOT / "tools").glob("*.yaml")}
        self.assertEqual(set(provider["tools"]), files)
        for file in files:
            tool = yaml.safe_load((ROOT / file).read_text())
            self.assertEqual(tool["identity"]["name"], Path(file).stem)
            self.assertTrue((ROOT / tool["extra"]["python"]["source"]).is_file())

    def test_dify_loads_the_plugin(self):
        self.enterContext(contextlib.chdir(ROOT))
        PluginRegistration(DifyPluginEnv())


def lab_run(status: str, **item):
    return {"id": "r", "status": status, "items": [{"error": None, "outputs": [], **item}]}


class StandIn(unittest.TestCase):
    """Each test puts the answers of the API in a queue, and reads the requests."""

    @classmethod
    def setUpClass(cls):
        class Handler(BaseHTTPRequestHandler):
            def answer(self):
                body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
                cls.requests.append(
                    (f"{self.command} {self.path}", json.loads(body) if body else None, dict(self.headers))
                )
                status, data, headers = cls.answers.pop(0)
                payload = data if isinstance(data, bytes) else json.dumps(data).encode()
                self.send_response(status)
                for key, value in {"Content-Length": str(len(payload)), **headers}.items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(payload)

            do_GET = do_POST = answer

            def log_message(self, *_):
                pass

        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        cls.address = f"http://127.0.0.1:{cls.server.server_port}"
        cls.credentials = {"api_key": " lt_live_test ", "api_url": f"{cls.address}/api/v1/"}
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        type(self).requests, type(self).answers = [], []
        self.enterContext(mock.patch("time.sleep"))

    def tearDown(self):
        self.assertEqual(self.answers, [])

    def will(self, data, status=200, **headers):
        self.answers.append((status, data if isinstance(data, bytes) else {"success": status < 400, **data}, headers))

    def ok(self, data):
        self.will({"data": data})

    def run_tool(self, name, **parameters):
        return run_tool(name, self.credentials, **{"wait_seconds": 60, **parameters})

    def refused(self, name, **parameters) -> str:
        with self.assertRaises(LooptakeError) as caught:
            self.run_tool(name, **parameters)
        self.assertNotIn("lt_live_test", str(caught.exception))
        return str(caught.exception)

    def test_credentials(self):
        self.ok({"team": {}})
        LooptakeProvider().validate_credentials(self.credentials)
        self.assertEqual(self.requests[0][0], "GET /api/v1/me")
        self.assertEqual(self.requests[0][2]["Authorization"], "Bearer lt_live_test")
        self.will({"error": {"type": "unauthorized", "message": "x"}}, 401)
        self.will(b"<html>")
        for credentials, words in (
            (self.credentials, "key is not valid"),
            (self.credentials, "must end in /api/v1"),
            ({"api_key": ""}, "Enter an API key"),
            ({"api_key": "x", "api_url": "studio.example.com"}, "must start with"),
        ):
            with self.assertRaisesRegex(ToolProviderCredentialValidationError, words):
                LooptakeProvider().validate_credentials(credentials)

    def test_an_image(self):
        url = f"{self.address}/media/a.png?sign=1"
        self.ok(lab_run("queued"))
        self.ok(lab_run("running"))
        self.ok(lab_run("succeeded", outputs=[{"url": url, "kind": "image"}]))
        self.will(b"png")
        variables, answer, files = self.run_tool(
            "generate_image",
            model="lab/m",
            prompt=" A fox ",
            references="https://e.com/a.png,\nhttps://e.com/b.png",
            aspect_ratio="",
            count=2.0,
        )
        self.assertEqual(variables, {"id": "r", "type": "generation", "status": "succeeded", "url": url})
        self.assertEqual(answer["files"], [{"url": url, "kind": "image"}])
        self.assertEqual(files, [("looptake-r-1.png", "image/png", b"png")])
        path, body, headers = self.requests[0]
        self.assertEqual(path, "POST /api/v1/lab/runs")
        self.assertEqual(
            body,
            {
                "kind": "image",
                "models": ["lab/m"],
                "prompt": "A fox",
                "references": ["https://e.com/a.png", "https://e.com/b.png"],
                "count": 2,
                "draft": False,
            },
        )
        self.assertTrue(headers["Idempotency-Key"])
        self.assertNotIn("Authorization", self.requests[3][2])

    def test_a_video_and_a_failure(self):
        self.ok(lab_run("failed", error="The model refused the picture."))
        error = self.refused(
            "generate_video", model="lab/v", prompt="Waves", first_frame="https://e.com/a.png", seconds=4, sound=False
        )
        self.assertEqual(error, "The generation r failed: The model refused the picture.")
        self.assertEqual(
            self.requests[0][1],
            {
                "kind": "video",
                "models": ["lab/v"],
                "prompt": "Waves",
                "firstFrame": "https://e.com/a.png",
                "seconds": 4,
                "audio": False,
                "draft": False,
            },
        )

    def test_no_wait_and_a_late_result(self):
        self.ok(lab_run("queued"))
        variables, _, files = self.run_tool("generate_speech", model="lab/s", text="Hello", wait_seconds=0)
        self.assertEqual((variables["status"], variables["url"], files), ("queued", "", []))
        self.ok(lab_run("running"))
        with mock.patch("looptake_api.jobs.time", mock.Mock(monotonic=mock.Mock(side_effect=[0, 61]))):
            self.assertIn("not ready after 60 seconds", self.refused("generate_speech", model="lab/s", text="Hello"))

    def test_a_busy_server_gets_the_same_key_again(self):
        self.will({"error": {"message": "Too many requests."}}, 429, **{"Retry-After": "2"})
        self.will(b"<html>", 502)
        self.ok(lab_run("queued"))
        self.run_tool("generate_speech", model="lab/s", text="Hello", wait_seconds=0)
        self.assertEqual(len({headers["Idempotency-Key"] for _, _, headers in self.requests}), 1)
        self.will({"error": {"message": "Too many requests."}}, 429, **{"Retry-After": "900"})
        self.assertEqual(self.refused("generate_speech", model="lab/s", text="Hello"), "Too many requests.")

    def test_a_production(self):
        stages = [{"stage": "brief", "status": "done"}, {"stage": "script", "status": "approval"}]
        self.ok({"id": "p", "status": "approval", "stages": stages})
        idea = "A long idea " * 10
        variables, answer, _ = self.run_tool("make_production", template="trailer", idea=idea, seconds=20)
        self.assertEqual((variables["status"], answer["stage"]), ("approval", "script"))
        self.assertEqual(self.requests[0][1]["title"], idea[:80].strip())
        self.assertEqual(self.requests[0][1]["gates"], {"script": "auto", "storyboard": "auto"})
        self.ok({"id": "p", "status": "done", "stages": []})
        self.ok({"videoUrl": f"{self.address}/p.mp4", "posterUrl": None, "srtUrl": f"{self.address}/p.srt"})
        self.will(b"mp4")
        _, answer, files = self.run_tool("get_result", type="production", id=" p ")
        self.assertEqual([file["kind"] for file in answer["files"]], ["video", "subtitles"])
        self.assertEqual(files, [("looptake-p-1.mp4", "video/mp4", b"mp4")])
        self.ok(
            {"id": "p", "status": "failed", "stages": [{"stage": "cast", "status": "failed", "error": "No model."}]}
        )
        self.assertIn("No model.", self.refused("get_result", type="production", id="p"))
        self.assertIn("Type must be one of", self.refused("get_result", type="post", id="p"))

    def test_apps(self):
        app = {"id": "dub", "name": "Dub", "summary": "s", "output": "video", "inputs": [], "steps": []}
        self.ok([app])
        self.assertEqual(run_tool("list_apps", self.credentials)[1]["apps"][0]["id"], "dub")
        steps = [{"number": 1, "from": [], "runId": "r1"}, {"number": 2, "from": [1], "runId": "r2"}]
        self.ok({"id": "c", "status": "succeeded", "error": None, "steps": steps})
        self.ok(lab_run("succeeded", outputs=[{"url": f"{self.address}/gone.mp4", "kind": "video"}]))
        self.will(b"", 404)
        variables, answer, files = self.run_tool(
            "run_app", app="dub", inputs='{"clip": "https://e.com/a.mp4"}', seconds=6
        )
        self.assertEqual((variables["type"], len(answer["files"]), files), ("app_run", 1, []))
        self.assertEqual(self.requests[1][1], {"inputs": {"clip": "https://e.com/a.mp4"}, "seconds": 6, "draft": False})
        self.assertEqual(self.requests[2][0], "GET /api/v1/lab/runs/r2")
        self.assertIn("JSON object", self.refused("run_app", app="dub", inputs="[1]"))

    def test_the_models_of_the_server(self):
        self.ok({"models": [{"id": "lab/v", "name": "V"}]})
        options = tool_class("generate_video").from_credentials(self.credentials)._fetch_parameter_options("model")
        self.assertEqual([(option.value, option.label.en_us) for option in options], [("lab/v", "V")])
        self.assertEqual(self.requests[0][0], "GET /api/v1/models?kind=video&available=true")


@unittest.skipUnless(os.environ.get("LOOPTAKE_API_KEY"), "LOOPTAKE_API_KEY is not set")
class RealTest(unittest.TestCase):
    def test_an_image(self):
        credentials = {"api_key": os.environ["LOOPTAKE_API_KEY"], "api_url": os.environ["LOOPTAKE_API_URL"]}
        variables, _, files = run_tool(
            "generate_image",
            credentials,
            model=os.environ["LOOPTAKE_IMAGE_MODEL"],
            prompt="A red apple, photo",
            aspect_ratio="1:1",
            draft=True,
            wait_seconds=300,
        )
        self.assertEqual(variables["status"], "succeeded")
        self.assertTrue(files[0][1].startswith("image/") and len(files[0][2]) > 10_000)


if __name__ == "__main__":
    unittest.main()
