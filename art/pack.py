# Turns the renders in art/build into the site's pictures. The light of the screen becomes a mask (white, with the light as alpha).
from PIL import Image; import os
HERE=os.path.dirname(os.path.abspath(__file__)); os.chdir(HERE+'/build'); O=HERE+'/../public/img/'
for e in ('70','80','90'):
    g=Image.open(f'{e}-glow.png').convert('L').resize((1200,725),Image.LANCZOS)
    im=Image.merge('RGBA',[Image.new('L',g.size,255)]*3+[g]); im.save(O+f'room-{e}-glow.webp',quality=60,alpha_quality=70,method=6)
    for l in ('day','night'):
        f=f'{e}-{l}.png'
        i=Image.open(f).convert('RGB')
        if l=='day': i=i.point(lambda v:int(v*.8))
        i.save(O+f'room-{e}-{l}.webp',quality=88,method=6)
