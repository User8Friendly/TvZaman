# Turns an enlarged room photo (art/build/<room>-big.png) into the site's three pictures: by day, at night with the
# lamp lit, and the light the screen alone throws. If there is a photo by night (art/build/<room>-night-big.png), it is used.
# Places are in pixels of the 1344x756 photo. The set's size must suit the furniture: a big set was about 80 to 110 cm wide,
# a Gulf coffee pot 35 cm tall. squeeze: narrows the empty wall between two columns by so many pixels, so that the
# furniture stands right beside a set of that size (below 0: widens it). The middle and feet that style.css needs are printed.
import os,sys
import numpy as np
from PIL import Image,ImageDraw,ImageFilter
HERE=os.path.dirname(os.path.abspath(__file__)); H=756
ROOMS={ # set: middle (once squeezed), feet, width, height; back: where wall and surface meet; front: the surface's front edge
 'gulf-70':dict(set=(615,622,340,212),stand=(208,731),squeeze=(384,936,90),back=613,front=756,shade=[(1138,269),(1212,269),(1228,348),(1123,348)],window=[[(0,150),(40,165),(38,478),(0,486)],[(0,0),(52,0),(80,50),(78,95),(0,62)]],spots=(225,85,450,250)),
 'gulf-80':dict(set=(664,572,480,300),back=532,front=572,shade=[(1090,268),(1206,268),(1236,377),(1070,377)],window=[[(0,0),(4,0),(66,440),(70,756),(0,756)]]),
 'gulf-90':dict(set=(584,626,395,290),squeeze=(382,896,110),back=588,front=632,shade=[(1106,347),(1188,347),(1224,443),(1072,443)],window=[[(0,190),(12,190),(52,560),(48,756),(0,756)]]),
 'maghreb-70':dict(set=(674,464,325,202),back=453,front=469,shade=[(1083,192),(1192,194),(1206,288),(1064,286)],window=[[(0,0),(38,0),(39,84),(0,76)],[(0,90),(40,97),(40,215),(0,212)],[(0,228),(40,228),(40,345),(0,347)]]),
 'maghreb-80':dict(set=(632,452,340,212),back=432,front=460,shade=[(973,266),(1044,266),(1064,343),(952,340)]),
 'maghreb-90':dict(set=(654,459,330,243),back=446,front=472,shade=[(990,259),(1064,259),(1083,331),(975,331)],window=[[(0,58),(33,75),(47,590),(0,610)]]),
 'egypt-70':dict(set=(672,462,325,202),back=449,front=467,shade=[(1068,211),(1144,211),(1172,322),(1035,322)]),
 'egypt-80':dict(set=(640,480,350,219),back=460,front=491,shade=[(1003,286),(1073,286),(1096,361),(981,361)],window=[[(0,0),(34,0),(40,438),(0,442)]]),
 'egypt-90':dict(set=(654,468,340,250),back=450,front=478,shade=[(980,283),(1043,283),(1064,362),(957,362)],window=[[(0,118),(24,126),(38,560),(0,574)]]),
 'levant-70':dict(set=(673,455,325,202),back=443,front=461,shade=[(1102,173),(1194,173),(1224,284),(1074,284)],window=[[(0,0),(14,0),(16,54),(0,52)],[(0,95),(16,98),(18,220),(0,218)],[(0,228),(18,230),(18,350),(0,352)]]),
 'levant-80':dict(set=(622,457,340,212),back=443,front=470,shade=[(974,257),(1046,257),(1063,335),(955,335)]),
 'levant-90':dict(set=(675,468,322,237),back=452,front=484,shade=[(995,282),(1072,282),(1086,355),(979,355)],window=[[(0,90),(22,98),(36,690),(0,715)]]),

 # the 2000s
 'maghreb-00':dict(set=(625,470,385,333),back=450,front=480,shade=[(995,196),(1106,196),(1128,308),(972,308)],window=[[(0,22),(22,26),(32,425),(0,435)]]),
 'egypt-00':dict(set=(648,488,380,329),back=463,front=502,shade=[(1002,235),(1084,235),(1114,332),(967,332)],window=[[(0,0),(22,0),(38,425),(0,437)]]),
 'levant-00':dict(set=(660,478,385,333),back=456,front=490,shade=[(1003,212),(1088,212),(1112,310),(971,310)],window=[[(0,0),(42,0),(58,418),(0,440)]]),
 'gulf-00':dict(set=(666,494,380,329),back=474,front=508,shade=[(998,243),(1088,243),(1114,344),(968,344)],window=[[(0,14),(22,20),(24,492),(0,502)]]),
}
def mask(shapes,blur=0):
    m=Image.new('L',(W,H)); d=ImageDraw.Draw(m)
    for s in shapes: d.polygon(s,fill=255)
    return np.asarray(m.filter(ImageFilter.GaussianBlur(blur)) if blur else m,'float32')/255
def box(x0,y0,x1,y1): return [(x0,y0),(x1,y0),(x1,y1),(x0,y1)]
def squeezed(im,a,b,cut): # in enlarged pixels
    k=im.width/1344; a,b,cut=(round(v*k) for v in (a,b,cut)); out=Image.new('RGB',(im.width-cut,im.height))
    out.paste(im.crop((0,0,a,im.height)),(0,0)); out.paste(im.crop((b,0,im.width,im.height)),(b-cut,0))
    out.paste(im.crop((a,0,b,im.height)).resize((b-a-cut,im.height),Image.LANCZOS),(a,0)); return out
def big(a,size): return np.asarray(Image.fromarray((a.clip(0,2)*127.5).astype('uint8')).resize(size,Image.BICUBIC),'float32')/127.5
def lit(img,light,tint=(1,1,1)): # img uint8, light in photo pixels
    l=big(light,img.size); a=np.asarray(img); out=np.empty_like(a)
    for c in range(3): out[...,c]=(a[...,c]*(l*tint[c])).clip(0,255)
    return out
