# Models a TV set and renders it with Blender, lit like the rooms: python art/set.py 70 wide day 50 48 art/build/set-70-wide-day.png
# (decade, layout, light, percent of full size, samples, output). See README.md here.
# Every part stands where the page has its button or dial: art/build/rects.json holds their places, in hundredths of the
# set's width from its top left corner. y goes into the room, away from the viewer.
import os,sys,math,json,random
import bpy
from mathutils import Vector
BUILD=os.path.join(os.path.dirname(os.path.abspath(__file__)),'build')+'/'
era,layout,light=sys.argv[1:4]; pct=int(sys.argv[4]); spp=int(sys.argv[5]); out=sys.argv[6]
R=json.load(open(BUILD+'rects.json'))[layout+era]; H=R['H']; wide=layout=='wide'
legs=[(x,R['.legs'][1],w,R['.legs'][3]) for x,w in (((86.1,3.4),(10.5,3.4)) if wide else ((84.46,5.34),(10.2,5.34)))] if era=='70' else [(x,R['.legs'][1],8,R['.legs'][3]) for x in (83,9)]
LEFT,RIGHT,TOP,BOTTOM=6,6,14,6 # what the picture shows around the set
D,EX,EZ=350,50,H-56 # the camera: 3.5 sets away, its eye 56 above what the set stands on
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True); S=bpy.context.scene; C=S.collection
U=.01
def at(x,z,y): # a point that the camera sees at x,z of the front plane, moved to depth y
    k=(D+y)/D; return ((EX+(x-EX)*k-50)*U,y*U,(H-(EZ+(z-EZ)*k))*U)
# ---- materials
def mat(color,rough=.5,metal=0,coat=0,noise=None,strength=.1,dist=.0004,stretch=(1,1,1),aniso=0,img=None,emit=0,coord='Object',tangent=False,vary=0):
    m=bpy.data.materials.new('m'); m.use_nodes=True; N=m.node_tree.nodes; L=m.node_tree.links; b=N['Principled BSDF']; I=b.inputs
    I['Base Color'].default_value=(*color,1); I['Roughness'].default_value=rough; I['Metallic'].default_value=metal; I['Coat Weight'].default_value=coat; I['Coat Roughness'].default_value=.18; I['Anisotropic'].default_value=aniso
    if emit: I['Emission Color'].default_value=(*color,1); I['Emission Strength'].default_value=emit
    tc=N.new('ShaderNodeTexCoord')
    if img:
        t=N.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(img[0],check_existing=True); h=N.new('ShaderNodeHueSaturation'); h.inputs['Saturation'].default_value=img[1]; h.inputs['Value'].default_value=img[2]
        L.new(tc.outputs['UV'],t.inputs[0]); L.new(t.outputs[0],h.inputs['Color']); L.new(h.outputs[0],I['Base Color'])
        u=N.new('ShaderNodeBump'); u.inputs['Strength'].default_value=.12; u.inputs['Distance'].default_value=.0006; L.new(t.outputs[0],u.inputs['Height']); L.new(u.outputs[0],I['Normal'])
    if noise:
        mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=stretch; t=N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=noise; t.inputs['Detail'].default_value=6
        u=N.new('ShaderNodeBump'); u.inputs['Strength'].default_value=strength; u.inputs['Distance'].default_value=dist
        L.new(tc.outputs[coord],mp.inputs[0]); L.new(mp.outputs[0],t.inputs[0]); L.new(t.outputs[0],u.inputs['Height']); L.new(u.outputs[0],I['Normal'])
        if vary:
            r=N.new('ShaderNodeMapRange'); r.inputs['To Min'].default_value=rough-vary; r.inputs['To Max'].default_value=rough+vary; L.new(t.outputs[0],r.inputs[0]); L.new(r.outputs[0],I['Roughness'])
    if tangent: t=N.new('ShaderNodeTangent'); t.direction_type='RADIAL'; t.axis='Y'; L.new(t.outputs[0],I['Tangent'])
    return m
