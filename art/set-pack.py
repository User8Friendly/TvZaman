# Turns the renders of the sets (art/build/set-*.png) into the site's pictures. See README.md here.
import os,sys,glob
import numpy as np
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); rng=np.random.default_rng(1)
for f in sys.argv[1:] or sorted(glob.glob(HERE+'/build/set-*.png')):
    im=Image.open(f).convert('RGBA'); a=np.asarray(im).copy(); h,w=a.shape[:2]; wide='-wide-' in f
    u=w/112; y=np.arange(h)[:,None]; x=np.arange(w)[None]; feet=h-6*u
    # below the feet, and out to the sides, only the shadow is left: it fades out, as the room has its own
    fade=np.clip(1-(y-feet)/(3.6*u),0,1)**1.3; side=np.clip(np.minimum(x,w-1-x)/(6*u),0,1)
    low=(y>feet-8*u)
    k=np.where(y>feet+.3*u,fade,1)*np.where(low&((x<5.6*u)|(x>w-5.6*u)),side**2,1)
    a[...,3]=(a[...,3]*k).astype('uint8')
    n=rng.normal(0,2.2,(h,w,1)); a[...,:3]=np.clip(a[...,:3]+n,0,255) # the grain of the photos
    out=HERE+'/../public/img/'+os.path.basename(f)[:-3]+'webp'; Image.fromarray(a).save(out,quality=86,alpha_quality=90,method=6); print(out,os.path.getsize(out)//1024,'KB')
