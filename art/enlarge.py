# Doubles the size of the room photos (1344x756) with Real-ESRGAN: python art/enlarge.py model.onnx gulf-80 ...
# The model is real_esrgan_x2.onnx from huggingface.co/SceneWorks/real-esrgan-onnx.
import os,sys
import numpy as np,onnxruntime as o
from PIL import Image
HERE=os.path.dirname(os.path.abspath(__file__)); os.makedirs(HERE+'/build',exist_ok=True)
s=o.InferenceSession(sys.argv[1]); i=s.get_inputs()[0]
def up(im,T=256,P=16):
    a=np.pad(np.asarray(im),((P,P+T),(P,P+T),(0,0)),'reflect');h,w=im.height,im.width;out=np.zeros((h*2+2*T,w*2+2*T,3),'uint8');S=T-2*P
    for y in range(0,h,S):
        for x in range(0,w,S):
            t=a[y:y+T,x:x+T].astype('float32').transpose(2,0,1)[None]/255
            r=s.run(None,{i.name:t})[0][0].transpose(1,2,0);r=(r.clip(0,1)*255+.5).astype('uint8')
            out[y*2:y*2+2*S,x*2:x*2+2*S]=r[2*P:2*P+2*S,2*P:2*P+2*S]
    return Image.fromarray(out[:h*2,:w*2])
for n in sys.argv[2:]:
    im=Image.open(f'{HERE}/photos/{n}.jpg').convert('RGB'); u=up(im)
    # keep some of the picture's own grain, so it doesn't look like plastic
    Image.blend(u,im.resize(u.size,Image.LANCZOS),.25).save(f'{HERE}/build/{n}-big.png')
