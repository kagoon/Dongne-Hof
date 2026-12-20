# 모션 시트(4칸 × 여러 줄) → 캐릭터별 모션 아틀라스.
# 사용: cd cuts && python3 ../cut_motion.py <캐릭터ID> [시트 폴더 이름]
#   ../sheets/<ID>/motions.json 에 시트별 구성을 적는다:
#   { "face": "right", "sheets": [ ["1_breathe_look.png", [["breathe",6],["look",6]]], ... ] }
#   칸은 왼쪽 위부터 차례로 읽고, 적힌 컷 수만큼 그 모션에 넣는다.
# 결과: motions_<ID>.webp / motions_<ID>.json (게임의 assets/characters/motions/ 로 복사),
#       cut_<ID>.png(서 있는 그림), cut_<ID>_w*.png(걷기) → 기존 아틀라스(atlas.py)용
import cv2, numpy as np, json, sys, os
from PIL import Image
cid=sys.argv[1]; src=f'../sheets/{sys.argv[2] if len(sys.argv)>2 else cid}'   # 둘째 인자: 다른 캐릭터의 시트를 빌려 쓸 때
spec=json.load(open(f'{src}/motions.json')); COLS=4; STAND=208
ANCHOR={'walk':'head','stagger':'hip'}     # 나머지는 발 중심
DUR={'primp':1.8,'sip':2.5,'breathe':3,'blink':.45,'look':2,'walk':.88,'cheers':1.5,'laugh':1.5,'drink':2.5,'doze':4,'stagger':2}

