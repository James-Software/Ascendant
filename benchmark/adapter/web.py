"""In-container web client for the open agent arm.

Reads a page as text with numbered links and forms, or submits a form (urlencoded or multipart).
Logs in with the trial vault internally; credentials are never returned to the model.
Only hosts listed in /workspace/SITES.md are reachable.
"""

import json
import mimetypes
import os
import re
import sys
import uuid
from html.parser import HTMLParser
from http.client import HTTPConnection
from pathlib import Path
from urllib.parse import urlencode, urljoin, urlsplit

WS = Path("/workspace")


class Reader(HTMLParser):
    def __init__(self):
        super().__init__()
        self.out = []
        self.hidden = 0
        self.forms = []
        self.form = None
        self.link = None
        self.select = None
        self.option = None
        self.label = ""
        self.textarea = None

    def handle_starttag(self, tag, attrs):
        a = {k: (v or "") for k, v in attrs}
        if tag in ("style", "script", "head"):
            self.hidden += 1
        elif tag == "form":
            self.form = {"action": a.get("action", ""), "method": a.get("method", "get").lower(),
                         "enctype": a.get("enctype", ""), "fields": []}
            self.forms.append(self.form)
            self.out.append(f"\n[FORM {len(self.forms)}: {self.form['method'].upper()} {self.form['action']}]")
        elif tag == "a" and a.get("href"):
            self.link = {"href": a["href"], "text": ""}
        elif tag == "input" and self.form is not None:
            t = a.get("type", "text")
            f = {"name": a.get("name", ""), "type": t, "value": a.get("value", "")}
            if t in ("checkbox", "radio"):
                f["checked"] = "checked" in a
            if t == "submit" and not a.get("name"):
                return
            self.form["fields"].append(f)
            if t != "hidden":
                extra = " checked" if f.get("checked") else ""
                self.out.append(f"  <input {t} name={f['name']!r} value={f['value']!r}{extra}>")
        elif tag == "select" and self.form is not None:
            self.select = {"name": a.get("name", ""), "type": "select", "options": []}
            self.form["fields"].append(self.select)
        elif tag == "option" and self.select is not None:
            self.option = {"value": a.get("value"), "text": "", "selected": "selected" in a}
        elif tag == "textarea" and self.form is not None:
            self.textarea = {"name": a.get("name", ""), "type": "textarea", "value": ""}
            self.form["fields"].append(self.textarea)
        elif tag == "button" and self.form is not None:
            self.out.append(f"  <button name={a.get('name', '')!r} value={a.get('value', '')!r}>")
            if a.get("name"):
                self.form["fields"].append({"name": a["name"], "type": "button", "value": a.get("value", "")})
        elif tag in ("p", "div", "li", "tr", "h1", "h2", "h3", "h4", "br", "section", "table", "label"):
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in ("style", "script", "head"):
            self.hidden = max(0, self.hidden - 1)
        elif tag == "form" and self.form is not None:
            self.out.append("[/FORM]\n")
            self.form = None
        elif tag == "a" and self.link is not None:
            self.out.append(f"[{self.link['text'].strip()}]({self.link['href']})")
            self.link = None
        elif tag == "option" and self.option is not None:
            o = self.option
            if o["value"] is None:
                o["value"] = o["text"].strip()
            self.select["options"].append(o)
            self.option = None
        elif tag == "select" and self.select is not None:
            opts = ", ".join(f"{o['value']!r}={o['text'].strip()!r}{' (selected)' if o['selected'] else ''}" for o in self.select["options"])
            self.out.append(f"  <select name={self.select['name']!r} options: {opts}>")
            self.select = None
        elif tag == "textarea" and self.textarea is not None:
            self.out.append(f"  <textarea name={self.textarea['name']!r}>")
            self.textarea = None

    def handle_data(self, data):
        if self.hidden:
            return
        if self.option is not None:
            self.option["text"] += data
            return
        if self.textarea is not None:
            self.textarea["value"] += data
            return
        if self.link is not None:
            self.link["text"] += data
            return
        if data.strip():
            self.out.append(data.strip())


def allowed_hosts():
    return re.findall(r"\|\s*http://([a-z0-9-]+\.example)/\s*\|", (WS / "SITES.md").read_text())


def multipart(fields, files):
    boundary = uuid.uuid4().hex
    parts = []
    for k, v in fields:
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    for k, path in files:
        p = Path(path)
        data = p.read_bytes()
        ctype = mimetypes.guess_type(p.name)[0] or "application/octet-stream"
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"; filename=\"{p.name}\"\r\nContent-Type: {ctype}\r\n\r\n".encode() + data + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


