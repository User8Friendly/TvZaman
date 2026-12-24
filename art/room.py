# Models one of the three rooms behind the TV and renders it with Blender. See README.md here.
# Lengths are in widths of the set; the set stands at the origin, facing -y.
import os
BUILD=os.path.join(os.path.dirname(os.path.abspath(__file__)),'build')+'/'
import bpy,math,sys,random
from mathutils import Vector
era,light=sys.argv[1],sys.argv[2]; pct=int(sys.argv[3]); spp=int(sys.argv[4]); out=sys.argv[5]
random.seed(4)
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene; C=S.collection
night=light=='night'; glow=light=='glow'
# ---- materials
def mat(name,color=(.8,.8,.8),rough=.6,metal=0,img=None,scale=(1,1),rot=0,bump=None,bstr=.3,bdist=.004,coat=0,emit=None,estr=0,trans=0,sheen=0,coord='UV',noise=0,sat=1,val=1):
    m=bpy.data.materials.new(name); m.use_nodes=True; N=m.node_tree.nodes; L=m.node_tree.links; b=N['Principled BSDF']
    b.inputs['Base Color'].default_value=(*color,1); b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=.12; b.inputs['Transmission Weight'].default_value=trans; b.inputs['Sheen Weight'].default_value=sheen
    if emit: b.inputs['Emission Color'].default_value=(*emit,1); b.inputs['Emission Strength'].default_value=estr
    tc=N.new('ShaderNodeTexCoord'); mp=N.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(scale[0],scale[1],scale[0]); mp.inputs['Rotation'].default_value=(0,0,rot)
    L.new(tc.outputs[coord],mp.inputs[0])
    def tex(f,cs):
        t=N.new('ShaderNodeTexImage'); t.image=bpy.data.images.load(BUILD+f,check_existing=False); t.image.colorspace_settings.name=cs; L.new(mp.outputs[0],t.inputs[0]); return t
    if img:
        t=tex(img,'sRGB'); h=N.new('ShaderNodeHueSaturation'); h.inputs['Saturation'].default_value=sat; h.inputs['Value'].default_value=val; L.new(t.outputs[0],h.inputs['Color']); L.new(h.outputs[0],b.inputs['Base Color'])
    if bump:
        t=tex(bump,'Non-Color'); u=N.new('ShaderNodeBump'); u.inputs['Strength'].default_value=bstr; u.inputs['Distance'].default_value=bdist; L.new(t.outputs[0],u.inputs['Height']); L.new(u.outputs[0],b.inputs['Normal'])
    elif noise:
        t=N.new('ShaderNodeTexNoise'); t.inputs['Scale'].default_value=noise; t.inputs['Detail'].default_value=8; u=N.new('ShaderNodeBump'); u.inputs['Strength'].default_value=bstr; u.inputs['Distance'].default_value=bdist
        L.new(tc.outputs['Object'],t.inputs['Vector']); L.new(t.outputs[0],u.inputs['Height']); L.new(u.outputs[0],b.inputs['Normal'])
    return m
# ---- shapes
def obj(name,verts,faces,m,uv=None,smooth=False):
    me=bpy.data.meshes.new(name); me.from_pydata(verts,[],faces); o=bpy.data.objects.new(name,me); C.objects.link(o); me.materials.append(m)
    if uv:
        l=me.uv_layers.new()
        for p in me.polygons:
            for li,vi in zip(p.loop_indices,p.vertices): l.data[li].uv=uv(verts[vi],p.normal)
    if smooth:
        for p in me.polygons: p.use_smooth=True
    return o
boxuv=lambda v,n:((v[0],v[2]) if abs(n.y)>.5 else (v[0],v[1]) if abs(n.z)>.5 else (v[1],v[2]))
def box(x0,x1,y0,y1,z0,z1,m,bevel=.004,uv=boxuv,seg=3):
    v=[(x,y,z) for x in (x0,x1) for y in (y0,y1) for z in (z0,z1)]
    f=[(0,1,3,2),(4,6,7,5),(0,4,5,1),(2,3,7,6),(0,2,6,4),(1,5,7,3)]
    o=obj('box',v,f,m,uv)
    if bevel: b=o.modifiers.new('b','BEVEL'); b.width=bevel; b.segments=seg; [setattr(p,'use_smooth',True) for p in o.data.polygons]; o.modifiers.new('w','WEIGHTED_NORMAL')
    return o
