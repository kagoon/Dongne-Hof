# 걷기 시트(4컷 한 줄, 또는 8컷 = 4컷씩 두 줄) → 프레임별 투명 PNG.
# 사용: python3 cut_walk.py <시트> <캐릭터ID> <그림이 보는 방향 left|right> [new]
#   new: 서 있는 그림이 없는 새 캐릭터. 키를 기준값에 맞추고, 두 번째 컷(발 모으기)을 서 있는 그림으로도 쓴다.
import cv2, numpy as np, json, sys
from PIL import Image
path, cid, face = sys.argv[1], sys.argv[2], sys.argv[3]
is_new = len(sys.argv) > 4 and sys.argv[4] == 'new'
NEW_HEIGHT = 208   # 새 캐릭터의 키(저장 픽셀). 기존 손님들의 서 있는 그림 높이와 비슷하게
img=cv2.imread(path, cv2.IMREAD_UNCHANGED)
if img.ndim==3 and img.shape[2]==4:   # 배경이 투명한 그림은 흰 바탕에 올려서 같은 방식으로 자른다
    al=img[...,3:].astype(np.float32)/255; img=(img[...,:3]*al+255*(1-al)).astype(np.uint8)
near=(img.min(axis=2)>=208).astype(np.uint8)
_,lab=cv2.connectedComponents(near,connectivity=4)
border=set(np.unique(np.concatenate([lab[0],lab[-1],lab[:,0],lab[:,-1]])))-{0}
fg=(~np.isin(lab,list(border))).astype(np.uint8)
fg=cv2.morphologyEx(fg,cv2.MORPH_OPEN,np.ones((3,3),np.uint8))
# 컷 사이가 좁으면(머리카락·쟁반이 옆 컷에 닿을 듯하면) 덩어리를 묶는 범위를 줄여 가며 4컷을 찾는다
for grow in (13, 9, 5, 3):
    k,labels,stats,_=cv2.connectedComponentsWithStats(cv2.dilate(fg,np.ones((grow,grow),np.uint8)),connectivity=8)
    comps=sorted([i for i in range(1,k) if stats[i][cv2.CC_STAT_AREA]>6000], key=lambda i:stats[i][0])
    if len(comps) in (4,8): break
assert len(comps) in (4,8), f'4컷 또는 8컷(4컷씩 두 줄)이어야 하는데 {len(comps)}컷을 찾았어요'
N=len(comps)
if N==8:   # 두 줄: 윗줄 왼쪽부터, 이어서 아랫줄 왼쪽부터
    byrow=sorted(comps,key=lambda i:stats[i][1]); comps=sorted(byrow[:4],key=lambda i:stats[i][0])+sorted(byrow[4:],key=lambda i:stats[i][0])
STAND=1 if N==4 else 2   # 서 있는 그림으로 쓸 컷(발을 모은 컷)
stand=NEW_HEIGHT if is_new else Image.open(f'cut_{cid}.png').height
s=stand/float(np.median([stats[i][3]-12 for i in comps]))
meta=[]
for j,i in enumerate(comps):
    m=((labels==i)&(fg>0)).astype(np.uint8); ys,xs=np.where(m>0); x0,x1,y0,y1=xs.min(),xs.max()+1,ys.min(),ys.max()+1
    rgb=cv2.cvtColor(img[y0:y1,x0:x1],cv2.COLOR_BGR2RGB)
    a=cv2.GaussianBlur(cv2.erode(m[y0:y1,x0:x1],np.ones((3,3),np.uint8))*255,(0,0),0.6)
    pm=np.dstack([rgb,a]).astype(np.float32); pm[...,:3]*=pm[...,3:]/255
    pm=cv2.resize(pm,(round((x1-x0)*s),round((y1-y0)*s)),interpolation=cv2.INTER_AREA)
    al=np.clip(pm[...,3:],1e-3,255); pm[...,:3]=pm[...,:3]/al*255
    rgba=np.clip(pm,0,255).astype(np.uint8)
    # 기준점: 머리(위쪽 10~35%)의 무게중심 x → 프레임이 바뀌어도 몸이 좌우로 떨지 않는다
    h=rgba.shape[0]; head=rgba[int(h*.10):int(h*.35),:,3].astype(np.float32); cols=head.sum(axis=0)
    ax=int(round((cols*np.arange(len(cols))).sum()/cols.sum()))
    Image.fromarray(rgba,'RGBA').save(f'cut_{cid}_w{j}.png'); meta.append({'w':rgba.shape[1],'h':h,'ax':ax})
walk=json.load(open('walk.json')) if __import__('os').path.exists('walk.json') else {}
walk[cid]={'face':face,'n':N}
if is_new:
    Image.open(f'cut_{cid}_w{STAND}.png').save(f'cut_{cid}.png'); walk[cid]['standFace']=face
json.dump(walk,open('walk.json','w'))
print(cid, 'scale %.3f'%s, meta)