def holes(color): # sheet metal with small round holes
    m=mat(color,.42,.55); N=m.node_tree.nodes; L=m.node_tree.links; b=N['Principled BSDF']
    tc=N.new('ShaderNodeTexCoord'); t=N.new('ShaderNodeTexImage'); f=BUILD+'hole.png'
    import numpy as np
    y,x=np.mgrid[0:96,0:96]; r=np.hypot(x-47.5,y-47.5)/96; v=np.clip((r-.29)/.05,0,1); px=np.ones((96,96,4),'float32'); px[...,:3]=v[...,None]
    im=bpy.data.images.new('hole',96,96); im.colorspace_settings.name='Non-Color'; im.pixels=px.ravel().tolist(); t.image=im
    L.new(tc.outputs['UV'],t.inputs[0]); mx=N.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.inputs[6].default_value=(.004,.004,.005,1); mx.inputs[7].default_value=(*color,1); L.new(t.outputs[0],mx.inputs[0]); L.new(mx.outputs[2],b.inputs['Base Color'])
    L.new(t.outputs[0],b.inputs['Metallic']); mm=N.new('ShaderNodeMath'); mm.operation='MULTIPLY'; mm.inputs[1].default_value=.55; L.new(t.outputs[0],mm.inputs[0]); L.new(mm.outputs[0],b.inputs['Metallic'])
    u=N.new('ShaderNodeBump'); u.inputs['Strength'].default_value=.6; u.inputs['Distance'].default_value=.0012; L.new(t.outputs[0],u.inputs['Height']); L.new(u.outputs[0],b.inputs['Normal']); return m
chrome=mat((.80,.78,.74),.2,1); black=mat((.012,.011,.010),.5); void=mat((.002,.002,.002),.9)
# ---- shapes
def mesh(v,f,m,uv=None,smooth=True,sharp=35):
    me=bpy.data.meshes.new('o'); me.from_pydata(v,[],f); o=bpy.data.objects.new('o',me); C.objects.link(o); me.materials.append(m)
    if uv:
        l=me.uv_layers.new()
        for p in me.polygons:
            for li,vi in zip(p.loop_indices,p.vertices): l.data[li].uv=uv(p,vi)
    if smooth: me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(sharp))
    return o
def rounded(x,z,w,h,r,n=8): # points around a rectangle, clockwise from the top left; every loop has as many
    r=max(min(r,w/2-.001,h/2-.001),.001); p=[]; E=24
    for (cx,cz,a0),(tx,tz) in zip(((x+r,z+r,180),(x+w-r,z+r,270),(x+w-r,z+h-r,0),(x+r,z+h-r,90)),((1,0),(0,1),(-1,0),(0,-1))):
        for i in range(n+1): a=math.radians(a0+90*i/n); p.append((cx+r*math.cos(a),cz+r*math.sin(a)))
        L=(w if tx else h)-2*r
        for i in range(1,E): q=p[-1] if i==1 else q0; q0=q; p.append((q[0]+tx*L*i/E,q[1]+tz*L*i/E))
    return p
def loft(loops,m,cap=False,uv=None,sharp=35): # loops: (points, depth)
    n=len(loops[0][0]); v=[at(x,z,y) for pts,y in loops for x,z in pts]; f=[]
    for i in range(len(loops)-1):
        for k in range(n): a=i*n+k; b=i*n+(k+1)%n; f.append((a,b,b+n,a+n))
    if cap: f.append(tuple(range((len(loops)-1)*n,len(loops)*n)))
    return mesh(v,f,m,uv,True,sharp)
def grow(r,d): x,z,w,h=r; return (x-d,z-d,w+2*d,h+2*d)
def block(r,rad,y0,y1,m,bev=.25,uv=None): # a rounded block from depth y0 (back) to y1 (front)
    L=[(rounded(*r,rad),y0)]
    for i in range(5): a=math.radians(22.5*i); L.append((rounded(*grow(r,-bev*(1-math.cos(a))),max(.05,rad-bev*(1-math.cos(a)))),y1+bev*(1-math.sin(a))))
    return loft(L,m,True,uv,50)
def well(r,rad,y0,y1,m,floor,bev=.2): # an opening in a front at depth y0, y1 deep, with a floor
    loft([(rounded(*grow(r,.02),rad),y0-.03),(rounded(*grow(r,-bev*.3),rad),y0+.0),(rounded(*grow(r,-bev),rad),y0+bev),(rounded(*grow(r,-bev),rad),y1)],m,False,None,50)
    loft([(rounded(*grow(r,-bev),rad),y1),(rounded(*grow(r,-bev-.1),rad),y1)],floor,True)