def cells(path):
    """칸마다 캐릭터 덩어리를 찾아 (RGBA, 원본 높이) 로 돌려준다."""
    img=cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if img.shape[2]==4:
        al=img[...,3:].astype(np.float32)/255; flat=(img[...,:3]*al+255*(1-al)).astype(np.uint8)
    else: flat=img
    H,W=flat.shape[:2]
    near=(flat.min(axis=2)>=208).astype(np.uint8)
    _,lab=cv2.connectedComponents(near,connectivity=4)
    border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
    fg=(~np.isin(lab,list(border))).astype(np.uint8)
    fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    k,labels,stats,cent=cv2.connectedComponentsWithStats(fg,connectivity=8)
    rows=round(H/(W/COLS*4/3)); cw,ch=W/COLS,H/rows
    out=[]
    for r in range(rows):
        for c in range(COLS):
            ids=[i for i in range(1,k) if stats[i][cv2.CC_STAT_AREA]>40 and int(cent[i][0]//cw)==c and int(cent[i][1]//ch)==r]
            if not ids: out.append(None); continue
            m=np.isin(labels,ids).astype(np.uint8); ys,xs=np.where(m>0); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
            # 다리 사이처럼 몸에 둘러싸여 남은 흰 배경을 지운다(아래쪽 45%만: 위쪽의 맥주 거품·눈 흰자는 건드리지 않는다)
            cut=y0+int((y1-y0)*.55); gap=(near[cut:y1,x0:x1]>0)&(m[cut:y1,x0:x1]>0)
            gk,gl,gs,_=cv2.connectedComponentsWithStats(gap.astype(np.uint8),connectivity=8)
            for gi in range(1,gk):
                if gs[gi][cv2.CC_STAT_AREA]>25: m[cut:y1,x0:x1][gl==gi]=0
            rgb=cv2.cvtColor(flat[y0:y1,x0:x1],cv2.COLOR_BGR2RGB)
            a=cv2.GaussianBlur(cv2.erode(m[y0:y1,x0:x1],np.ones((3,3),np.uint8))*255,(0,0),0.6)
            out.append(np.dstack([rgb,a]))
    return out

def shrink(rgba,s):
    pm=rgba.astype(np.float32); pm[...,:3]*=pm[...,3:]/255
    pm=cv2.resize(pm,(max(1,round(rgba.shape[1]*s)),max(1,round(rgba.shape[0]*s))),interpolation=cv2.INTER_AREA)
    al=np.clip(pm[...,3:],1e-3,255); pm[...,:3]=pm[...,:3]/al*255
    return np.clip(pm,0,255).astype(np.uint8)

def anchor(rgba,kind):
    h=rgba.shape[0]; a=rgba[...,3].astype(np.float32)
    if kind=='foot':
        cols=np.where(a[int(h*.93):].max(axis=0)>60)[0]
        return int(round((cols.min()+cols.max())/2)) if len(cols) else rgba.shape[1]//2
    band=a[int(h*.10):int(h*.35)] if kind=='head' else a[int(h*.50):int(h*.68)]
    cols=band.sum(axis=0); return int(round((cols*np.arange(len(cols))).sum()/max(1,cols.sum())))

motions={}; report=[]
for fname,parts in spec['sheets']:
    cs=cells(f'{src}/{fname}')
    # 시트마다 그려진 크기가 조금씩 다르다 → 그 시트에서 똑바로 선 컷(가장 큰 키들)의 높이를 기준 키에 맞춘다
    hs=sorted(c.shape[0] for c in cs if c is not None); s=STAND/float(np.median(hs[-4:]))
    report.append((fname,len([c for c in cs if c is not None]),round(s,3)))
    i=0
    for name,n in parts:
        fr=[]
        for c in cs[i:i+n]:
            assert c is not None, f'{fname}: {name} 칸이 비어 있어요'
            r=shrink(c,s); fr.append((r,anchor(r,ANCHOR.get(name,'foot'))))
        motions[name]=fr; i+=n

# 아틀라스
W=1024; x=y=rowh=0; pad=2; meta={}; place=[]
for name,fr in motions.items():
    meta[name]={'dur':DUR[name],'frames':[]}
    for r,ax in fr:
        h,w=r.shape[:2]
        if x+w+pad>W: x=0; y+=rowh+pad; rowh=0
        meta[name]['frames'].append({'x':x,'y':y,'w':w,'h':h,'ax':ax}); place.append((r,x,y)); x+=w+pad; rowh=max(rowh,h)
atlas=Image.new('RGBA',(W,y+rowh),(0,0,0,0))
for r,px,py in place: atlas.paste(Image.fromarray(r,'RGBA'),(px,py))
import hashlib, glob
for old in glob.glob(f'motions_{cid}.*.webp'): os.remove(old)
atlas.save(f'motions_{cid}.webp',quality=92,method=6)
ver=hashlib.sha1(open(f'motions_{cid}.webp','rb').read()).hexdigest()[:10]; os.replace(f'motions_{cid}.webp',f'motions_{cid}.{ver}.webp')
# 그림 이름에 내용 해시(배포 중에 좌표와 그림이 섞이지 않게), 게임은 크기(w,h)도 확인한다
json.dump({'image':f'{cid}.{ver}.webp','w':atlas.size[0],'h':atlas.size[1],'scale':0.5,'face':spec['face'],'motions':meta},open(f'motions_{cid}.json','w'),separators=(',',':'))
# 기존 아틀라스용: 서 있는 그림 + 걷기
Image.fromarray(motions['breathe'][0][0],'RGBA').save(f'cut_{cid}.png')
walk=json.load(open('walk.json'))
if 'walk' in motions:
    for j,(r,_) in enumerate(motions['walk']): Image.fromarray(r,'RGBA').save(f'cut_{cid}_w{j}.png')
    walk[cid]={'face':spec['face'],'n':len(motions['walk']),'standFace':spec['face']}
else: walk.pop(cid,None)      # 걷기 그림이 없으면 서 있는 그림을 통통 튀겨서 걷는다
json.dump(walk,open('walk.json','w'))
print(report); print({k:len(v) for k,v in motions.items()}, atlas.size, os.path.getsize(f'motions_{cid}.{ver}.webp')//1024,'KB')
# 확인용 한 장
sheet=Image.new('RGBA',atlas.size,(90,59,38,255)); sheet.alpha_composite(atlas); sheet.convert('RGB').save(f'/tmp/motions_{cid}.png')