def lathe(profile,at,m,n=64,smooth=True,sub=True,uvs=(1,1)):
    # profile: (radius, z), from bottom to top; smoothed by a Catmull-Rom curve
    P=profile
    if sub:
        Q=[]
        for i in range(len(P)-1):
            a,b,c,d=P[max(0,i-1)],P[i],P[i+1],P[min(len(P)-1,i+2)]
            for k in range(6):
                t=k/6; Q.append(tuple(max(0,.5*((2*b[j])+(-a[j]+c[j])*t+(2*a[j]-5*b[j]+4*c[j]-d[j])*t*t+(-a[j]+3*b[j]-3*c[j]+d[j])*t**3)) for j in (0,1)))
        P=Q+[P[-1]]
    v=[];f=[]
    for r,z in P:
        for k in range(n): a=2*math.pi*k/n; v.append((r*math.cos(a),r*math.sin(a),z))
    for i in range(len(P)-1):
        for k in range(n): f.append((i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k))
    o=obj('lathe',v,f,m,None,smooth); o.location=at; return o
def tube(points,radii,at,m):
    cu=bpy.data.curves.new('t','CURVE'); cu.dimensions='3D'; cu.bevel_depth=1; cu.bevel_resolution=6; s=cu.splines.new('BEZIER'); s.bezier_points.add(len(points)-1)
    for b,p,r in zip(s.bezier_points,points,radii): b.co=p; b.radius=r; b.handle_left_type=b.handle_right_type='AUTO'
    o=bpy.data.objects.new('t',cu); C.objects.link(o); o.location=at; cu.materials.append(m); return o
def pillow(x,y,z,w,h,d,m,tilt=0,yaw=0,roll=0,uvs=2.2):
    n=28; v=[];f=[];uv=[]
    for s in (1,-1):
        for i in range(n+1):
            for j in range(n+1):
                a,b=i/n*2-1,j/n*2-1; t=(max(0,1-a**4)*max(0,1-b**4))**.42; pin=1-.07*(1-abs(b)**2)*abs(a)**3; pin2=1-.07*(1-abs(a)**2)*abs(b)**3
                v.append((a*w/2*pin,-s*d/2*t,b*h/2*pin2))
    k=(n+1)**2
    for s in (0,1):
        for i in range(n):
            for j in range(n):
                q=(i*(n+1)+j,(i+1)*(n+1)+j,(i+1)*(n+1)+j+1,i*(n+1)+j+1); q=tuple(c+s*k for c in q); f.append(q if s==0 else q[::-1])
    o=obj('pillow',v,f,m,lambda p,nn:(p[0]*uvs+.5,p[2]*uvs+.5),True); o.location=(x,y,z); o.rotation_euler=(tilt,roll,yaw); return o
# ---- things
def teapot(at,s,m,yaw=0):
    e=bpy.data.objects.new('e',None); C.objects.link(e); e.location=at; e.scale=(s,)*3; e.rotation_euler=(0,0,yaw)
    parts=[lathe([(.0,.0),(.30,.0),(.31,.03),(.22,.07),(.2,.1),(.36,.2),(.47,.36),(.44,.52),(.3,.68),(.24,.76),(.27,.8)],(0,0,0),m),
      lathe([(.27,.8),(.27,.82),(.22,.92),(.12,1.04),(.06,1.1),(.05,1.14),(.09,1.2),(.05,1.27),(.02,1.33),(0,1.38)],(0,0,0),m),
      tube([(-.4,0,.28),(-.62,0,.4),(-.68,0,.66),(-.86,0,.9)],[.1,.07,.05,.035],(0,0,0),m),
      tube([(.24,0,.76),(.5,0,.86),(.66,0,.62),(.6,0,.36),(.42,0,.28)],[.03,.04,.045,.04,.03],(0,0,0),m)]
    for p in parts: p.parent=e