def turned(cx,cz,y,profile,m,n=96,wave=None): # turned on a lathe, its axis towards the viewer; profile: (radius, how far it stands out)
    v=[];f=[]
    for r,o in profile:
        for k in range(n): a=2*math.pi*k/n; q=r*(1+(wave(a) if wave else 0)); v.append(at(cx+q*math.cos(a),cz+q*math.sin(a),y-o))
    for i in range(len(profile)-1):
        for k in range(n): f.append((i*n+k,(i+1)*n+k,(i+1)*n+(k+1)%n,i*n+(k+1)%n))
    o=mesh(v,f,m,None,True,40); return o
def centre(r): return r[0]+r[2]/2,r[1]+r[3]/2,r[2]/2
def rod(a,b,r0,r1,m): # a, b: (x, z, y)
    p,q=Vector(at(*a)),Vector(at(*b)); d=(q-p); t=d.orthogonal().normalized(); s=d.normalized().cross(t); v=[];f=[];n=20
    for c,r in ((p,r0),(q,r1)):
        for k in range(n): g=2*math.pi*k/n; v.append(c+(t*math.cos(g)+s*math.sin(g))*r*U)
    for k in range(n): f.append((k,(k+1)%n,n+(k+1)%n,n+k))
    f+=[tuple(range(n))[::-1],tuple(range(n,2*n))]; return mesh(v,f,m,None,True,50)
def ball(x,z,y,r,m): bpy.ops.mesh.primitive_uv_sphere_add(radius=r*U,location=at(x,z,y),segments=32,ring_count=16); o=bpy.context.object; o.data.materials.append(m); o.data.shade_smooth()
def opening(): # the edge of the picture tube, as in the .mask of index.html, in the 400 x 300 of its view box
    P=[(36,8),((200,-1),(364,8)),((388,10),(391,34)),((401,150),(391,266)),((388,290),(364,292)),((200,301),(36,292)),((12,290),(9,266)),((-1,150),(9,34)),((12,10),(36,8))]
    if era=='90': P=[(16,4.5),((200,-1),(384,4.5)),((394,5),(395,16)),((401,150),(395,284)),((394,295),(384,295.5)),((200,301),(16,295.5)),((6,295),(5,284)),((-1,150),(5,16)),((6,5),(16,4.5))]
    if era=='00': P=[(6,2),((200,1),(394,2)),((398,2),(398,6)),((399,150),(398,294)),((398,298),(394,298)),((200,299),(6,298)),((2,298),(2,294)),((1,150),(2,6)),((2,2),(6,2))]
    p=[];q=P[0]; x,z,w,h=R['.tube']
    for c,e in P[1:]:
        for i in range(24): t=i/24; p.append(tuple((1-t)**2*q[j]+2*t*(1-t)*c[j]+t*t*e[j] for j in (0,1)))
        q=e
    return [(x+a/400*w,z+b/300*h) for a,b in p]
def funnel(r,rad,y0,deep,m): # the frame's inner sides, sloping from the rectangle r to the picture tube
    tube=opening(); cx=sum(p[0] for p in tube)/len(tube); cz=sum(p[1] for p in tube)/len(tube); x,z,w,h=r; edge=[]
    for px,pz in tube: # the point of the rectangle's rounded edge in the same direction
        tx,tz=(px-R['.tube'][0]-R['.tube'][2]/2)/(R['.tube'][2]/2),(pz-R['.tube'][1]-R['.tube'][3]/2)/(R['.tube'][3]/2); k=max(abs(tx),abs(tz)); tx/=k; tz/=k
        X,Z=tx*w/2,tz*h/2; ex,ez=abs(X)-(w/2-rad),abs(Z)-(h/2-rad)
        if ex>0 and ez>0: d=math.hypot(ex,ez); X=math.copysign(w/2-rad+ex/d*rad,X); Z=math.copysign(h/2-rad+ez/d*rad,Z)
        edge.append((x+w/2+X,z+h/2+Z))
    mix=lambda t:[(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t) for a,b in zip(edge,tube)]
    loft([(mix(t),y0+deep*d) for t,d in ((0,0),(.03,.012),(.07,.05),(.25,.24),(.5,.5),(.75,.76),(.95,.95),(1,1.02),(1.0,1.2))],m,False,None,60)
    g=bpy.data.materials.new('hole'); g.use_nodes=True; g.node_tree.nodes.clear(); N=g.node_tree.nodes; o=N.new('ShaderNodeOutputMaterial'); hh=N.new('ShaderNodeHoldout'); g.node_tree.links.new(hh.outputs[0],o.inputs[0])
    loft([(tube,y0+deep*1.05),([(cx+(a-cx)*.5,cz+(b-cz)*.5) for a,b in tube],y0+deep*1.05)],g,True)
