import base64
import json
import os
import subprocess
import time
import urllib.request
from pathlib import Path

OUT = Path("ui-shots")
OUT.mkdir(exist_ok=True)
PW = os.environ["ADMIN_PREVIEW_PW"]

driver_bin = subprocess.check_output(["bash", "-lc", "command -v chromedriver || find /usr/local/share -name chromedriver -type f | head -1"], text=True).strip()
proc = subprocess.Popen([driver_bin, "--port=9515"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

for _ in range(30):
    try:
        urllib.request.urlopen("http://127.0.0.1:9515/status", timeout=1)
        break
    except Exception:
        time.sleep(0.3)

BASE = "http://127.0.0.1:9515"

def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=30) as resp:
        out = json.loads(resp.read().decode())
        if isinstance(out, dict) and isinstance(out.get("value"), dict) and "error" in out["value"]:
            raise RuntimeError(out["value"])
        return out.get("value")

class Browser:
    def __init__(self, w=1440, h=1000):
        caps = {"capabilities": {"alwaysMatch": {"browserName": "chrome", "goog:chromeOptions": {
            "binary": "/usr/bin/google-chrome",
            "args": ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--hide-scrollbars", "--lang=zh-CN", f"--window-size={w},{h}"],
        }}}}
        self.sid = req("POST", "/session", caps)["sessionId"]

    def path(self, p):
        return f"/session/{self.sid}{p}"

    def goto(self, url):
        req("POST", self.path("/url"), {"url": url})

    def script(self, code, args=None):
        return req("POST", self.path("/execute/sync"), {"script": code, "args": args or []})

    def find(self, css):
        return req("POST", self.path("/element"), {"using": "css selector", "value": css})

    def find_all(self, css):
        return req("POST", self.path("/elements"), {"using": "css selector", "value": css})

    def el_path(self, el, sub):
        return self.path("/element/" + el["element-6066-11e4-a52e-4f735466cecf"] + sub)

    def click(self, el):
        req("POST", self.el_path(el, "/click"), {})

    def type(self, el, text):
        req("POST", self.el_path(el, "/value"), {"text": text})

    def wait_for(self, css, timeout=10):
        end = time.time() + timeout
        while time.time() < end:
            try:
                els = self.find_all(css)
                if els:
                    return els[0]
            except Exception:
                pass
            time.sleep(0.2)
        raise TimeoutError(css)

    def shot(self, name, full=True):
        time.sleep(0.6)
        try:
            req("POST", self.path("/execute/sync"), {"script": "return document.fonts.ready.then(()=>true)", "args": []})
        except Exception:
            pass
        w = req("GET", self.path("/window/rect"))["width"]
        if full:
            h = req("POST", self.path("/execute/sync"), {"script": "return Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)", "args": []})
            req("POST", self.path("/window/rect"), {"width": w, "height": min(max(int(h), 900), 3800)})
            time.sleep(0.3)
        b64 = req("GET", self.path("/screenshot"))
        (OUT / f"{name}.png").write_bytes(base64.b64decode(b64))

    def close(self):
        try:
            req("DELETE", self.path(""))
        except Exception:
            pass

try:
    pub = Browser(1440, 1000)
    pub.goto("http://127.0.0.1:5500/")
    pub.wait_for(".hero-title")
    pub.type(pub.find(".link-input-shell input"), "https://github.com/sagehou/RegistryFlow/archive/refs/heads/main.tar.gz")
    pub.click(pub.find(".link-panel button[type='submit']"))
    pub.shot("public-home-light")

    pub.script("localStorage.setItem('theme', 'dark')")
    pub.goto("http://127.0.0.1:5500/")
    pub.wait_for(".hero-title")
    pub.type(pub.find(".link-input-shell input"), "https://github.com/sagehou/RegistryFlow/archive/refs/heads/main.tar.gz")
    pub.click(pub.find(".link-panel button[type='submit']"))
    pub.shot("public-home-dark")

    pub.goto("http://127.0.0.1:5500/images")
    pub.wait_for(".page-heading")
    pub.shot("public-images")
    pub.goto("http://127.0.0.1:5500/search")
    pub.wait_for(".link-input-row input")
    pub.type(pub.find(".link-input-row input"), "nginx")
    pub.click(pub.find(".link-input-row .btn-primary"))
    try:
        end = time.time() + 20
        while time.time() < end:
            if pub.find_all(".repo-row-btn"):
                break
            time.sleep(0.5)
        items = pub.find_all(".repo-row-btn")
        if items:
            pub.click(items[0])
            time.sleep(4)
            pub.shot("public-search")
    except Exception as e:
        print("search preview skipped:", e)
    pub.close()

    mob = Browser(390, 844)
    mob.goto("http://127.0.0.1:5500/")
    mob.wait_for(".hero-title")
    mob.shot("public-home-mobile")
    mob.close()

    admin = Browser(1440, 960)
    admin.goto("http://127.0.0.1:5501/")
    admin.wait_for(".login-card")
    admin.shot("admin-login", full=False)
    admin.type(admin.find(".pass-field input"), PW)
    admin.click(admin.find(".login-card button[type='submit']"))
    admin.wait_for(".stat-grid")
    admin.shot("admin-overview-light")

    for idx, name in [(1, "modules"), (2, "registries"), (3, "access"), (4, "config"), (5, "history"), (6, "settings")]:
        admin.click(admin.find_all(".sidebar .nav-btn")[idx])
        time.sleep(0.4)
        admin.shot(f"admin-{name}")

    admin.click(admin.find_all(".sidebar .nav-btn")[2])
    time.sleep(0.4)
    admin.click(admin.find_all(".clean-table tbody tr")[0])
    time.sleep(0.6)
    admin.shot("admin-reg-modal", full=False)

    admin.script("localStorage.setItem('theme', 'dark')")
    admin.goto("http://127.0.0.1:5501/")
    admin.wait_for(".stat-grid")
    end = time.time() + 3
    admin.script("document.querySelector('.topbar button[aria-label=\"切换主题\"]')?.click()")
    time.sleep(0.8)
    theme_val = admin.script("return document.documentElement.dataset.theme")
    print("admin theme after toggle:", theme_val)
    if theme_val != "dark":
        admin.script("localStorage.setItem('theme', 'dark'); location.reload()")
        admin.wait_for(".stat-grid")
        time.sleep(0.6)
    time.sleep(0.6)
    admin.shot("admin-overview-dark")

    madmin = Browser(390, 844)
    madmin.goto("http://127.0.0.1:5501/")
    madmin.wait_for(".login-card")
    madmin.type(madmin.find(".pass-field input"), PW)
    madmin.click(madmin.find(".login-card button[type='submit']"))
    madmin.wait_for(".stat-grid")
    madmin.shot("admin-mobile-overview")
    madmin.close()
finally:
    proc.terminate()
print("done")