def accounts_for(host):
    vault = json.loads((WS / "vault.json").read_text())["sites"]
    out = {}
    for key, c in vault.items():
        if not isinstance(c, dict):
            continue
        h = urlsplit(c.get("url", "")).netloc or f"{key}.example"
        if h == host:
            out[key] = c
    return vault, out


def browse(url, fields=None, multipart_form=False, account=None):
    host = urlsplit(url).netloc
    if host not in allowed_hosts():
        return {"error": f"{host} is not in SITES.md"}
    vault, accounts = accounts_for(host)
    if account and account not in accounts:
        return {"error": f"no account {account!r} for {host}; available: {sorted(accounts)}"}
    key = account or (sorted(accounts)[0] if accounts else None)
    creds = accounts.get(key) if key else None
    cookie_path = Path("/tmp") / f"open-{host}-{key or 'anon'}.cookie"
    cookie = cookie_path.read_text() if cookie_path.exists() else ""

    def request(target, data=None, files=None, is_multipart=False):
        nonlocal cookie
        parsed = urlsplit(target)
        if parsed.netloc != host:
            return target, None, f"redirect left {host}"
        path = (parsed.path or "/") + (f"?{parsed.query}" if parsed.query else "")
        conn = HTTPConnection(host, timeout=20)
        headers = {"Cookie": cookie}
        body = None
        if data is not None:
            if is_multipart or files:
                body, headers["Content-Type"] = multipart(data, files or [])
            else:
                body = urlencode(data)
                headers["Content-Type"] = "application/x-www-form-urlencoded"
        conn.request("GET" if data is None else "POST", path, body, headers)
        r = conn.getresponse()
        html = r.read(800_000).decode(errors="replace")
        conn.close()
        if r.getheader("Set-Cookie"):
            cookie = r.getheader("Set-Cookie").split(";")[0]
            cookie_path.write_text(cookie)
        if r.status in (301, 302, 303, 307):
            return urljoin(target, r.getheader("Location")), None, None
        return target, html, None if r.status < 400 else f"HTTP {r.status}"

    if not cookie and creds and creds.get("username"):
        request(f"http://{host}/login", [("username", creds["username"]), ("password", creds["password"]), ("next", "/")])

    data, files = None, []
    if fields is not None:
        data = []
        for k, v in fields:
            if isinstance(v, str) and v.startswith("@/workspace/"):
                files.append((k, v[1:]))
            else:
                data.append((k, str(v)))
    for _ in range(5):
        url, html, err = request(url, data, files, multipart_form)
        data, files = None, []
        if html is not None:
            page = Reader()
            page.feed(html)
            text = re.sub(r"\n\s*\n+", "\n", " ".join(page.out)).strip()
            for secret in [c.get("password") for c in vault.values() if isinstance(c, dict)]:
                if secret:
                    text = text.replace(secret, "[redacted]")
            res = {"url": url, "status": err or "ok", "page": text[:24_000]}
            if len(accounts) > 1:
                res["signed_in_as_account"] = key
                res["other_accounts"] = sorted(a for a in accounts if a != key)
            return res
    return {"error": "redirect limit"}


if __name__ == "__main__":
    req = json.loads(os.environ["WEB_REQ"])
    if req.get("op") == "accounts":
        vault = json.loads((WS / "vault.json").read_text())
        rows = []
        for key, c in vault.get("sites", {}).items():
            if isinstance(c, dict):
                rows.append({"account": key, "site": urlsplit(c.get("url", "")).netloc or f"{key}.example", "username": c.get("username")})
        print(json.dumps({"accounts": rows, "api_tokens_for": sorted(vault.get("api", {}))}))
    elif req.get("op") == "list":
        root = Path(req.get("path") or "/workspace")
        print(json.dumps({"files": sorted(str(p) for p in root.rglob("*") if p.is_file() and p.name != "vault.json")[:200]}))
    elif req.get("op") == "read":
        p = Path(req["path"])
        if p.name == "vault.json" or not str(p.resolve()).startswith("/workspace"):
            print(json.dumps({"error": "not readable"}))
        else:
            print(json.dumps({"text": p.read_text(errors="replace")[:20_000]}))
    else:
        print(json.dumps(browse(req["url"], req.get("fields"), req.get("multipart", False), req.get("account"))))