x,z,w,h=R['.cabinet']; bez=R['.bezel']; tub=R['.tube']; pan=R['.panel']; rim={'70':2.7,'80':2.1,'90':1.5,'00':1.3}[era]
if not wide: rim=tub[0]-bez[0]
if era=='70':
    wood=mat((.3,.15,.07),.33,0,.25,img=(BUILD+'walnut.png',1.0,.62)); alu=mat((.62,.585,.51),.36,1,noise=60,strength=.35,dist=.0006,stretch=(.6,1,34),aniso=.5,vary=.10)
    rec=1.3
    def grain(p,vi): # along the top and bottom, and up the sides
        c=p.center; v=me[0][vi]; X,Z=c.x/.5,(c.z-(H-h/2)*U)/(h/2*U); side=abs(X)*w/h*1.0>abs(Z)+(w/h-1); q=v
        return ((q[2]*1.05+(.31 if X>0 else .77),q[0]*1.5+q[1]*1.5+.2) if side else (q[0]*1.05+.5,q[2]*1.5+q[1]*1.5+(.1 if Z>0 else .63)))
    r=(x,z,w,h); inner=(2.3,2.3,95.4,h-4.6)
    loops=[(rounded(*grow(r,-.3),1.0),34),(rounded(*r,1.2),33)]+[(rounded(*grow(r,-.55*(1-math.cos(a))),1.2-.4*(1-math.cos(a))),.55*(1-math.sin(a))) for a in (0,.4,.8,1.2,1.5708)]+[(rounded(*grow(inner,d),.25),y) for d,y in ((.22,0),(.06,.07),(0,.25),(0,rec+.3))]
    me=[[at(a,b,y) for pts,y in loops for a,b in pts]]; loft(loops,wood,False,grain,40)
    loft([(rounded(*inner,.2),12),(rounded(*grow(inner,-20),.2),12)],black,True)
    def trim(r): loft([(rounded(*grow(r,.42),.3),rec),(rounded(*grow(r,.40),.3),rec-.42),(rounded(*grow(r,.28),.3),rec-.56),(rounded(*grow(r,.12),.25),rec-.56),(rounded(*grow(r,.0),.2),rec-.42),(rounded(*r,.2),rec+.1)],chrome,False,None,50)
    trim(bez); trim(pan); loft([(rounded(*pan,.2),rec-.1),(rounded(*grow(pan,-1),.2),rec-.1)],alu,True)
    funnel(bez,1.2,rec-.3,4.2,mat((.030,.026,.022),.46,noise=500,strength=.25,dist=.0003))
    f=rec-.1; ano=mat((.016,.014,.012),.38,0,.2); cap=mat((.80,.78,.74),.24,1,aniso=.75,tangent=True)
    for d,k in (('#channelDial','#channelKnob'),('#volumeDial','#volumeKnob')):
        cx,cz,r=centre(R[d]); q=R[k][2]/2
        if wide: turned(cx,cz,f,[(r*1.07,0),(r*1.07,.22),(r*1.05,.32),(r*1.015,.32),(r*.99,.2),(r*.99,.12)],chrome); turned(cx,cz,f,[(r*1.0,.12),(q*1.02,.12),(q,.0)],ano)
        turned(cx,cz,f,[(q*1.0,.1),(q*.985,1.2),(q*.95,1.65),(q*.90,1.8),(q*.80,1.8),(q*.78,1.7)],mat((.02,.017,.015),.34,0,.3),360,lambda a:.022*max(-1,min(1,2.2*math.sin(a*45))))
        turned(cx,cz,f,[(q*.79,1.7),(q*.785,2.25),(q*.765,2.38),(q*.72,2.42),(q*.70,2.38),(q*.4,2.33),(.01,2.3)],cap)
    cx,cz,r=centre(R['#power']); turned(cx,cz,f,[(r*1.22,0),(r*1.22,.25),(r*1.17,.36),(r*1.08,.36),(r*1.04,.2)],chrome); turned(cx,cz,f,[(r*1.05,.05),(r*.98,.05)],void); turned(cx,cz,f,[(r*.98,.0),(r*.97,.7),(r*.92,.86),(r*.8,.9),(.01,.86)],cap)
    cx,cz,r=centre(R['#led']); turned(cx,cz,f,[(r*1.6,0),(r*1.55,.22),(r*1.3,.3),(r*1.05,.18)],chrome); turned(cx,cz,f,[(r*1.05,.15),(r*.8,.32),(.01,.4)],mat((.25,.05,.01),.15,0,.6))
    s=R['.speaker']; loft([(rounded(*grow(s,.15),.2),f-.02),(rounded(*grow(s,-1),.2),f-.02)],void,True); n=round(s[2]*(1 if wide else .55)); p=s[2]/n
    for i in range(n): block((s[0]+(i+.28)*p,s[1],p*.44,s[3]),.05,f,f-.55,alu,.1)
    loft([(rounded(*grow(s,.35),.2),f),(rounded(*grow(s,.33),.2),f-.3),(rounded(*grow(s,.1),.2),f-.3),(rounded(*grow(s,0),.2),f)],alu)
    lx,lz,lw,lh=R['.legs']; dark=mat((.10,.045,.02),.45); brass=mat((.72,.50,.20),.25,1); bar=(7,lz-.4,86,lh*.34+.4); block(bar,.1,30,2.2,dark,.15)
    for back in (0,1):
        for a,s0 in ((legs[1],-1),(legs[0],1)):
            cx=a[0]+a[2]/2; y=4+22*back; t=lh*(1-.22); e=lambda q:(cx+s0*(q-.3)*lh*.24,lz+q*lh,y-q*.8)
            rod(e(.0),e(.78),1.25 if wide else 2,.72 if wide else 1.1,wood); rod(e(.78),e(1),.76 if wide else 1.15,.6 if wide else .9,brass)
    b=(41 if wide else 50); bak=mat((.018,.014,.012),.22,0,.5); k=1 if wide else 1.4
    v=[(4.3*k,0),(4.3*k,.35),(4.0*k,.9),(3.1*k,1.6),(1.6*k,2.05),(.01,2.15)]; n=64; V=[];F=[]
    for r,o in v:
        for i in range(n): a=2*math.pi*i/n; V.append(at(b+r*math.cos(a),-o,14+r*.75*math.sin(a)))
    for i in range(len(v)-1):
        for j in range(n): F.append((i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j))
    mesh(V,F,bak); L=8.6*k
    for g in (-52,44):
        s,c=math.sin(math.radians(g)),math.cos(math.radians(g)); o=lambda q:(b+(.8*k if g>0 else -.8*k)+s*L*q,-1.5*k-c*L*q,14); rod(o(0),o(.42),.36*k,.36*k,chrome); rod(o(.42),o(.75),.25*k,.25*k,chrome); rod(o(.75),o(1),.14*k,.14*k,chrome); ball(*o(1),.5*k,chrome)
