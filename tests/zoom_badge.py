import functools, threading, sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
class Q(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv = ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Q, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base=f"http://127.0.0.1:{srv.server_address[1]}/office.html"
floor=sys.argv[1]; tag=sys.argv[2]
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={"width":1440,"height":1000}, device_scale_factor=3)
    pg.goto(base, wait_until="load"); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('.floor[data-floor=\"%s\"]').click()" % floor)
    pg.wait_for_timeout(1200)
    for i,el in enumerate(pg.query_selector_all('#roomScn .char .badge')):
        el.screenshot(path=f"/workspace/downloads/ai-office-web/{tag}-badge{i}.png")
    b.close()
srv.shutdown()
print("ok")
