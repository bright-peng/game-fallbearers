"""Browser regression. Run from anywhere: CHROMIUM=/path/to/chrome python scripts/level_menu_smoke.py.
Needs Python Playwright. Uses only a temporary localhost server and a fresh browser session.
"""
import os
from pathlib import Path
from functools import partial
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass

def eq(actual, want, label):
    if actual != want: raise AssertionError(f'{label}: {actual!r} != {want!r}')
    print('PASS', label)

def main():
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(Quiet,directory=str(ROOT)))
    Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as pw:
            b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM') or None, args=['--no-sandbox'])
            p=b.new_page(viewport={'width':844,'height':390},has_touch=True)
            errors=[];p.on('pageerror',lambda e:errors.append(str(e)))
            p.goto(f'http://127.0.0.1:{server.server_port}')
            p.wait_for_function('window.GAME && window.INPUT')
            p.locator('#btn-levels').focus();p.keyboard.press('Space')
            eq(p.locator('#level-grid button').count(),20,'All 20 levels are native buttons')
            eq(p.locator('#level-grid button:disabled').count(),19,'Locked levels cannot be activated')
            eq(p.evaluate("document.activeElement.matches('#level-grid button:first-child')"),True,'First unlocked level receives focus')
            p.keyboard.press('Tab');eq(p.evaluate('document.activeElement.id'),'btn-levels-back','Tab skips locked levels')
            p.keyboard.press('Enter');eq(p.evaluate('document.activeElement.id'),'btn-levels','Returning restores focus')
            p.keyboard.press('Enter');p.keyboard.press('Space');eq(p.evaluate('GAME.state'),'playing','Space starts focused level')
            eq(errors,[],'No browser runtime errors')
            b.close()
    finally:
        server.shutdown();server.server_close()

if __name__=='__main__': main()