def glass(at,s,m,tea,band):
    lathe([(0,0),(.2,0),(.21,.03),(.2,.3),(.25,.62),(.245,.62),(.19,.3),(.18,.06),(0,.05)],tuple(at),m,40).scale=(s,)*3
    lathe([(0,.06),(.178,.065),(.186,.3),(.215,.46),(0,.46)],tuple(at),tea,40,sub=False).scale=(s,)*3
    lathe([(.232,.5),(.247,.6)],tuple(at),band,40,sub=False).scale=(s*1.01,)*3
def tray(at,r,m): lathe([(0,.0),(r*.86,.0),(r*.93,.012),(r,.026),(r*1.01,.022),(r*.94,.004),(r*.86,-.008),(0,-.008)],at,m,96)
def shade(at,r0,r1,h,m,pleats=0):
    n=240 if pleats else 64; v=[];f=[]
    for i in range(9):
        t=i/8
        for k in range(n):
            a=2*math.pi*k/n; r=r0+(r1-r0)*t+(.004*math.cos(a*pleats) if pleats else 0); v.append((r*math.cos(a),r*math.sin(a),h*t))
    for i in range(8):
        for k in range(n): f.append((i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k))
    o=obj('shade',v,f,m,None,True); o.location=at
def cloth(color,emit=None,k=1):
    # lampshade fabric: diffuse and translucent
    m=bpy.data.materials.new('shade'); m.use_nodes=True; N=m.node_tree.nodes; L=m.node_tree.links; N.clear()
    o=N.new('ShaderNodeOutputMaterial'); a=N.new('ShaderNodeBsdfDiffuse'); t=N.new('ShaderNodeBsdfTranslucent'); x=N.new('ShaderNodeMixShader'); x.inputs[0].default_value=.55
    a.inputs[0].default_value=(*color,1); t.inputs[0].default_value=(*color,1); L.new(a.outputs[0],x.inputs[1]); L.new(t.outputs[0],x.inputs[2]); L.new(x.outputs[0],o.inputs[0]); return m
def bulb(at,power,color=(1,.62,.3),r=.035):
    if not night: return
    l=bpy.data.lights.new('b','POINT'); l.energy=power; l.color=color; l.shadow_soft_size=r; o=bpy.data.objects.new('b',l); o.location=at; C.objects.link(o)
def area(at,to,size,power,color,sy=None,spread=180):
    l=bpy.data.lights.new('a','AREA'); l.energy=power; l.color=color; l.size=size; l.spread=math.radians(spread)
    if sy: l.shape='RECTANGLE'; l.size_y=sy
    o=bpy.data.objects.new('a',l); o.location=at; o.rotation_euler=(Vector(to)-Vector(at)).to_track_quat('-Z','Y').to_euler(); C.objects.link(o); o.visible_camera=False; o.visible_glossy=True; return o
def curtain(x0,x1,y,z0,z1,m,folds,amp=.045):
    nx,nz=folds*14,40; v=[];f=[]
    for j in range(nz+1):
        t=j/nz
        for i in range(nx+1):
            s=i/nx; ph=s*folds*2*math.pi+.5*math.sin(3*t+s*7); a=amp*(.75+.25*math.sin(s*23))*(1-.35*t)
            v.append((x0+(x1-x0)*s+.35*a*math.sin(ph*1+1.2),y+a*math.sin(ph),z0+(z1-z0)*t))
    for j in range(nz):
        for i in range(nx): q=j*(nx+1)+i; f.append((q,q+1,q+nx+2,q+nx+1))
    w=(x1-x0)*1.7
    return obj('curtain',v,f,m,lambda p,n:((p[0]-x0)/(x1-x0)*w,p[2]*1.1),True)
