"""Installs a packed plugin in Dify and runs workflows against a real Looptake.

Usage: dify.py DIFY_API PACKAGE, with the environment of dify.sh. It needs only Python.
"""

import base64
import http.cookiejar
import json
import os
import sys
import time
import urllib.error
import urllib.request
import uuid
from itertools import pairwise
from pathlib import Path

url, package = sys.argv[1] + "/console/api", Path(sys.argv[2])
EMAIL, PASSWORD = "admin@example.com", "northfield-desk-1"
PROVIDER = "looptake/looptake/looptake"
KEY, API_URL = os.environ["LOOPTAKE_API_KEY"], os.environ["LOOPTAKE_API_URL"]
IMAGE_MODEL, VIDEO_MODEL = os.environ["LOOPTAKE_IMAGE_MODEL"], os.environ["LOOPTAKE_VIDEO_MODEL"]
cookies = http.cookiejar.CookieJar()
browser = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookies))


def send(method: str, path: str, body: bytes | None = None, content_type: str = "application/json", timeout: int = 120):
    """The status and the open answer."""
    headers = {"Content-Type": content_type}
    if csrf := next((cookie.value for cookie in cookies if cookie.name.endswith("csrf_token")), None):
        headers["X-CSRF-Token"] = csrf
    try:
        response = browser.open(urllib.request.Request(url + path, body, headers, method=method), timeout=timeout)
        return response.status, response
    except urllib.error.HTTPError as error:
        return error.code, error


def call(method: str, path: str, data: dict | None = None, **options) -> dict:
    body = options.pop("body", None) or (json.dumps(data).encode() if data is not None else None)
    status, response = send(method, path, body, **options)
    text = response.read().decode()
    assert status < 300, f"{method} {path}: {status} {text[:600]}"
    return json.loads(text) if text else {}


call("POST", "/setup", {"email": EMAIL, "name": "Sam", "password": PASSWORD})
call("POST", "/login", {"email": EMAIL, "password": base64.b64encode(PASSWORD.encode()).decode()})

edge = uuid.uuid4().hex
form = b"".join(
    (
        f'--{edge}\r\nContent-Disposition: form-data; name="pkg"; filename="{package.name}"\r\n\r\n'.encode(),
        package.read_bytes(),
        f"\r\n--{edge}--\r\n".encode(),
    )
)
uploaded = call(
    "POST", "/workspaces/current/plugin/upload/pkg", body=form, content_type=f"multipart/form-data; boundary={edge}"
)
installed = call(
    "POST", "/workspaces/current/plugin/install/pkg", {"plugin_unique_identifiers": [uploaded["unique_identifier"]]}
)
for _ in range(150):
    if installed.get("all_installed"):
        break
    task = call("GET", f"/workspaces/current/plugin/tasks/{installed['task_id']}")["task"]
    assert task["status"] != "failed", task
    if task["status"] == "success":
        break
    time.sleep(2)
print("ok: install", flush=True)

builtin = f"/workspaces/current/tool-provider/builtin/{PROVIDER}"


def credentials(name: str, key: str) -> bytes:
    return json.dumps({"type": "api-key", "name": name, "credentials": {"api_key": key, "api_url": API_URL}}).encode()


status, answer = send("POST", f"{builtin}/add", credentials("Wrong", "lt_live_no"))
assert status == 400 and "key is not valid" in answer.read().decode()
call("POST", f"{builtin}/add", body=credentials("Test server", KEY))
tools = {tool["name"]: tool for tool in call("GET", f"{builtin}/tools")}
assert len(tools) == 7, list(tools)
print("ok: a wrong key is refused, a good one is saved, and the seven tools are there", flush=True)

query = "plugin_id=looptake/looptake&provider=looptake&action=generate_video&parameter=model&provider_type=tool"
options = call("GET", f"/workspaces/current/plugin/parameters/dynamic-options?{query}")["options"]
assert VIDEO_MODEL in [option["value"] for option in options], options
print("ok: the model list reads the server", flush=True)


def tool_node(name: str, tool: str, title: str, parameters: dict, settings: dict | None = None) -> dict:
    """A value is a constant, or a list with the node and the variable that gives it."""

    def typed(values: dict) -> dict:
        return {
            key: {
                "type": "variable" if isinstance(value, list) else "mixed" if isinstance(value, str) else "constant",
                "value": value,
            }
            for key, value in values.items()
        }

    return {
        "type": "tool",
        "id": name,
        "title": title,
        "provider_id": PROVIDER,
        "provider_type": "builtin",
        "provider_name": PROVIDER,
        "tool_name": tool,
        "tool_label": tools[tool]["label"]["en_US"],
        "tool_node_version": "2",
        "tool_configurations": {key: {"type": "constant", "value": value} for key, value in (settings or {}).items()},
        "tool_parameters": typed(parameters),
    }


