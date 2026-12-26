"""The logo, in three shapes: public/img/logo.svg (the emblem), logo-line.svg (one line, for narrow places)
and icon.svg (the browser tab). The letters are turned into shapes, so visitors load no extra font.
Needs the internet for the font (Rakkas, SIL Open Font License) and: pip install uharfbuzz fonttools
Run: python3 art/logo.py"""
import pathlib
import re
import urllib.request

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

here = pathlib.Path(__file__).parent
out = here.parent / 'public/img'
ttf = here / 'build/Rakkas.ttf'
if not ttf.exists():
    ttf.parent.mkdir(exist_ok=True)
    css = urllib.request.urlopen('https://fonts.googleapis.com/css2?family=Rakkas').read().decode()
    ttf.write_bytes(urllib.request.urlopen(re.search(r'https://[^)]+\.ttf', css)[0]).read())

font = TTFont(ttf)
shaper = hb.Font(hb.Face(hb.Blob.from_file_path(str(ttf))))


def letters(text, size=100):
    """The text as one SVG path, on a baseline at 0, starting at 0 on the left."""
    glyphs, scale = font.getGlyphSet(), size / font['head'].unitsPerEm
    pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(shaper, buf)
    x = 0
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        place = (scale, 0, 0, -scale, (x + pos.x_offset) * scale, -pos.y_offset * scale)
        glyphs[font.getGlyphName(info.codepoint)].draw(TransformPen(pen, place))
        x += pos.x_advance
    return pen.getCommands()


def solid(shape, depth, dx, dy, side, face):
    """Letters with thickness: the side drawn step by step, then the face."""
    steps = ''.join(f'<use href="#w" x="{i * dx:.2f}" y="{i * dy:.2f}"/>' for i in range(depth, 0, -1))
    return f'<defs><path id="w" d="{shape}"/></defs><g fill="{side}">{steps}</g><use href="#w" fill="{face}"/>'


def svg(name, box, body):
    x, y, w, h = box
    (out / name).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}" width="{w}" height="{h}">{body}</svg>\n')


CREAM, YELLOW, ORANGE, RED, DARK, NIGHT = '#fff0cf', '#f6c04a', '#ee7f2b', '#c93a22', '#6d1d12', '#23314a'
name, tv, zaman = letters('تلفزيون زمان'), letters('تلفزيون'), letters('زمان')

# a tube-shaped badge, with the coloured bands of the channel idents of the time
tube = ('M20 4C70-2 150-2 200 4 212 6 217 11 219 22 224 60 224 96 219 134 217 145 212 150 200 152 '
        '150 158 70 158 20 152 8 150 3 145 1 134-4 96-4 60 1 22 3 11 8 6 20 4Z')
bands = ''.join(f'<circle cx="110" cy="178" r="{r}" fill="{c}"/>' for r, c in ((113, YELLOW), (100, ORANGE), (87, RED), (74, DARK)))
badge = (f'<clipPath id="t"><path d="{tube}"/></clipPath><g clip-path="url(#t)"><path d="M-9-9h240v180H-9z" fill="{NIGHT}"/>{bands}</g>'
         f'<path d="{tube}" fill="none" stroke="{CREAM}" stroke-width="6"/>')
big = lambda x, y, s: f'<g transform="translate({x} {y}) scale({s})">{solid(zaman, 5, -.7, .9, "#4a130b", CREAM)}</g>'
svg('logo.svg', (-7, -4, 234, 164), f'{badge}{big(17, 130, 1.27)}<path d="{tv}" transform="translate(70 48) scale(.52)" fill="{CREAM}"/>')
svg('icon.svg', (-7, -39, 234, 234), f'{badge}{big(10, 118, 1.36)}')

# one line of film-poster lettering over the same bands
lines = ''.join(f'<path d="{d}" stroke="{c}"/>' for d, c in (
    ('M428 13H60C38 13 20 17-8 28', YELLOW), ('M428 20H60C40 20 22 23-4 31', ORANGE), ('M428 27H60C44 27 26 29 2 33', RED)))
svg('logo-line.svg', (-12, -86, 442, 124), f'<g fill="none" stroke-width="7.2">{lines}</g>{solid(name, 6, -.75, .95, "#6d1d12", CREAM)}')
