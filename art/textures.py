# Draws the patterns the rooms use (tiles, wallpaper, fabrics, wood) into art/build. See README.md here.
import os
HERE=os.path.dirname(os.path.abspath(__file__)); os.makedirs(HERE+'/build',exist_ok=True); os.chdir(HERE+'/build')
import numpy as np, math
from PIL import Image, ImageDraw, ImageFilter
rng=np.random.default_rng(3)
def star(cx,cy,r,rot=0,inner=None):
    inner=inner or r*math.cos(math.pi/4)/math.cos(math.pi/8); p=[]
    for i in range(16):
        a=rot+i*math.pi/8; q=r if i%2==0 else inner; p.append((cx+q*math.cos(a),cy+q*math.sin(a)))
    return p
def vary(c,s=14): return tuple(int(np.clip(v+rng.normal(0,s),0,255)) for v in c)
def zellige():
    # star and cross: stars of green and blue, white crosses with an ochre heart
    n=8; S=256; T=n*S; im=Image.new('RGB',(T,T),(196,186,166)); d=ImageDraw.Draw(im); b=Image.new('L',(T,T),0); e=ImageDraw.Draw(b)
    G=[(20,84,62),(26,58,104),(20,84,62),(122,64,28)]
    g=5
    for i in range(-1,n+1):
        for j in range(-1,n+1):
            cx,cy=(i+.5)*S,(j+.5)*S
            # cross: the gap between four stars, centred on the cell corner; drawn as four kites and a small star
            X,Y=i*S,j*S
            for k in range(4):
                a=k*math.pi/2; R=S/2
                pt=lambda r,t:(X+r*math.cos(a+t),Y+r*math.sin(a+t))
                col=vary((222,214,194),8)
                q=[pt(S*.15,-.62),pt(S*.29,-.36),pt(S*.485,0),pt(S*.29,.36),pt(S*.15,.62)]
                d.polygon(q,fill=col); e.polygon(q,fill=200)
            q=star(X,Y,S*.17,0); d.polygon(q,fill=(196,186,166)); e.polygon(q,fill=0)
            q=star(X,Y,S*.15,0); d.polygon(q,fill=vary((190,128,44))); e.polygon(q,fill=210)
            r=S*.5-g; q=star(cx,cy,r,0); 
            d.polygon(star(cx,cy,S*.5,0),fill=(196,186,166)); e.polygon(star(cx,cy,S*.5,0),fill=0)
            c=G[(i+2*j)%4]
            for k in range(8): # petals
                a=k*math.pi/4; pp=[(cx+S*.235*math.cos(a-math.pi/8+.05),cy+S*.235*math.sin(a-math.pi/8+.05)),(cx+r*.76*math.cos(a-math.pi/8+.05),cy+r*.76*math.sin(a-math.pi/8+.05)),(cx+r*math.cos(a),cy+r*math.sin(a)),(cx+r*.76*math.cos(a+math.pi/8-.05),cy+r*.76*math.sin(a+math.pi/8-.05)),(cx+S*.235*math.cos(a+math.pi/8-.05),cy+S*.235*math.sin(a+math.pi/8-.05))]
                d.polygon(pp,fill=vary(c)); e.polygon(pp,fill=int(rng.integers(170,255)))
            q=star(cx,cy,S*.215,math.pi/8); d.polygon(q,fill=vary((222,214,194),8)); e.polygon(q,fill=220)
            q=star(cx,cy,S*.11,0); d.polygon(q,fill=vary((26,26,30),6)); e.polygon(q,fill=240)
    im.resize((T//2,T//2),Image.LANCZOS).save('zellige.png'); b.filter(ImageFilter.GaussianBlur(2)).resize((T//2,T//2)).save('zellige_h.png')
def wallpaper():
    S=512; im=Image.new('RGB',(S,S),(150,98,52)); d=ImageDraw.Draw(im)
    def ogee(cx,cy,w,h,c):
        p=[]
        for t in np.linspace(0,2*math.pi,120): 
            y=math.cos(t); x=math.sin(t)*(1-.35*abs(y)**2); p.append((cx+w*x,cy+h*y))
        d.polygon(p,fill=c)
    for cx,cy in [(S/2,S/2),(0,0),(S,0),(0,S),(S,S)]:
        for w,c in [(1,(116,62,28)),(.84,(192,120,48)),(.64,(134,72,32)),(.46,(206,158,92)),(.24,(120,58,26))]: ogee(cx,cy,S*.25*w,S*.5*w,c)
    im.filter(ImageFilter.GaussianBlur(.8)).save('wallpaper.png')
def brocade(name,cols,gold,damask=True):
    S=1024; im=Image.new('RGB',(S,S),cols[0]); d=ImageDraw.Draw(im); w=S//4
    for i in range(4):
        x=i*w; d.rectangle([x,0,x+w*.62,S],fill=cols[0]); d.rectangle([x+w*.62,0,x+w,S],fill=cols[1])
        for a in (.60,.66,.96,1.0): d.line([(x+w*a,0),(x+w*a,S)],fill=gold,width=5)
        for j in range(4):
            cy=(j+.5)*S/4; cx=x+w*.31
            if damask:
                for r,c in [(58,gold),(48,cols[0]),(36,gold),(16,cols[0])]: d.polygon(star(cx,cy,r,0,r*.62),fill=c)
                for s in (-1,1):
                    d.ellipse([cx-14,cy+s*96-26,cx+14,cy+s*96+26],fill=gold)
                    for k in (-1,1): d.arc([cx+k*34-26,cy+s*80-26,cx+k*34+26,cy+s*80+26],0,360,fill=gold,width=5)
            d.polygon([(x+w*.81,cy-50),(x+w*.81+20,cy),(x+w*.81,cy+50),(x+w*.81-20,cy)],fill=gold)
    a=np.asarray(im).astype(int); a=a+((np.arange(S)[:,None,None]%4<2)*8-4)+rng.integers(-7,8,(S,S,1)); Image.fromarray(a.clip(0,255).astype('u1')).save(name)
def rug():
    W,H=2048,1024; R=(118,24,20); im=Image.new('RGB',(W,H),R); d=ImageDraw.Draw(im); C=[(214,176,110),(30,28,34),(168,78,26),(224,208,176),(36,58,76)]
    for y0,h in [(0,60),(H-60,60)]: d.rectangle([0,y0,W,y0+h],fill=C[1])
    for x in range(0,W,64):
        for y0 in (0,H-60): d.polygon([(x,y0+30),(x+32,y0+4),(x+64,y0+30),(x+32,y0+56)],fill=C[(x//64)%2*3])
    rows=[(130,70,0),(290,120,1),(512,150,3),(734,120,1),(894,70,0)]
    for cy,h,k in rows:
        step=int(h*2)
        for x in range(-step,W+step,step):
            for s,c in [(1,C[k]),(.78,R),(.58,C[(k+2)%5]),(.32,C[(k+3)%5])]:
                q=[]; m=10
                for t in range(4*m): # stepped diamond edges
                    a=t/(4*m)*4; i=int(a); f=round((a-i)*m)/m; P=[(0,-1),(1,0),(0,1),(-1,0),(0,-1)]
                    q.append((x+(P[i][0]+(P[i+1][0]-P[i][0])*f)*h*.9*s, cy+(P[i][1]+(P[i+1][1]-P[i][1])*f)*h*.62*s))
                d.polygon(q,fill=c)
    for y in (210,392,632,814):
        d.rectangle([0,y-12,W,y+12],fill=C[1])
        for x in range(0,W,48): d.polygon([(x,y+9),(x+12,y-9),(x+24,y+9)],fill=C[0])
    a=np.asarray(im).astype(int); st=np.repeat(rng.normal(0,9,(H//4,1,1)),4,0); a=(a+st+rng.normal(0,12,(H,W,1))); Image.fromarray(a.clip(0,255).astype('u1')).save('rug.png')
def cement():
    S=512; im=Image.new('RGB',(S,S),(170,152,124)); d=ImageDraw.Draw(im)
    for cx,cy in [(0,0),(S,0),(0,S),(S,S)]:
        d.ellipse([cx-190,cy-190,cx+190,cy+190],fill=(104,46,34)); d.ellipse([cx-150,cy-150,cx+150,cy+150],fill=(170,152,124)); d.polygon(star(cx,cy,120),fill=(54,62,66))
    d.polygon(star(S/2,S/2,150),fill=(54,62,66)); d.polygon(star(S/2,S/2,110),fill=(178,160,130)); d.polygon(star(S/2,S/2,52),fill=(104,46,34))
    d.rectangle([0,0,S-1,S-1],outline=(92,82,70),width=5); im.save('cement.png')
def engraved():
    S=1024; im=Image.new('L',(S,S),128); d=ImageDraw.Draw(im); c=S/2
    for r in range(40,500,46):
        d.ellipse([c-r,c-r,c+r,c+r],outline=40,width=5); n=max(8,int(r/9)//2*2)
        for k in range(n):
            a=2*math.pi*k/n; x,y=c+(r+23)*math.cos(a),c+(r+23)*math.sin(a)
            d.polygon(star(x,y,15,a),fill=60 if k%2 else 200)
    d.polygon(star(c,c,40),outline=30); im.filter(ImageFilter.GaussianBlur(1.5)).save('engraved.png')
def gebs():
    # carved plaster frieze: height map, stars linked by interlacing bands
    S=512; im=Image.new('L',(S*2,S),40); d=ImageDraw.Draw(im)
    for i in range(-1,3):
        cx=(i+.5)*S
        for r,v,w in [(230,230,16),(176,200,12)]: d.line(star(cx,S/2,r)+star(cx,S/2,r)[:1],fill=v,width=w)
        for k in range(16):
            a=k*math.pi/8; d.line([(cx+70*math.cos(a),S/2+70*math.sin(a)),(cx+215*math.cos(a+math.pi/8),S/2+215*math.sin(a+math.pi/8))],fill=215,width=10)
        d.polygon(star(cx,S/2,72),fill=235); d.polygon(star(cx,S/2,40),fill=70)
        for y in (0,S): d.polygon(star(i*S,y,120),fill=225); d.polygon(star(i*S,y,70),fill=60)
    d.rectangle([0,0,S*2,26],fill=250); d.rectangle([0,S-26,S*2,S],fill=250)
    im.filter(ImageFilter.GaussianBlur(3)).save('gebs.png')
def oak():
    W,H=2048,1024; y=np.linspace(0,1,H)[:,None]; x=np.linspace(0,1,W)[None]
    f=lambda k,a:a*np.sin(2*np.pi*(k*y+.6*np.sin(2*np.pi*(x*rng.uniform(.4,1.2)+rng.random()))+rng.random()))
    g=sum(f(k,1/(1+k/40)) for k in (9,17,31,53,90,140)); fine=np.repeat(rng.normal(0,1,(H,W//32)),32,1); g=g/g.std()*.5+fine*.35
    base=np.array([186,140,88]); a=base+g[...,None]*np.array([13,13,12]); Image.fromarray(a.clip(0,255).astype('u1')).filter(ImageFilter.GaussianBlur(1)).save('oak.png')
zellige();wallpaper();rug();cement();engraved();gebs();oak()
brocade('sedari.png',[(112,34,28),(38,62,52)],(196,150,74)); brocade('curtain.png',[(98,16,30),(84,12,26)],(170,120,56))
brocade('cushion.png',[(186,128,48),(96,30,24)],(232,206,150)); 
Image.open(HERE+'/../public/img/walnut.webp').convert('RGB').save('walnut.png')