brass=mat('brass',(.78,.50,.19),.24,1,noise=90,bstr=.08,bdist=.002); silver=mat('silver',(.82,.81,.78),.16,1,noise=70,bstr=.06,bdist=.002)
copperE=mat('eng',(.72,.40,.18),.3,1,bump='engraved.png',bstr=.6,bdist=.003,coord='Generated'); brassE=mat('engb',(.80,.56,.24),.28,1,bump='engraved.png',bstr=.6,bdist=.003,coord='Generated')
glassM=mat('glass',(1,1,1),.02,trans=1); tea=mat('tea',(.62,.28,.05),.05,trans=.9); gold=mat('gold',(.85,.6,.2),.25,1); walnut=mat('walnut',img='walnut.png',scale=(.9,1.2),rough=.35,coat=.5,val=.8)
# The set is K wide: the rooms are about 1.1 m to a unit, and a big set was 80 cm. The 70s set has a low cabinet under it.
K,UP={'70':(.72,.23),'stand':(.72,.23),'80':(.70,0),'90':(.72,0)}[era]
def stand():
    x,y0,y1=.44,-.05,.36; dark=mat('gap',(.02,.013,.008),.6)
    box(-x,x,y0,y1,UP-.02,UP,walnut,.004); box(-x+.004,x-.004,y0+.012,y1,UP-.165,UP-.15,walnut,.003)
    for a in (-x+.004,x-.02): box(a,a+.016,y0+.012,y1,UP-.16,UP-.01,walnut,.003)
    box(-x+.02,x-.02,y0+.05,y0+.06,UP-.15,UP-.02,dark,0)
    for a,b,d in ((-x+.022,-.008,.022),(.008,x-.022,.022)): box(a,b,y0+d,y0+d+.012,UP-.148,UP-.022,walnut,.003)
    for a in (-.035,.035): box(a-.004,a+.004,y0+.012,y0+.024,UP-.115,UP-.055,brass,.002)
    for sx in (-1,1):
        for y in (y0+.06,y1-.05): tube([(sx*(x-.07),y,UP-.16),(sx*(x-.055),y,.035),(sx*(x-.05),y,.0)],[.016,.011,.009],(0,0,0),walnut)
def camera(z,shift_x,shift_y,wide):
    cam=bpy.data.cameras.new('c'); cam.lens=36*3.2/wide; cam.sensor_width=36; cam.shift_x=shift_x; cam.shift_y=shift_y
    o=bpy.data.objects.new('c',cam); o.location=(0,-3.2,z); o.rotation_euler=(math.pi/2,0,0); C.objects.link(o); S.camera=o
def render(w,h):
    r=S.render; r.engine='CYCLES'; r.resolution_x=w; r.resolution_y=h; r.resolution_percentage=pct; r.filepath=out; r.image_settings.file_format='PNG'
    c=S.cycles; c.device='CPU'; c.samples=spp; c.use_adaptive_sampling=True; c.adaptive_threshold=.03; c.use_denoising=True; c.max_bounces=7; c.transmission_bounces=6; c.caustics_refractive=False; c.caustics_reflective=False; c.sample_clamp_indirect=4
    S.view_settings.view_transform='Standard' if glow else 'AgX'
    if not glow: S.view_settings.look='AgX - Medium High Contrast'
    if night: S.view_settings.exposure=.75
    bpy.ops.render.render(write_still=True)
if era=='stand': # the cabinet alone, to put into the Gulf's 70s photo (light.py): there the set is 340 of 1344 pixels wide, its feet 222 below the eye
    stand(); u=340/K; w=S.world=bpy.data.worlds.new('w'); w.use_nodes=True; w.node_tree.nodes['Background'].inputs[0].default_value=(.8,.75,.7,1); w.node_tree.nodes['Background'].inputs[1].default_value=.35
    area((-2.6,-2.2,1.6),(0,0,.1),1.4,75,(1,.95,.88)); area((0,-3.4,1.6),(0,0,.1),2.5,20,(1,.95,.9))
    camera(UP+222/u,0,0,1344/u); S.render.film_transparent=True; render(2688,1512); sys.exit()