else:
    dark=era=='80'; flat=era=='00'
    if dark: shell=mat((.032,.032,.035),.44,noise=330,strength=.32,dist=.0005,vary=.06); inside=mat((.013,.013,.014),.34,noise=500,strength=.15,dist=.0003); rads=(1.4,1.0)
    elif flat: shell=mat((.72,.735,.755),.31,.40,.2,noise=420,strength=.06,dist=.0003,vary=.04); inside=mat((.045,.048,.054),.34,.2,noise=500,strength=.12,dist=.0003); rads=(1.3,.9)
    else: shell=mat((.50,.515,.53),.36,.35,.12,noise=420,strength=.10,dist=.0004,vary=.05); inside=mat((.028,.029,.032),.36,noise=500,strength=.15,dist=.0003); rads=(2.3,1.9)
    r=(x,z,w,h); B=1.1; fu=(bez[0],bez[1],bez[2],tub[1]+tub[3]+rim-bez[1])
    if flat: full,bez=bez,fu # the name stands on the silver itself
    loft([(rounded(*grow(r,-7),3),34),(rounded(*grow(r,-3.5),3),16),(rounded(*grow(r,-.6),rads[0]),8),(rounded(*r,rads[0]),7),(rounded(*r,rads[0]),B)]+[(rounded(*grow(r,-B*(1-math.cos(a))),rads[0]),B*(1-math.sin(a))) for a in (.3,.6,.9,1.2,1.5708)]+[(rounded(*bez,.9),0)],shell,False,None,60)
    # the front is flat; the openings are laid a hair in front of it
    edge=.35
    loft([(rounded(*grow(bez,edge),1.1),-.02),(rounded(*grow(bez,edge*.8),1.05),-.32),(rounded(*grow(bez,edge*.3),1),-.38),(rounded(*bez,.9),-.25),(rounded(*bez,.9),0)],shell,False,None,50)
    chin=(bez[0],fu[1]+fu[3]-.6,bez[2],bez[1]+bez[3]-fu[1]-fu[3]+.6)
    if not flat: block((chin[0]+.05,chin[1]+.6,chin[2]-.1,chin[3]-.65),.5,.2,-.12,mat((.010,.010,.011),.16,0,.4),.12)
    funnel(fu,1.0,-.1,3.6 if dark else 1.7 if flat else 2.8,inside)
    foot=mat((.01,.01,.01),.7); lz=R['.legs'][1]
    for a in legs:
        for y in (3,24): block((a[0],lz-.3,a[2],a[3]+.3),.15,y+5,y,foot,.1)
    if dark:
        gl=mat((.022,.003,.004),.08,0,1); well(grow(R['.display'],.15),.45,-.03,.0,shell,gl); loft([(rounded(*R['.display'],.35),-.08),(rounded(*grow(R['.display'],-.5),.3),-.08)],gl,True)
        P=R['presets']; key=mat((.075,.075,.082),.36,noise=420,strength=.15,dist=.0003);
        for q in P: loft([(rounded(*grow(q,.32),.45),-.03),(rounded(*grow(q,-.5),.4),-.03)],void,True); block((q[0]+.05,q[1]+.05,q[2]-.1,q[3]-.1),.35,0,-1.0,key,.32)
        s=R['#volume']; m=s[1]+s[3]/2; loft([(rounded(s[0],m-.55,s[2],1.1,.5),-.03),(rounded(s[0]+.12,m-.42,s[2]-.24,.84,.42),-.1),(rounded(s[0]+.25,m-.3,s[2]-.5,.6,.3),-.02)],shell); loft([(rounded(s[0]+.22,m-.33,s[2]-.44,.66,.33),-.05),(rounded(s[0]+.4,m-.2,s[2]-.8,.4,.2),-.05)],void,True)
        q=R['#power']; loft([(rounded(*grow(q,.32),.45),-.03),(rounded(*grow(q,-.5),.4),-.03)],void,True); block(q,.4,0,-1.1,mat((.42,.022,.014),.30,0,.35),.34)
        cx,cz,r=centre(R['#led']); turned(cx,cz,0,[(r*1.5,0),(r*1.45,.15),(r*1.1,.1)],black); turned(cx,cz,0,[(r*1.05,.05),(r*.75,.35),(.01,.5)],mat((.12,.008,.006),.12,0,.7))
        s=R['.speaker']; loft([(rounded(*s,.4),-.03),(rounded(*grow(s,-1),.4),-.03)],void,True); n=round(s[3]/(1.12 if wide else 2)); p=s[3]/n
        for i in range(n): # tilted slats
            z0=s[1]+(i+.14)*p; L,Rr=s[0]+.2,s[0]+s[2]-.2; pr=[(z0,-.05),(z0+p*.08,-.42),(z0+p*.16,-.5),(z0+p*.52,-.34),(z0+p*.6,-.24),(z0+p*.62,-.02)]
            mesh([at(X,a,b) for X in (L,Rr) for a,b in pr],[(j,j+1,j+7,j+6) for j in range(5)],shell,None,True,60)
        loft([(rounded(*grow(s,.3),.5),-.02),(rounded(*grow(s,.25),.5),-.35),(rounded(*grow(s,.05),.4),-.35),(rounded(*s,.4),0)],shell,False,None,50)
        if True: # carry handle and aerial
            hh=2.9; a,b=22,78; t=.62
            path=[(a,.6,12),(a,-hh+1.4,12),(a+.35,-hh+.5,12),(a+1.2,-hh,12),(b-1.2,-hh,12),(b-.35,-hh+.5,12),(b,-hh+1.4,12),(b,.6,12)]
            for p0,p1 in zip(path,path[1:]): rod(p0,p1,t,t,shell); ball(*p1,t,shell)
            g=math.radians(-64); o=lambda q:(17+math.sin(g)*7*q,.2-math.cos(g)*7*q,16); rod(o(0),o(.45),.36,.36,chrome); rod(o(.45),o(.8),.25,.25,chrome); rod(o(.8),o(1),.14,.14,chrome); ball(*o(1),.48,chrome)
    else:
        sil=mat((.56,.575,.59),.28,.5,.25); mesht=holes((.33,.345,.365) if flat else (.40,.41,.425)); pitch=(.55 if flat else .72) if wide else 1.3; gr=.55 if flat else 1.2
        for s in (R['.grille-l'],R['.grille-r']):
            loft([(rounded(*grow(s,.28),gr+.15),-.02),(rounded(*grow(s,.12),gr+.05),-.0),(rounded(*s,gr),.0)],shell)
            loft([(rounded(*grow(s,.32),gr+.2),-.02),(rounded(*grow(s,.28),gr+.2),-.26),(rounded(*grow(s,.10),gr+.1),-.26),(rounded(*s,gr),-.04)],shell,False,None,50)
            pts=rounded(*s,gr); V=[at(a,b,-.04) for a,b in pts]; mesh(V,[tuple(range(len(V)))],mesht,lambda p,vi,pts=pts:(pts[vi][0]/pitch,pts[vi][1]/pitch),False)
        for k in ('#chDown','#chUp','#volDown','#volUp','#muteBtn'):
            q=R[k]; loft([(rounded(*grow(q,.28),3),-.03),(rounded(*grow(q,-.5),2),-.03)],void,True); block(q,(.6 if wide else 1.1) if flat else q[3]/2,0,-.7 if flat else -.85,sil,.4)
        cx,cz,r=centre(R['#power']); turned(cx,cz,0,[(r*1.18,.02),(r*1.15,.25),(r*1.08,.28),(r*1.04,.1)],chrome); turned(cx,cz,0,[(r,0),(r*.98,.8),(r*.9,1.0),(r*.7,1.02),(.01,.9)],sil)
        q=R['#led']
        if not flat: loft([(rounded(*grow(q,.12),.3),-.03),(rounded(*grow(q,-.1),.2),-.03)],void,True)
        else:
            cx,cz,r=centre(q); turned(cx,cz,0,[(r*1.5,0),(r*1.45,.15),(r*1.1,.1)],chrome); turned(cx,cz,0,[(r*1.05,.05),(r*.75,.25),(.01,.35)],mat((.02,.03,.05),.12,0,.7))
            line=R['.grille-l'][1]-(.75 if wide else 1.1); block((1.1,line,97.8,.22 if wide else .35),.1,.05,-.18,chrome,.05) # the front's lower part, set off by a thin line
            # a satellite receiver on top: a flat black box, its window where the page shows the channel
            d=R['.display']; a,b=(33,67) if wide else (27,75); t=d[1]-(.85 if wide else 1.4); box=(a,t,b-a,-.55-t); shiny=mat((.016,.017,.019),.2,.1,.4); y=5
            block(box,.35,26,y,mat((.05,.052,.057),.38,.5,noise=420,strength=.1,dist=.0003),.18)
            block((a+.5,t+.4,b-a-1,-t-1.35),.3,y,y-.35,shiny,.1) # its glossy front
            for x0 in (a+3,b-4.6): block((x0,-.6,1.6,.75),.1,y+2,y+1,mat((.01,.01,.01),.7),.05)
            loft([(rounded(*d,.25),y-.42),(rounded(*grow(d,-.4),.2),y-.42)],mat((.004,.012,.006),.08,0,1),True)
            cx=a+2.6; cz=t+(-.55-t)/2; k=1 if wide else 1.5
            turned(cx,cz,y-.3,[(.95*k,0),(.93*k,.3),(.8*k,.42),(.01,.4)],mat((.45,.46,.48),.25,.9))
            for i in range(3): block((a+5.4*k+i*2.3*k,cz-.35*k,1.6*k,.7*k),.2,y-.3,y-.6,mat((.30,.31,.33),.3,.7),.08)
