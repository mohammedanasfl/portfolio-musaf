"""Measure the overlay's exact per-pixel opacity from every frame of all clips, then invert it.
Model: out = A*255 + (1-A)*bg. For each pixel, A = sum((out-bg)(255-bg)) / sum((255-bg)^2),
with bg from an inpaint of the area, weighting frames whose surroundings are smooth."""
import cv2, numpy as np, sys, os
S='/private/tmp/claude-503/s/699528611433/scratchpad'
sys.argv=['x',S+'/star_alpha.npy','/tmp/x']
exec(open('/Users/anas/Documents/chat/musaf/tools/remove_sparkle.py').read().split("def process")[0])
X0,Y0,W=1680,840,120
def read(p):
    cap=cv2.VideoCapture(p); fr=[]
    while True:
        ok,f=cap.read()
        if not ok: break
        fr.append(f)
    return fr
clips={n:read(f'/Users/anas/Documents/chat/musaf/flow-kit/clips/{n}.mp4') for n in range(1,6)}
M=np.zeros((W,W),np.float32); M[864-Y0:864-Y0+72,1704-X0:1704-X0+72]=star(72)
hole=cv2.dilate((M>0.01).astype(np.uint8),np.ones((13,13),np.uint8))
# Per-pixel weighted linear fit of out against bg, per channel: out = k + (1-A)*bg.
# Fit each clip on its own (the mark shifts ~2px between clips), with the pooled stats as a prior.
def stats(fr):
    st=[np.zeros((W,W,1))]+[np.zeros((W,W,3)) for _ in range(4)]
    for f in fr:
        P=f[Y0:Y0+W,X0:X0+W].astype(np.float64)
        bg=cv2.inpaint(P.astype(np.uint8),hole*255,7,cv2.INPAINT_TELEA).astype(np.float64)
        g=P.mean(2); tex=float((g-cv2.GaussianBlur(g,(0,0),3))[hole==0].std())
        w=1.0/(1.0+tex**2)
        for i,v in enumerate((np.ones_like(bg[:,:,:1]),bg,P,bg*bg,bg*P)): st[i]+=w*v
    return st
per={n:stats(fr) for n,fr in clips.items()}
pool=[sum(per[n][i] for n in per) for i in range(5)]
m3=hole[:,:,None].astype(bool)
def solve(st):
    Sw,Sx,Sy,Sxx,Sxy=st
    mx=Sx/Sw; my=Sy/Sw; vx=Sxx/Sw-mx*mx; cxy=Sxy/Sw-mx*my
    slope=np.clip(cxy/np.maximum(vx,1e-3),0.3,1.0).mean(2,keepdims=True)
    k=my-slope*mx
    return np.where(m3,slope,1.0), np.where(m3,k,0.0)
fitc={}
for n in per:
    r=0.25*per[n][0].sum()/pool[0].sum()
    fitc[n]=solve([per[n][i]+r*pool[i] for i in range(5)])
OUT=S+'/film/clean'
for n,fr in clips.items():
    slope,k=fitc[n]
    Ae=1-slope[:,:,0]
    edge=((Ae>0.02)&(Ae<0.24)).astype(np.uint8)
    edge=cv2.dilate(edge,np.ones((3,3),np.uint8))*255
    os.makedirs(f'{OUT}/{n}',exist_ok=True)
    for i,f in enumerate(fr):
        P=f[Y0:Y0+W,X0:X0+W].astype(np.float32)
        R=np.clip((P-k)/slope,0,255).astype(np.uint8)
        f[Y0:Y0+W,X0:X0+W]=cv2.inpaint(R,edge,3,cv2.INPAINT_TELEA)
        cv2.imwrite(f'{OUT}/{n}/{i:03d}.png',f)
rows=[]
for n in range(1,6):
  for i in (5,50,90):
    o=cv2.imread(f'{OUT}/{n}/{i:03d}.png'); rows.append(cv2.resize(o[820:980,1650:1810],(160,160)))
cv2.imwrite(S+'/film/cleancheck.png',np.vstack([np.hstack(rows[k:k+3]) for k in range(0,15,3)]))
