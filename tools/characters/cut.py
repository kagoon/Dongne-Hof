import cv2, numpy as np, json, sys
from PIL import Image
SHEETS=[('/mnt/user-data/uploads/f3a13a16-image.png','c',1.0),('/mnt/user-data/uploads/7bab1a98-image.png','c',1.0),
        ('/mnt/user-data/uploads/79106f11-image.png','c',1.0),('/mnt/user-data/uploads/6ceab5f0-image.png','s',None)]
out=[]; n=0
for path,kind,scale in SHEETS:
    img=cv2.imread(path, cv2.IMREAD_COLOR); h,w=img.shape[:2]
    # 배경: 테두리에서 시작해 흰색에 가까운 영역만 번져 나간다(캐릭터 안쪽의 흰 옷·눈은 외곽선에 막혀 남는다)
    near=(img.min(axis=2)>=208).astype(np.uint8)
    lab_n,lab=cv2.connectedComponents(near,connectivity=4)
    border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    bg=np.isin(lab,list(border))
    fg=(~bg).astype(np.uint8)
    fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    blob=cv2.dilate(fg,np.ones((13,13),np.uint8))
    k,labels,stats,cent=cv2.connectedComponentsWithStats(blob,connectivity=8)
    comps=[(i,stats[i]) for i in range(1,k) if stats[i][cv2.CC_STAT_AREA]>6000]
    # 줄 → 왼쪽부터
    comps.sort(key=lambda c:c[1][1]+c[1][3]/2)
    rows=[]; 
    for c in comps:
        cy=c[1][1]+c[1][3]/2
        if rows and abs(rows[-1][0]-cy)<90: rows[-1][1].append(c)
        else: rows.append([cy,[c]])
    ordered=[c for _,r in rows for c in sorted(r,key=lambda c:c[1][0])]
    print(path.split('/')[-1], 'found', len(ordered), [len(r[1]) for r in rows])
    staff=['m1','m2','a1','a2']
    med=float(np.median([st[3] for _,st in ordered]))
    for j,(i,st) in enumerate(ordered):
        m=((labels==i)&(fg>0)).astype(np.uint8)
        ys,xs=np.where(m>0); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
        rgb=cv2.cvtColor(img[y0:y1,x0:x1],cv2.COLOR_BGR2RGB)
        a=cv2.erode(m[y0:y1,x0:x1],np.ones((3,3),np.uint8))*255
        a=cv2.GaussianBlur(a,(0,0),0.6)
        rgba=np.dstack([rgb,a])
        ch=y1-y0
        s=212.0/med if kind=='c' else 214.0/ch*(1.0 if j<2 else 0.98)
        if s!=1.0:
            # 알파를 곱한 채로 줄여야 가장자리에 흰 테두리가 안 생긴다
            pm=rgba.astype(np.float32); pm[...,:3]*=pm[...,3:]/255
            pm=cv2.resize(pm,(max(1,round((x1-x0)*s)),max(1,round(ch*s))),interpolation=cv2.INTER_AREA)
            al=np.clip(pm[...,3:],1e-3,255); pm[...,:3]=pm[...,:3]/al*255
            rgba=np.clip(pm,0,255).astype(np.uint8)
        if kind=='c': n+=1; cid='c%02d'%n
        else: cid=staff[j]
        Image.fromarray(rgba,'RGBA').save(f'cut_{cid}.png'); out.append(cid)
print(len(out), out)
json.dump(out,open('ids.json','w'))
