"""Rebuilds web/public/food from the models in web/src/food3d.ts.
   npx esbuild tools/food/render.ts --bundle --outfile=/tmp/food.js && python3 tools/food/render.py /tmp/food.js [dish name]"""
import base64, io, os, re, sys
from PIL import Image
from playwright.sync_api import sync_playwright

out = os.path.join(os.path.dirname(__file__), '../../web/public/food'); os.makedirs(out, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']); page = b.new_page(); page.set_default_timeout(120000)
    page.on('pageerror', lambda e: print('ERROR', e)); page.set_content('<body></body>'); page.add_script_tag(path=sys.argv[1])
    for name in sys.argv[2:] or page.evaluate('names'):
        im = Image.open(io.BytesIO(base64.b64decode(page.evaluate('n => render(n)', name).split(',')[1])))
        im.resize((480, 400), Image.LANCZOS).save(f"{out}/{re.sub('[^a-z]+', '-', name.lower())}.webp", quality=84, method=6)
    b.close()