W=.62 if era=='70' else .5 # how far behind the front of the set the wall is
def wall(m,z0,z1,y=W,uv=lambda v,n:(v[0],v[2])): return obj('wall',[(-3.2,y,z0),(3.2,y,z0),(3.2,y,z1),(-3.2,y,z1)],[(0,1,2,3)],m,uv)
# the rest of the room, out of sight: it only bounces light
rest=mat('rest',{'70':(.5,.36,.24),'80':(.5,.52,.48),'90':(.62,.56,.48)}[era],.9)
for v in ([(-3.2,W,-1.2),(-3.2,-5,-1.2),(-3.2,-5,2.4),(-3.2,W,2.4)],[(3.2,W,-1.2),(3.2,-5,-1.2),(3.2,-5,2.4),(3.2,W,2.4)],[(-3.2,W,2.4),(3.2,W,2.4),(3.2,-5,2.4),(-3.2,-5,2.4)],[(-3.2,-5,-1.2),(3.2,-5,-1.2),(3.2,-5,2.4),(-3.2,-5,2.4)]):
    obj('rest',v,[(0,1,2,3)],rest)
if era=='70':
    wall(mat('paper',img='wallpaper.png',scale=(4.2,3.2),rough=.75,noise=60,bstr=.1,sat=.82,val=.72),.44,2.4)
    wall(mat('zel',img='zellige.png',bump='zellige_h.png',scale=(1.75,1.75),rough=.16,coat=.4,bstr=.5,bdist=.003,sat=.85,val=.8),0,.40,W-.012)
    pl=mat('plaster',(.78,.72,.6),.7,noise=40,bstr=.2); box(-3.2,3.2,W-.05,W,.395,.45,pl,.012); box(-3.2,3.2,W-.03,W,0,.035,mat('dark',(.05,.04,.035),.3),.005)
    obj('floor',[(-3.2,-5,0),(3.2,-5,0),(3.2,W,0),(-3.2,W,0)],[(0,1,2,3)],mat('cem',img='cement.png',scale=(3.4,3.4),rough=.32,coat=.25,noise=25,bstr=.08,sat=.8,val=.75),lambda v,n:(v[0],v[1]))
    rg=box(-1.02,.98,-1.75,.12,.0,.014,mat('rug',img='rug.png',scale=(.5,.535),rough=1,sheen=.4,noise=220,bstr=.7,bdist=.006,val=.85),.005,lambda v,n:(v[0]+1.02,v[1]+1.75))
    fr=mat('fringe',(.75,.68,.52),1)
    sd=mat('sed',img='sedari.png',scale=(1.5,1.5),rough=.85,sheen=.5,noise=260,bstr=.3,val=.95); cu=mat('cush',img='cushion.png',scale=(1,1),rough=.85,sheen=.5,noise=260,bstr=.3,val=.8)
    box(-3,-.70,-.16,W-.04,.0,.15,walnut,.012); box(-3,-.69,-.18,W-.05,.15,.40,sd,.05,seg=6)
    for i in range(5): pillow(-.92-i*.43,W-.17,.60,.43,.40,.20,sd if i%2 else cu,-.2,0,0,1.5)
    pillow(-.90,.14,.53,.30,.28,.17,cu,-.42,.25,.1,2.2)
    # tea table
    T=(.69,.16,.30); 
    for k in range(6):
        a=k*math.pi/3+.3; tube([(T[0]+.13*math.cos(a),T[1]+.13*math.sin(a),0),(T[0]+.05*math.cos(a+.5),T[1]+.05*math.sin(a+.5),.15),(T[0]+.13*math.cos(a+1),T[1]+.13*math.sin(a+1),.285)],[.009]*3,(0,0,0),walnut)
    tray(T,.22,brassE); teapot((T[0]-.03,T[1]+.03,T[2]+.002),.17,silver,.15)
    for p in ((.10,-.09),(.0,-.14),(.14,.0),(-.11,-.10)): glass((T[0]+p[0],T[1]+p[1],T[2]+.002),.14,glassM,tea,gold)
    # floor lamp
    P=(.78,.45); lathe([(0,0),(.13,0),(.13,.015),(.05,.03),(.012,.05),(.010,.4),(.02,.43),(.010,.46),(.010,.8)],(*P,0),brass); shade((*P,.70),.18,.115,.22,cloth((.62,.20,.05)),0); bulb((*P,.80),12)
    o=lathe([(0,0),(.13,.0),(.15,.012),(.17,.016)],(-.98,W-.02,.86),copperE,96); o.rotation_euler=(math.pi/2,0,0)
    # slippers and a pouf in front
    lt=mat('leather',(.42,.17,.06),.45,noise=60,bstr=.15); lathe([(0,0),(.17,.0),(.215,.05),(.22,.10),(.17,.15),(.05,.165),(0,.165)],(-.80,-.80,.014),lt,96)
    for k in range(12):
        a=k*math.pi/6; tube([(.215*math.cos(a),.215*math.sin(a),.04),(.225*math.cos(a),.225*math.sin(a),.09),(.17*math.cos(a),.17*math.sin(a),.153),(.02*math.cos(a),.02*math.sin(a),.168)],[.0035]*4,(-.80,-.80,.014),mat('st',(.8,.62,.35),.7))
