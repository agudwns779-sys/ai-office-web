import sys, functools, threading, json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parents[1]
class Q(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
srv = ThreadingHTTPServer(("127.0.0.1",0), functools.partial(Q, directory=str(ROOT)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
base=f"http://127.0.0.1:{srv.server_address[1]}/office.html"
floor=sys.argv[1]; agent=sys.argv[2]; W=int(sys.argv[3]) if len(sys.argv)>3 else 1440
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={"width":W,"height":900})
    pg.goto(base, wait_until="load"); pg.wait_for_timeout(1500)
    pg.evaluate("document.querySelector('.floor[data-floor=\"%s\"]').click()" % floor); pg.wait_for_timeout(1300)
    print(json.dumps(pg.evaluate("""(ag)=>{
      const room=document.getElementById('room').getBoundingClientRect();
      const scn=document.getElementById('roomScn');
      const out={room:{l:room.left,r:room.right,t:room.top}, items:[]};
      scn.querySelectorAll('.char .badge').forEach(b=>{
        const r=b.getBoundingClientRect();
        out.items.push({a:b.parentElement.getAttribute('data-agent'), vis:getComputedStyle(b).visibility,
          l:Math.round(r.left), r:Math.round(r.right), t:Math.round(r.top), b:Math.round(r.bottom), w:Math.round(r.width)});
      });
      return out;
    }""", agent), ensure_ascii=False))
    b.close()
srv.shutdown()
