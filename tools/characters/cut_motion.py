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
CELL=spec.get('anchor')      # [x, y]: 칸 안에서 발이 놓이는 점(예: 384×512 칸의 [192, 466]). 없으면 컷마다 발·머리를 찾아 맞춘다
ANCHOR={'walk':'head','stagger':'hip'}     # 나머지는 발 중심
DUR={'sway':3.1,'sit':0.9,'seat':2.7,'lapel':1.4,'bow':1.5,'order':2.0,'guide':1.8,'carry':0.96,'serve':1.6,'polish':2.0,'sleeve':1.4,'hair':1.4,'sigh':1.8,'watch':1.7,'wink':1.0,'flower':1.6,'heart':1.6,'wave':1.4,'primp':1.8,'fold':2.6,'sip':2.5,'wine':3,'eat':2.5,'breathe':3,'blink':.45,'look':2,'walk':.88,'cheers':1.5,'laugh':1.5,'drink':2.5,'doze':4,'stagger':2}

def defringe(rgb,alpha,solid=250,rounds=8):
    """반투명한 가장자리 픽셀의 색을 안쪽(완전히 불투명한 곳)의 색으로 바꾼다.
    배경을 지운 그림은 가장자리 픽셀에 원래 배경색(흰색)이 섞여 있어서, 어두운 바닥 위에 올리면 흰 테두리로 보인다."""
    known=(alpha>=solid).astype(np.float32); col=rgb.astype(np.float32)*known[...,None]
    for _ in range(rounds):
        w=cv2.blur(known,(3,3)); c=cv2.blur(col,(3,3))
        grow=(known==0)&(w>0)
        col[grow]=c[grow]/w[grow][:,None]; known[grow]=1
    out=rgb.copy(); edge=(alpha<solid)&(known>0); out[edge]=np.clip(col[edge],0,255).astype(np.uint8)
    return out