else:
    if era=='80':
        wall(mat('gloss',(.20,.36,.36),.3,noise=9,bstr=.15,bdist=.01,coat=.2),-1.2,.36); wall(mat('cream',(.66,.58,.44),.7,noise=14,bstr=.2,bdist=.01),.36,2.4); box(-3.2,3.2,W-.008,W,.352,.37,mat('line',(.16,.09,.05),.4),.002)
        wd,F=mat('side',img='walnut.png',scale=(.55,.9),rough=.32,coat=.5,val=.95),-.16
    else:
        wall(mat('cream9',(.74,.66,.54),.75,noise=30,bstr=.15,bdist=.006),-1.2,2.4)
        wd,F=mat('oak',img='oak.png',scale=(.5,.9),rough=.4,coat=.3,val=.86,sat=.85),-.16
        gb=mat('gebs',(.84,.80,.72),.75); g=wall(gb,.0,1); bpy.data.objects.remove(g)
        # carved frieze high on the wall, and a round-arched plaster frame behind the set
        nx,nz=1400,90; im=bpy.data.images.load(BUILD+'gebs.png'); px=list(im.pixels); iw,ih=im.size; z0,z1=.90,1.12; v=[];f=[]
        for j in range(nz+1):
            for i in range(nx+1):
                x=-1.8+3.6*i/nx; u=(x/.44)%1; h=px[(min(ih-1,int(j/nz*(ih-1)))*iw+int(u*(iw-1)))*4]; v.append((x,W-.004-.022*h,z0+(z1-z0)*j/nz))
        for j in range(nz):
            for i in range(nx): q=j*(nx+1)+i; f.append((q,q+1,q+nx+2,q+nx+1))
        obj('gebs',v,f,gb,None,True); box(-3.2,3.2,W-.05,W,.865,.90,gb,.012)
    # the long piece of furniture
    box(-3,3,F-.02,W-.01,-.035,0,wd,.007); box(-3,3,F+.02,W-.02,-1.2,-.035,wd,0)
    kn=brass if era=='80' else silver
    n=5; wdt=.92
    for i in range(-3,4):
        x=i*wdt
        for a,b,top in ((x-.45,x+.45,True),(x-.45,x-.006,False),(x+.006,x+.45,False)):
            z1,z0=(-.052,-.215) if top else (-.23,-.95); box(a,b,F,F+.03,z0,z1,wd,.006)
            if era=='80':
                fm=.028; box(a+fm,b-fm,F-.005,F+.01,z0+fm,z1-fm,wd,.004)
            if top:
                for s in (-.22,.22): lathe([(0,.03),(.013,.028),(.016,.02),(.008,.01),(.012,0)],(x+s,F-.004,-.133),kn,32).rotation_euler=(math.pi/2,0,0)
            else: lathe([(0,.03),(.013,.028),(.016,.02),(.008,.01),(.012,0)],((b-.045) if a<x-.1 else (a+.045),F-.004,-.42),kn,32).rotation_euler=(math.pi/2,0,0)
    if era=='80':
        doily=mat('doily',(.86,.84,.78),.95,bump='engraved.png',bstr=1,bdist=.004,coord='Generated')
        for x,y,r in ((.70,.16,.21),(-.95,.14,.17)): lathe([(0,.003),(r,.003),(r*1.02,0)],(x,y,0),doily,96)
        # lamp
        cer=mat('cer',(.05,.17,.34),.12,coat=1); L=(.74,.33,0); lathe([(0,0),(.075,0),(.08,.02),(.045,.05),(.08,.13),(.10,.2),(.07,.28),(.025,.32),(.02,.38)],L,cer); shade((L[0],L[1],.36),.17,.10,.21,cloth((.50,.32,.16)),60); bulb((L[0],L[1],.45),8)
        tray((.64,.09,.012),.135,silver); teapot((.655,.11,.014),.15,silver,math.pi-.3)
        for p in ((.085,-.03),(.035,-.09),(-.06,-.085)): glass((.64+p[0],p[1]+.09,.014),.12,glassM,tea,gold)
        # vase of plastic roses
        lathe([(0,0),(.05,0),(.075,.06),(.07,.14),(.035,.2),(.05,.24)],(-.95,.14,.004),mat('vase',(.70,.66,.60),.15,coat=1)); red=mat('rose',(.55,.02,.04),.55); grn=mat('leaf',(.04,.16,.05),.5)
        for k in range(11):
            a=k*2.4; r=.03+.011*k; x,y,z=-.95+r*math.cos(a),.14+r*math.sin(a),.44-.010*k+.02*math.sin(k*5)
            tube([(-.95,.14,.2),(-.95+r*.5*math.cos(a),.14+r*.5*math.sin(a),.32),(x,y,z)],[.003]*3,(0,0,0),grn); q=.034
            for s in (1,.72,.45): o=lathe([(0,-.6*q*s),(q*.7*s,-.4*q*s),(q*s,.15*q),(q*.86*s,.6*q),(q*.7*s,.45*q),(q*.5*s,-.1*q)],(x,y,z),red,24); o.rotation_euler=(.5*math.sin(a),.5*math.cos(a),k)
            lathe([(0,0),(.022,.01),(.0,.03)],(x-.02,y-.01,z-.04),grn,8)
        # copper plate on the wall, wooden clock-like frame of a mirror
        for x,r in ((.66,.15),(-.98,.13)): 
            o=lathe([(0,0),(r*.75,.0),(r*.86,.012),(r,.016)],(x,W-.02,.80),copperE,96); o.rotation_euler=(math.pi/2,0,0)
        # radio cassette
        bk=mat('bk',(.03,.03,.032),.35); sl=mat('sl',(.55,.55,.56),.3,1); X=.95; box(X,X+.42,.02,.14,.004,.22,sl,.012); 
        for s in (.10,.32): o=lathe([(0,.0),(.055,.004),(.068,.01),(.074,.006)],(X+s,.018,.085),bk,64); o.rotation_euler=(math.pi/2,0,0)
        box(X+.17,X+.25,.012,.03,.03,.12,bk,.003); box(X+.03,X+.39,.012,.03,.165,.20,bk,.003); tube([(X+.04,.08,.21),(X+.05,.08,.28),(X+.37,.08,.28),(X+.38,.08,.21)],[.007]*4,(0,0,0),bk)
    else:
        cm=mat('cur',img='curtain.png',scale=(1.5,1.5),rough=.38,sheen=.6,sat=.95,val=1.0)
        for x0,x1 in ((-1.75,-.90),(.92,1.75)): curtain(x0,x1,W-.13,-.0,.98,cm,int(9*(x1-x0)))
        box(-3,3,W-.16,W-.10,.93,.99,mat('pel',(.45,.28,.10),.4,.6),.012)
        L=(.74,.31,0); lathe([(0,0),(.085,0),(.085,.02),(.03,.045),(.02,.08),(.05,.12),(.05,.17),(.02,.21),(.016,.33)],L,brass); shade((L[0],L[1],.32),.165,.115,.22,cloth((.50,.42,.30)),0); bulb((L[0],L[1],.42),7,(1,.68,.38))
        tray((.645,.08,.012),.14,silver); teapot((.66,.10,.014),.155,silver,math.pi-.3)
        for p,c in (((.09,-.03),(.05,.3,.12)),((.035,-.095),(.45,.03,.05)),((-.065,-.085),(.04,.10,.4))): glass((.645+p[0],p[1]+.08,.014),.125,mat('cg',c,.03,trans=1),mat('cg2',c,.1,trans=1),gold)
        # VHS tapes, spines out
        z=0.0
        for k in range(5):
            dx=random.uniform(-.012,.012); box(-.99+dx,-.74+dx,.02,.16,z,z+.031,mat('v%d'%k,(.02,.02,.022),.4),.002); box(-.965+dx,-.80+dx,.0185,.03,z+.006,z+.025,mat('lb%d'%k,[(.75,.72,.62),(.62,.1,.1),(.75,.72,.62),(.1,.22,.5),(.7,.55,.15)][k],.7),0); z+=.0325
        lathe([(0,0),(.04,0),(.02,.015),(.03,.03),(.075,.06),(.085,.075),(.08,.075),(.07,.062),(0,.045)],(-.86,.09,z),mat('cry',(.95,.97,1),.03,trans=1),16,smooth=False)
        fr=mat('frame',(.75,.50,.18),.35,1,noise=50,bstr=.5,bdist=.01)
        o=lathe([(.13,.0),(.135,.02),(.155,.03),(.175,.018),(.18,.0)],(.67,W-.004,.76),fr,96); o.rotation_euler=(math.pi/2,0,0); o=lathe([(0,.004),(.135,.004)],(.67,W-.004,.76),mat('mir',(.9,.9,.9),.02,1),64,sub=False); o.rotation_euler=(math.pi/2,0,0)
