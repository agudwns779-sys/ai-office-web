import functools, threading, json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
class Q(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv = ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Q, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base=f"http://127.0.0.1:{srv.server_address[1]}/office.html"
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={"width":1440,"height":1000})
    pg.goto(base, wait_until="load"); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('.floor[data-floor=\"2\"]').click()"); pg.wait_for_timeout(1200)
    print(json.dumps(pg.evaluate("""()=>{
      const out=[];
      document.querySelectorAll('#roomScn .char .badge .tk').forEach(tk=>{
        const tb=tk.querySelector('.tb'), i=tk.querySelector('.tb i');
        out.push({agent: tk.getAttribute('data-tok'), tb: tb?Math.round(tb.getBoundingClientRect().width):null,
          fill: i?Math.round(i.getBoundingClientRect().width):null});
      });
      return out;
    }"""), ensure_ascii=False))
    b.close()
srv.shutdown()
