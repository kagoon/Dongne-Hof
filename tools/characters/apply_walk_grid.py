# 줄마다 한 캐릭터의 걷기 4컷이 들어 있는 저해상도 시트를 적용한다.
# 그림이 작아서(약 65px) 2배로만 키워 저장하고, 나머지 배율은 그릴 때 곱한다(walk 프레임의 s).
import cv2, numpy as np, json, os
from PIL import Image
from cut_walk_grid import cut_grid
PLAN=[('/mnt/user-data/uploads/94b1a62d-image.png',[None,'c02','c03','c04','c05','c06','c07','c08','c09','c10']),   # c01 은 고해상도 그림이 이미 있음
      ('/mnt/user-data/uploads/9f8e05ab-image.png',['c12','c13','c14','c15','c16','c17','c18','c19','c20','c21']),
      ('/mnt/user-data/uploads/b37b8575-image.png',['c23','c24','c25','c26','c27','c28','c29','c30',None,'c11'])]   # 9번째 줄은 짝이 되는 캐릭터가 없음
UP=2
walk=json.load(open('walk.json')) if os.path.exists('walk.json') else {}
for path,ids in PLAN:
    for cid,frames in zip(ids,cut_grid(path)):
        if not cid: continue
        outs=[]
        for f in frames:
            a=cv2.erode(f[...,3],np.ones((3,3),np.uint8))            # 흰 테두리 1px 깎기
            pm=np.dstack([f[...,:3],a]).astype(np.float32); pm[...,:3]*=pm[...,3:]/255
            pm=cv2.resize(pm,(f.shape[1]*UP,f.shape[0]*UP),interpolation=cv2.INTER_CUBIC)
            al=np.clip(pm[...,3:],1e-3,255); pm[...,:3]=pm[...,:3]/al*255
            rgba=np.clip(pm,0,255).astype(np.uint8)
            rgba[...,3]=np.where(rgba[...,3]>110,255,np.where(rgba[...,3]<40,0,rgba[...,3]))   # 가장자리를 또렷하게
            ys,xs=np.where(rgba[...,3]>0); rgba=rgba[ys.min():ys.max()+1,xs.min():xs.max()+1]
            outs.append(rgba)
        stand=Image.open(f'cut_{cid}.png').height
        s=stand/float(np.median([o.shape[0] for o in outs]))
        for j,o in enumerate(outs): Image.fromarray(o,'RGBA').save(f'cut_{cid}_w{j}.png')
        walk[cid]={'face':'left','n':4,'s':round(s,3)}
json.dump(walk,open('walk.json','w')); print(len(walk),'characters with walk frames', {k:v.get('s',1) for k,v in list(walk.items())[:4]})