# ---- the set itself, unseen, so that it casts its shadow and blocks the light
hgt={'70':.62,'80':.62,'90':.73}[era]; z0=UP+(.04*K if era=='70' else .009)
if era=='70': stand()
p=box(-.5*K,.5*K,0,.36,z0,UP+hgt*K,mat('tv',(.05,.04,.035),.5),.01); p.visible_camera=False
# ---- light
wd_=bpy.data.worlds.new('w'); S.world=wd_; wd_.use_nodes=True; bg=wd_.node_tree.nodes['Background']; bg.inputs[1].default_value=0
if light=='day': area((-2.6,-2.4,1.5),(0,.2,.2),1.3,95,(1,.93,.82),1.5); area((0,-3.6,1.6),(0,.3,.3),2.5,26,(.82,.9,1))
elif night: area((-2.8,-2.6,1.7),(0,.2,.2),1.6,17,(.46,.60,1)); area((0,-3.4,1.9),(0,.3,.2),2.5,{'70':20,'80':17,'90':12}[era],(1,.76,.52))
else:
    top=UP+hgt*K
    area((-.1*K,-.02,UP+.38*K),(-.1,-2,.18),.7*K,26,(1,1,1),.5*K)            # the screen, lighting what is in front of it
    for x in (-.51*K,.51*K): area((x,.20,UP+.36*K),(x*3,.52,UP+.40*K),.3*K,3.2,(1,1,1),.5*K)    # and its shine around the cabinet
    area((0,.25,top+.02),(0,.52,1.3),.9,3.6,(1,1,1),.2)
# ---- camera
camera(.55,0,(.275-.55)/2.4,2.4); render(2400,1450)