# ---- what it stands on takes its shadow
q=mesh([(-1.2,-.2,0),(1.2,-.2,0),(1.2,.42,0),(-1.2,.42,0)],[(0,1,2,3)],mat({'70':(.20,.09,.04),'80':(.16,.07,.035),'90':(.30,.17,.08),'00':(.16,.08,.05)}[era],.4)); q.is_shadow_catcher=True
# ---- light
def area(loc,to,sx,sy,power,color):
    l=bpy.data.lights.new('a','AREA'); l.shape='RECTANGLE'; l.size=sx; l.size_y=sy; l.energy=power; l.color=color; o=bpy.data.objects.new('a',l); o.location=loc; o.rotation_euler=(Vector(to)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); C.objects.link(o); return o
W=S.world=bpy.data.worlds.new('w'); W.use_nodes=True; bg=W.node_tree.nodes['Background']
if light=='day': # the window on the left, a little in front of the set, and the light the room gives back
    bg.inputs[0].default_value=(.92,.80,.66,1); bg.inputs[1].default_value=.36
    area((-1.9,-1.5,.85),(0,0,.3),1.1,1.5,40,(1,.95,.87)); area((.9,-3.2,1.7),(0,0,.3),2.6,1.6,11,(1,.88,.74))
else: # the lamp on the right, beside the set, and a dim room
    bg.inputs[0].default_value=(1,.66,.38,1); bg.inputs[1].default_value=.13
    l=bpy.data.lights.new('b','POINT'); l.energy=11; l.color=(1,.60,.28); l.shadow_soft_size=.13; o=bpy.data.objects.new('b',l); o.location=(1.12,-.22,.62); C.objects.link(o)
    area((1.4,-2.6,1.5),(0,0,.3),1.8,1.4,19 if era in ('90','00') else 12,(1,.70,.42)); area((-2,-2.4,1.2),(0,0,.3),1.5,1.5,3,(.55,.68,1))
