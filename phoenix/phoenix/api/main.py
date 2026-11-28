"""Serve the Phoenix dashboard and its JSON API."""
import argparse
import json
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from phoenix.simulation.factory import DEMO, plan

PACKAGE_DIR = Path(__file__).resolve().parents[1]
WEB = PACKAGE_DIR / "frontend"
if not WEB.is_dir():
    WEB = PACKAGE_DIR.parent / "frontend"
ASSETS = {
    "/": ("index.html", "text/html; charset=utf-8"),
    "/app.js": ("app.js", "text/javascript; charset=utf-8"),
    "/styles.css": ("styles.css", "text/css; charset=utf-8"),
    "/mark.svg": ("mark.svg", "image/svg+xml"),
    "/manrope.woff2": ("manrope.woff2", "font/woff2"),
    "/manrope-cyrillic.woff2": ("manrope-cyrillic.woff2", "font/woff2"),
}


class Handler(BaseHTTPRequestHandler):
    def send_content(self, status, body, content_type):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def send_json(self, status, data):
        self.send_content(status, json.dumps(data, ensure_ascii=False, allow_nan=False).encode(),
                          "application/json; charset=utf-8")

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/api/demo":
            self.send_json(HTTPStatus.OK, plan(DEMO))
        elif path == "/api/demo-scenario":
            self.send_json(HTTPStatus.OK, DEMO)
        elif path == "/api/health":
            self.send_json(HTTPStatus.OK, {"status": "ok"})
        elif path in ASSETS:
            filename, mime = ASSETS[path]
            try:
                body = (WEB / filename).read_bytes()
            except FileNotFoundError:
                self.send_json(HTTPStatus.NOT_FOUND, {"error": "Файл не найден."})
                return
            self.send_content(HTTPStatus.OK, body, mime)
        else:
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Страница не найдена."})

    do_HEAD = do_GET

    def do_POST(self):
        path = urlsplit(self.path).path
        if path not in ("/api/baseline", "/api/optimize"):
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "Маршрут не найден."})
            return
        if self.headers.get_content_type() != "application/json":
            self.send_json(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, {"error": "Требуется application/json."})
            return
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= 32_768:
                raise ValueError("Недопустимый размер запроса.")
            try:
                data = json.loads(self.rfile.read(length))
            except (UnicodeError, json.JSONDecodeError, RecursionError) as error:
                raise ValueError("Некорректный JSON.") from error
            result = plan(data, include_optimized=path == "/api/optimize")
        except ValueError as error:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": str(error)})
            return
        self.send_json(HTTPStatus.OK, result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer((args.host, args.port), Handler) as server:
        print(f"Phoenix · http://{args.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