def cells(path, rows=None):
    """칸마다 캐릭터 덩어리를 찾아 RGBA 로 돌려준다."""
    img=cv2.imread(path, cv2.IMREAD_UNCHANGED)
    has_alpha=img.shape[2]==4 and (img[...,3]<10).mean()>0.3      # 배경이 실제로 투명한 그림
    if has_alpha:
        e=img[...,3]; edge=np.concatenate([e[0],e[-1],e[:,0],e[:,-1]])
        messy=(edge<10).mean()<0.9      # 투명하긴 한데 배경에 흰 얼룩·무늬가 남아 있는 그림
    if img.shape[2]==4:
        al=img[...,3:].astype(np.float32)/255; flat=(img[...,:3]*al+255*(1-al)).astype(np.uint8)
    else: flat=img
    H,W=flat.shape[:2]
    near=(flat.min(axis=2)>=208).astype(np.uint8)
    if has_alpha:
        # 그림에 들어 있는 투명 정보를 그대로 쓴다(흰색을 다시 지우지 않는다 → 흰 옷·거품·하이라이트가 깎이지 않는다)
        alpha=img[...,3].copy(); fg=(alpha>128).astype(np.uint8)
        if messy:
            # 남은 배경(반투명 얼룩 + 불투명한 흰 바탕)을 한꺼번에 걷어낸다: 가장자리와 이어진 '투명하거나 흰' 영역이 배경
            cand=((alpha<128)|(near>0)).astype(np.uint8)
            _,lab=cv2.connectedComponents(cand,connectivity=4)
            border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
            fg=(~np.isin(lab,list(border))).astype(np.uint8)
            alpha=np.where(fg>0,255,0).astype(np.uint8)
        fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
    else:
        _,lab=cv2.connectedComponents(near,connectivity=4)
        border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
        fg=(~np.isin(lab,list(border))).astype(np.uint8)
        fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8)); alpha=None
    k,labels,stats,cent=cv2.connectedComponentsWithStats(fg,connectivity=8)
    rows=rows or round(H/(W/COLS*4/3)); cw,ch=W/COLS,H/rows      # 칸 비율이 3:4 가 아닌 시트는 motions.json 에 줄 수를 적는다
    out=[]
    for r in range(rows):
        for c in range(COLS):
            ids=[i for i in range(1,k) if stats[i][cv2.CC_STAT_AREA]>40 and int(cent[i][0]//cw)==c and int(cent[i][1]//ch)==r]
            if not ids: out.append(None); continue
            # 몸(가장 큰 덩어리)에서 멀리 떨어진 부스러기는 버린다. 가까이 붙은 것(웃음 표시, 김)은 남긴다.
            big=max(ids,key=lambda i:stats[i][cv2.CC_STAT_AREA]); bx,by,bw,bh=stats[big][:4]; pad=28
            ids=[i for i in ids if i==big or (stats[i][0]<bx+bw+pad and stats[i][0]+stats[i][2]>bx-pad and stats[i][1]<by+bh+pad and stats[i][1]+stats[i][3]>by-pad)]
            m=np.isin(labels,ids).astype(np.uint8); ys,xs=np.where(m>0); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
            if has_alpha:
                # 원본의 투명 경계는 거칠어서(울퉁불퉁) 그대로 쓰면 가장자리가 뜯긴 것처럼 보인다
                # → 절반 이상 불투명한 곳을 몸으로 보고, 한 겹 벗긴 뒤 부드럽게 다듬는다. 색은 원본에서, 가장자리 색은 안쪽 색으로.
                src=alpha[y0:y1,x0:x1]*m[y0:y1,x0:x1]
                body=cv2.morphologyEx((src>128).astype(np.uint8),cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
                a=cv2.GaussianBlur(cv2.erode(body,np.ones((3,3),np.uint8))*255,(0,0),0.8)
                rgb=defringe(cv2.cvtColor(img[y0:y1,x0:x1,:3],cv2.COLOR_BGR2RGB),src,solid=200)   # 몸 안쪽도 살짝 비치는 그림이 있어 기준을 낮춘다
            else:
                # 다리 사이처럼 몸에 둘러싸여 남은 흰 배경을 지운다(아래쪽 45%만: 위쪽의 맥주 거품·눈 흰자는 건드리지 않는다)
                cut=y0+int((y1-y0)*.55); gap=(near[cut:y1,x0:x1]>0)&(m[cut:y1,x0:x1]>0)
                gk,gl,gs,_=cv2.connectedComponentsWithStats(gap.astype(np.uint8),connectivity=8)
                for gi in range(1,gk):
                    if gs[gi][cv2.CC_STAT_AREA]>25: m[cut:y1,x0:x1][gl==gi]=0
                rgb=cv2.cvtColor(flat[y0:y1,x0:x1],cv2.COLOR_BGR2RGB)
                # 흰 바탕 그림: 가장자리 2px 은 배경과 섞여 있으므로 한 겹 벗기고 부드럽게
                a=cv2.GaussianBlur(cv2.erode(m[y0:y1,x0:x1],np.ones((5,5),np.uint8))*255,(0,0),0.8)
            out.append((np.dstack([rgb if has_alpha else defringe(rgb,a),a]), x0-c*cw, y0-r*ch))   # 그림, 칸 안에서의 위치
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
for fname,parts,*opt in spec['sheets']:
    cs=cells(f'{src}/{fname}', opt[0] if opt else None)
    # 넷째 값 [x, y, 선 키]: 이 시트만 칸 기준점으로 자른다(앉기처럼 키가 달라지는 동작은 선 키를 알려 줘야 크기가 맞는다)
    own=opt[1] if len(opt)>1 else None
    # 시트마다 그려진 크기가 조금씩 다르다 → 그 시트에서 똑바로 선 컷(가장 큰 키들)의 높이를 기준 키에 맞춘다
    hs=sorted(c[0].shape[0] for c in cs if c is not None); s=STAND/float(own[2] if own else np.median(hs[-4:]))
    report.append((fname,len([c for c in cs if c is not None]),round(s,3)))
    i=0
    for name,n,*dur in parts:
        if dur: DUR[name]=dur[0]          # motions.json 에 재생 시간(초)을 적으면 그 값을 쓴다
        fr=[]
        for c in cs[i:i+n]:
            assert c is not None, f'{fname}: {name} 칸이 비어 있어요'
            r=shrink(c[0],s)
            if own:
                fr.append((r, int(round((own[0]-c[1])*s)), int(round((own[1]-c[2])*s))))
            elif CELL:   # 칸마다 같은 기준점(발 위치)에 맞춰 그린 시트: 그 기준점을 그대로 쓴다 → 컷이 바뀌어도 몸이 튀지 않는다
                fr.append((r, int(round((CELL[0]-c[1])*s)), int(round((CELL[1]-c[2])*s))))
            else:
                fr.append((r,anchor(r,ANCHOR.get(name,'foot')),None))
        motions[name]=fr; i+=n

# 아틀라스
W=1024; x=y=rowh=0; pad=2; meta={}; place=[]
for name,fr in motions.items():
    meta[name]={'dur':DUR[name],'frames':[]}
    for r,ax,ay in fr:
        h,w=r.shape[:2]
        if x+w+pad>W: x=0; y+=rowh+pad; rowh=0
        f={'x':x,'y':y,'w':w,'h':h,'ax':ax}
        if ay is not None: f['ay']=ay          # 발 기준선까지의 높이(없으면 그림 맨 아래가 발)
        meta[name]['frames'].append(f); place.append((r,x,y)); x+=w+pad; rowh=max(rowh,h)
atlas=Image.new('RGBA',(W,y+rowh),(0,0,0,0))
for r,px,py in place: atlas.paste(Image.fromarray(r,'RGBA'),(px,py))
import hashlib, glob
for old in glob.glob(f'motions_{cid}.*.webp'): os.remove(old)
atlas.save(f'motions_{cid}.webp',quality=92,method=6)
ver=hashlib.sha1(open(f'motions_{cid}.webp','rb').read()).hexdigest()[:10]; os.replace(f'motions_{cid}.webp',f'motions_{cid}.{ver}.webp')
# 그림 이름에 내용 해시(배포 중에 좌표와 그림이 섞이지 않게), 게임은 크기(w,h)도 확인한다
json.dump({'image':f'{cid}.{ver}.webp','w':atlas.size[0],'h':atlas.size[1],'scale':0.5,'face':spec['face'],'motions':meta},open(f'motions_{cid}.json','w'),separators=(',',':'))
# 기존 아틀라스용: 서 있는 그림 + 걷기
stand=motions.get('blink') or motions.get('breathe')      # 숨쉬기 그림이 없으면 눈 깜빡임의 첫 컷(똑바로 선 그림)
if not stand:      # 앉은 동작 세트(<ID>s)처럼 서 있는 그림이 없는 세트는 여기까지
    print(report); print({k:len(v) for k,v in motions.items()}, atlas.size, os.path.getsize(f'motions_{cid}.{ver}.webp')//1024,'KB')
    Image.new('RGB',atlas.size,(90,59,38)).save(f'/tmp/motions_{cid}.png'); sh=Image.new('RGBA',atlas.size,(90,59,38,255)); sh.alpha_composite(atlas); sh.convert('RGB').save(f'/tmp/motions_{cid}.png'); sys.exit()
Image.fromarray(stand[0][0],'RGBA').save(f'cut_{cid}.png')
walk=json.load(open('walk.json'))
if 'walk' in motions:
    for j,fr1 in enumerate(motions['walk']): Image.fromarray(fr1[0],'RGBA').save(f'cut_{cid}_w{j}.png')
    walk[cid]={'face':spec['face'],'n':len(motions['walk']),'standFace':spec['face']}
else: walk.pop(cid,None)      # 걷기 그림이 없으면 서 있는 그림을 통통 튀겨서 걷는다
json.dump(walk,open('walk.json','w'))
print(report); print({k:len(v) for k,v in motions.items()}, atlas.size, os.path.getsize(f'motions_{cid}.{ver}.webp')//1024,'KB')
# 확인용 한 장
sheet=Image.new('RGBA',atlas.size,(90,59,38,255)); sheet.alpha_composite(atlas); sheet.convert('RGB').save(f'/tmp/motions_{cid}.png')