# ---- camera: the front plane fills the frame to the hundredth
w_,h_=100+LEFT+RIGHT,H+TOP+BOTTOM; cam=bpy.data.cameras.new('c'); cam.sensor_fit='HORIZONTAL'; cam.sensor_width=36; cam.lens=36*D/w_
cam.shift_x=(50+(RIGHT-LEFT)/2-EX)/w_; cam.shift_y=(EZ-(H+BOTTOM-TOP)/2)/w_
o=bpy.data.objects.new('c',cam); o.location=((EX-50)*U,-D*U,(H-EZ)*U); o.rotation_euler=(math.pi/2,0,0); C.objects.link(o); S.camera=o
r=S.render; r.engine='CYCLES'; r.film_transparent=True; k=16 if wide else 10; r.resolution_x=round(w_*k); r.resolution_y=round(h_*k); r.resolution_percentage=pct; r.filepath=out; r.image_settings.file_format='PNG'; r.image_settings.color_mode='RGBA'
c=S.cycles; c.device='CPU'; c.samples=spp; c.use_adaptive_sampling=True; c.adaptive_threshold=.03; c.use_denoising=True; c.max_bounces=6; c.caustics_reflective=False; c.caustics_refractive=False; c.sample_clamp_indirect=4
S.view_settings.view_transform='AgX'; S.view_settings.look='AgX - Medium High Contrast'
bpy.ops.render.render(write_still=True)