def run_workflow(
    name: str, variables: list[str], inputs: dict, nodes: list[dict], outputs: dict[str, list[str]]
) -> dict:
    app = call(
        "POST",
        "/apps",
        {"name": name, "mode": "workflow", "icon_type": "emoji", "icon": "clapper", "icon_background": "#E4E4E7"},
    )
    fields = [
        {"variable": key, "label": key, "type": "paragraph", "required": True, "max_length": 2000, "options": []}
        for key in variables
    ]
    chain = [
        {"type": "start", "id": "start", "title": "Start", "variables": fields},
        *nodes,
        {
            "type": "end",
            "id": "end",
            "title": "Output",
            "outputs": [{"variable": key, "value_selector": source} for key, source in outputs.items()],
        },
    ]
    graph = {
        "nodes": [
            {
                "id": data["id"],
                "type": "custom",
                "position": {"x": 80 + 304 * i, "y": 280},
                "data": {k: v for k, v in data.items() if k != "id"},
            }
            for i, data in enumerate(chain)
        ],
        "edges": [
            {
                "id": f"{a['id']}-{b['id']}",
                "source": a["id"],
                "target": b["id"],
                "sourceHandle": "source",
                "targetHandle": "target",
                "type": "custom",
                "data": {"sourceType": a["type"], "targetType": b["type"], "isInIteration": False},
            }
            for a, b in pairwise(chain)
        ],
        "viewport": {"x": 0, "y": 0, "zoom": 1},
    }
    draft = f"/apps/{app['id']}/workflows/draft"
    call("POST", draft, {"graph": graph, "features": {}})
    status, events = send("POST", f"{draft}/run", json.dumps({"inputs": inputs, "files": []}).encode(), timeout=1200)
    assert status == 200, events.read().decode()
    print(f"    {name}: http://localhost:25000/app/{app['id']}/workflow", flush=True)
    for raw in events:
        if raw.startswith(b"data:") and (event := json.loads(raw[5:]))["event"] == "workflow_finished":
            return event["data"]
    raise AssertionError("The workflow did not finish.")


idea = "A cup of coffee on a wooden table by a window, morning light, photo"
result = run_workflow(
    "Product clip from one line",
    ["product"],
    {"product": idea},
    [
        tool_node(
            "picture",
            "generate_image",
            "Product picture",
            {"prompt": "{{#start.product#}}", "aspect_ratio": "1:1"},
            {"model": IMAGE_MODEL, "draft": True, "wait_seconds": 300},
        ),
        tool_node(
            "clip",
            "generate_video",
            "Clip from the picture",
            {"prompt": "A slow push in, the steam rises.", "first_frame": ["picture", "url"], "seconds": 3},
            {"model": VIDEO_MODEL, "sound": False, "draft": True, "wait_seconds": 540},
        ),
        tool_node(
            "again",
            "get_result",
            "Read it again",
            {"type": ["clip", "type"], "id": ["clip", "id"]},
            {"wait_seconds": 0},
        ),
    ],
    {
        "video_url": ["clip", "url"],
        "video": ["clip", "files"],
        "picture": ["picture", "files"],
        "status": ["again", "status"],
    },
)
assert result["status"] == "succeeded", result["error"]
outputs = result["outputs"]
assert outputs["status"] == "succeeded" and outputs["video_url"].startswith("http"), outputs
assert [outputs[name][0]["type"] for name in ("picture", "video")] == ["image", "video"], outputs
print("ok: a workflow makes a picture and a clip from it, with the files", flush=True)

result = run_workflow(
    "Apps",
    [],
    {},
    [
        tool_node("apps", "list_apps", "List apps", {}),
        tool_node(
            "app", "run_app", "Run an app", {"app": "headshot", "inputs": "{}"}, {"draft": True, "wait_seconds": 60}
        ),
    ],
    {"id": ["app", "id"]},
)
assert result["status"] == "failed" and "is required" in result["error"], result
assert KEY not in json.dumps(result)
print("ok: a refused app run stops the workflow with the reason", flush=True)