for n in sys.argv[1:] or ROOMS:
    r=ROOMS[n]; x,f,w,h=r['set']; back,front=r['back'],r['front']
    a,b,cut=r.get('squeeze',(0,1344,0)); W=1344-cut
    yy,xx=np.mgrid[0:H,0:W].astype('float32')
    x,f,w,h=r['set']; back,front=r['back'],r['front']
    load=lambda k:squeezed(Image.open(f'{HERE}/build/{n}{k}-big.png').convert('RGB'),a,b,cut)
    def furnished(im): # a cabinet under the set, where the photo has none (python art/room.py stand day 100 64 art/build/stand.png)
        if 'stand' not in r: return im
        half,foot=r['stand']; k=im.width/W
        dim=1-.8*mask([[(x-half+6,back+18),(x+half-6,back+18),(x+half-2,foot-4),(x-half+2,foot-4)]],7)-.12*mask([box(x-half,foot-6,x+half+18,foot+6)],6)
        im=Image.fromarray(lit(im,dim)); s=Image.open(HERE+'/build/stand.png'); at=(round((x-672)*k),round((f-600)*k)) # it was drawn with the set's feet at 672, 600
        im.paste(s.convert('RGB'),at,s.getchannel('A')); return im
    img=furnished(load(''))
    wall=1/(1+np.exp(((yy-back)/2).clip(-50,50))); top=1-wall
    if 'stand' in r: # only the top of the cabinet lies under the set
        lid=mask([box(x-r['stand'][0],f-26,x+r['stand'][0],f+20)]); contact=(mask([box(x-w*.45,f-24,x+w*.45,f+2)],5)*.8+mask([box(x-w*.42,f-4,x+w*.42,f+2)],2))*lid
    else: contact=mask([box(x-w*.47,back+4,x+w*.47,f+2)],7)*top+mask([box(x-w*.42,f-5,x+w*.42,f+3)],2.5)*top
    def shadow(dx,wide,deep): # the set's shadow, on the wall behind it and on what it stands on
        s=mask([box(x-w*.5+dx,f-h*.96,x+w*.5+dx,back+30)],wide)*wall*deep
        return (1-s)*(1-contact.clip(0,1)*.72)
    save=lambda a,k:Image.fromarray(a).save(f'{HERE}/../public/img/room-{n}-{k}.webp',quality=80,method=5)
    save(lit(img,.82*shadow(26,20,.42)),'day')
    # ---- night
    p=[(q[0]-cut,q[1]) for q in r['shade']]; lx=sum(q[0] for q in p)/4; ly=sum(q[1] for q in p)/4; sh=p[2][1]-p[0][1]
    dx,dy=(xx-lx),(yy-ly); d=np.hypot(dx,dy)
    updown=np.abs(dy)/(d+1)
    pool=1/(1+(d/290)**2)*(.5+.75*updown**1.5)
    shade=mask([p],1.5)
    glass=mask(r.get('window',[]),2)
    lamp=(1.25*pool+.05)*shadow(-34,24,.6)
    lamp=lamp*(1-shade)+shade*(1.42-.5*np.abs(dy)/sh)
    cool=.11*(1-shade)
    base=img
    if 'spots' in r: # colours the sun threw on the wall
        x0,y0,x1,y1=r['spots']; m=Image.fromarray((mask([box(x0,y0,x1,y1)],25)*255).astype('uint8')).resize(img.size)
        base=Image.composite(Image.merge('RGB',[Image.blend(img.convert('L'),c,.12) for c in img.split()]),img,m)
    dark=1-glass*.93
    warm=lit(base,lamp*dark,(1,.76,.47)).astype('uint16'); cold=lit(base,cool*dark,(.72,.85,1.2))
    ngt=(warm+cold).clip(0,255).astype('uint8')
    p2=f'{HERE}/build/{n}-night-big.png'
    if os.path.exists(p2): ngt=lit(furnished(load('-night')),shadow(-34,24,.5))
    save(ngt,'night')
    # ---- the light of the screen: it faces the viewer, so it falls on what stands beside and in front of the set
    albedo=(np.asarray(img.convert('L').resize((W,H),Image.BOX),'float32')/255)**.9
    ox=np.maximum(np.abs(xx-x)-w/2,0); oy=np.maximum(f-h-yy,0); far=np.hypot(ox,oy)
    onwall=.5/(1+(far/150)**2)*wall
    ontop=top*(yy<front+8)*np.exp(-ox/170)*(.55+.6*((yy-f)/60).clip(-.5,1))
    below=top*(yy>=front+8)*.16*np.exp(-ox/300)
    if front==H: ontop=top*np.exp(-ox/210)*(.35+1.1*((yy-f)/40).clip(-.3,1))*np.exp(-((yy-f).clip(0)/130)); below=0
    behind=mask([box(x-w*.48,f-h*.95,x+w*.48,f)],10)
    g=(albedo*(onwall+ontop+below)*(1-behind*.95)).clip(0,1)
    g=Image.fromarray((g*255).astype('uint8')).filter(ImageFilter.GaussianBlur(.6)).resize((1200,round(1200*H/W)),Image.LANCZOS)
    Image.merge('RGBA',[Image.new('L',g.size,255)]*3+[g]).save(f'{HERE}/../public/img/room-{n}-glow.webp',quality=60,alpha_quality=85,method=5)
    print(f'{n}: --span: {W/w:.3f}; --ratio: {H/W:.4f}; --mid: {x/W:.4f}; --feet: {f/H:.4f};')
