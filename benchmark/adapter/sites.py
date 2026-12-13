"""In-container HTML transport for the pinned, server-rendered trial sites."""

import json
import re
import sys
from html.parser import HTMLParser
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlsplit


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.text = []
        self.controls = []
        self.hidden = False
        self.form = None
        self.control = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("style", "script"):
            self.hidden = True
        if tag == "form" and a.get("method", "get").lower() == "post":
            self.form = a.get("action")
        if tag == "a" and a.get("href"):
            self.control = {"href": a["href"], "label": ""}
        if tag == "button" and self.form:
            self.control = {"submit": self.form, "label": ""}

    def handle_endtag(self, tag):
        if tag in ("style", "script"):
            self.hidden = False
        if tag == "form":
            self.form = None
        if tag in ("button", "a") and self.control:
            self.controls.append(self.control)
            self.control = None

    def handle_data(self, data):
        if not self.hidden and data.strip():
            self.text.append(data.strip())
            if self.control:
                self.control["label"] += data.strip()


def browse(url, fields):
    host = urlsplit(url).netloc
    sites = Path("SITES.md").read_text()
    if host not in re.findall(r"\|\s*http://([a-z0-9-]+\.example)/\s*\|", sites):
        raise ValueError("outside trial directory")
    vault = json.loads(Path("vault.json").read_text())["sites"]
    credentials = vault.get(host.split(".")[0])
    cookie_path = Path("/tmp") / f"ascendant-{host}.cookie"
    cookie = cookie_path.read_text() if cookie_path.exists() else ""

    def request(target, data=None):
        nonlocal cookie
        parsed = urlsplit(target)
        if parsed.scheme != "http" or parsed.netloc != host:
            raise ValueError("outside trial site")
        path = parsed.path or "/"
        if parsed.query:
            path += "?" + parsed.query
        conn = HTTPConnection(host, timeout=10)
        headers = {"Cookie": cookie}
        if data is not None:
            headers["Content-Type"] = "application/x-www-form-urlencoded"
        conn.request("GET" if data is None else "POST", path, None if data is None else urlencode(data), headers)
        response = conn.getresponse()
        html = response.read(500_000).decode()
        conn.close()
        if response.getheader("Set-Cookie"):
            cookie = response.getheader("Set-Cookie").split(";")[0]
            cookie_path.write_text(cookie)
        if response.status == 303:
            return urljoin(target, response.getheader("Location")), None
        if response.status != 200:
            raise RuntimeError("site request failed")
        return target, html

    if not cookie and credentials:
        _, body = request(f"http://{host}/login", {
            "username": credentials["username"], "password": credentials["password"], "next": "/",
        })
        if body is not None or not cookie:
            raise RuntimeError("trial login failed")
    for _ in range(4):
        url, html = request(url, fields)
        fields = None
        if html is not None:
            page = Page()
            page.feed(html)
            return {"url": url, "text": page.text, "controls": page.controls}
    raise RuntimeError("redirect limit exceeded")


if __name__ == "__main__":
    print(json.dumps(browse(**json.load(sys.stdin))))
