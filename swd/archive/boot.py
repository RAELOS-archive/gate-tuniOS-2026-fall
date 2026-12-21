"""Start Study Core inside the browser (ARCHIVE-01, port of the reference engine's boot script).

Run by archive/bridge.js with Pyodide after the app code, the private data files and the database
have been written to the in-memory file system. ``ARCHIVE_ENV_JSON`` is set by the bridge.
Defines ``handle_request`` that the bridge calls for every /api/v1/... request.
"""

import json
import os
import sys
import types

os.environ.update(json.loads(ARCHIVE_ENV_JSON))  # noqa: F821  (set by bridge.js)
sys.path.insert(0, "/srv")

# WebAssembly has no threads: run FastAPI's sync endpoints directly on the event loop.
import anyio.to_thread  # noqa: E402


async def _run_sync(func, *args, abandon_on_cancel=False, cancellable=None, limiter=None):
    return func(*args)


anyio.to_thread.run_sync = _run_sync


# cryptography only signs phone push messages, which the archive refuses. A stub keeps the
# download small; calling it explains why it is missing.
class _Unavailable(types.ModuleType):
    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)

        def unavailable(*_args, **_kwargs):
            raise RuntimeError("存档里没有手机推送")
        return unavailable


for _name in ("cryptography", "cryptography.hazmat", "cryptography.hazmat.primitives",
              "cryptography.hazmat.primitives.asymmetric", "cryptography.hazmat.primitives.asymmetric.ec",
              "cryptography.hazmat.primitives.asymmetric.utils", "cryptography.hazmat.primitives.ciphers",
              "cryptography.hazmat.primitives.ciphers.aead", "cryptography.hazmat.primitives.hashes",
              "cryptography.hazmat.primitives.serialization"):
    _module = _Unavailable(_name)
    _module.__path__ = []
    sys.modules[_name] = _module

import app.main as _main  # noqa: E402

_lifespan = _main.app.router.lifespan_context(_main.app)
await _lifespan.__aenter__()  # noqa: F704  (top-level await under runPythonAsync)


async def handle_request(method, path, headers_json, body):
    """One HTTP request through the ASGI app; returns (status, headers JSON, body bytes)."""
    import asyncio

    raw = (body or "").encode("utf-8")
    sent = False

    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type": "http.request", "body": raw, "more_body": False}
        await asyncio.sleep(3600)
        return {"type": "http.disconnect"}

    messages = []

    async def send(message):
        messages.append(message)

    route, _, query = path.partition("?")
    headers = [(key.lower().encode("latin-1"), str(value).encode("latin-1"))
               for key, value in json.loads(headers_json or "{}").items()]
    headers.append((b"host", b"archive.local"))
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method,
             "path": route, "raw_path": route.encode("utf-8"), "query_string": query.encode("utf-8"),
             "root_path": "", "headers": headers, "client": ("127.0.0.1", 1),
             "server": ("archive.local", 80), "scheme": "http"}
    await _main.app(scope, receive, send)
    start = next(m for m in messages if m["type"] == "http.response.start")
    payload = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
    out_headers = [[k.decode("latin-1"), v.decode("latin-1")] for k, v in start.get("headers", [])
                   if k.lower() not in (b"content-length", b"content-encoding")]
    return start["status"], json.dumps(out_headers), payload
