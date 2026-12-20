# 여러 캐릭터의 걷기 4컷이 줄마다 들어 있는 시트 → rows[r] = [프레임 4개(RGBA, 원본 크기)]
import cv2, numpy as np
def cut_grid(path):
    img=cv2.imread(path, cv2.IMREAD_COLOR)
    near=(img.min(axis=2)>=208).astype(np.uint8)
    _,lab=cv2.connectedComponents(near,connectivity=4)
    border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    fg=(~np.isin(lab,list(border))).astype(np.uint8)
    fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((2,2),np.uint8))
    def bands(proj, n):
        on=proj>0; runs=[]; st=None
        for i,v in enumerate(on):
            if v and st is None: st=i
            if not v and st is not None: runs.append([st,i]); st=None
        if st is not None: runs.append([st,len(on)])
        # 너무 가까운 조각은 합치고(머리카락 끝 등), 큰 덩어리 n개만 남긴다
        merged=[]
        for r in runs:
            if merged and r[0]-merged[-1][1]<=1: merged[-1][1]=r[1]
            else: merged.append(r)
        merged.sort(key=lambda r:r[1]-r[0], reverse=True)
        return sorted(merged[:n])
    xb=bands(fg.sum(axis=0),4)
    out=[]
    for y0,y1 in bands(fg.sum(axis=1),10):
        fr=[]
        for x0,x1 in xb:
            m=fg[y0:y1,x0:x1]; ys,xs=np.where(m>0)
            if len(ys)==0: continue
            cy0,cy1,cx0,cx1=ys.min(),ys.max()+1,xs.min(),xs.max()+1
            rgb=cv2.cvtColor(img[y0+cy0:y0+cy1,x0+cx0:x0+cx1],cv2.COLOR_BGR2RGB); a=m[cy0:cy1,cx0:cx1]*255
            fr.append(np.dstack([rgb,a]))
        out.append(fr)
    return out
if __name__=='__main__':
    import sys
    for p in sys.argv[1:]:
        rows=cut_grid(p); print(p.split('/')[-1], len(rows), [len(r) for r in rows], 'h≈', int(np.median([f.shape[0] for r in rows for f in r])))
