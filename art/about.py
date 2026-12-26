# The four decade pictures of the About page: each set in one of its rooms, cut from the site's own pictures.
# Run: python3 art/about.py (needs Pillow). span, mid and feet are those of the room in public/style.css.
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

IMG = Path(__file__).parent.parent / 'public/img'
for era, region, span, mid, feet in [(70, 'maghreb', 4.135, .5015, .6138), (80, 'egypt', 3.84, .4762, .6349), (90, 'gulf', 3.124, .4733, .8280), ('00', 'levant', 3.491, .4911, .6323)]:
    room = Image.open(IMG / f'room-{region}-{era}-day.webp').convert('RGBA')
    tv = Image.open(IMG / f'set-{era}-wide-day.webp').convert('RGBA')
    w = round(room.width / span)
    tv = tv.crop(tv.getbbox())
    tv = tv.resize((w, round(tv.height * w / tv.width)), Image.LANCZOS)
    x, y = round(room.width * mid - w / 2), round(room.height * feet - tv.height)
    # the glass: what can be reached from the middle of the hole for the screen, and a little under its soft edge
    hole = tv.getchannel('A').point(lambda a: 255 if a > 200 else 0)
    ImageDraw.floodfill(hole, (round(w * .4), round(tv.height * .5)), 128)
    hole = hole.point(lambda a: 255 if a == 128 else 0).filter(ImageFilter.MaxFilter(5))
    room.paste((16, 21, 19, 255), (x, y), hole)
    room.alpha_composite(tv, (x, y))
    wide, tall = round(w * 1.7), round(w * 1.7 * .7)
    left, top = round(x + w / 2 - wide / 2), min(round(y + tv.height * .54 - tall / 2), room.height - tall)
    room.crop((left, top, left + wide, top + tall)).convert('RGB').resize((720, 504), Image.LANCZOS).save(IMG / f'about-{era}.webp', quality=80)
