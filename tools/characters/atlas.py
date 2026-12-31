import json, numpy as np
from PIL import Image
import os
# active.json: 게임에 실제로 넣을 캐릭터. 걷기 4컷까지 준비된 캐릭터만 올린다.
active=json.load(open('active.json'))
ids=active['guests']+active['masters']+active['staff']; ims={i:Image.open(f'cut_{i}.png') for i in ids}
walk={k:v for k,v in (json.load(open('walk.json')) if os.path.exists('walk.json') else {}).items() if k in ids}
order=list(ids)
for cid,w in walk.items():
    for j in range(w['n']): k=f'{cid}_w{j}'; ims[k]=Image.open(f'cut_{k}.png'); order.append(k)
W=1024; x=y=rowh=0; pad=2; frames={}
for i in order:
    im=ims[i]
    if x+im.width+pad>W: x=0; y+=rowh+pad; rowh=0
    a=np.array(im)[...,3]; hh=im.height
    if '_w' in i:   # 걷기 프레임: 머리 무게중심을 기준점으로
        head=a[int(hh*.10):int(hh*.35)].astype(np.float32).sum(axis=0); ax=round(float((head*np.arange(len(head))).sum()/head.sum()))
    else:
        foot=a[int(hh*0.93):]; cols=np.where(foot.max(axis=0)>60)[0]
        ax=round((cols.min()+cols.max())/2) if len(cols) else im.width//2
    frames[i]={'x':x,'y':y,'w':im.width,'h':im.height,'ax':int(ax)}
    x+=im.width+pad; rowh=max(rowh,im.height)
H=y+rowh
atlas=Image.new('RGBA',(W,H),(0,0,0,0))
for i in order: atlas.paste(ims[i],(frames[i]['x'],frames[i]['y']))
for cid,w in walk.items():
    frames[cid]['walk']=[frames.pop(f'{cid}_w{j}') for j in range(w['n'])]; frames[cid]['walkFace']=w['face']
    if w.get('s'):
        for f in frames[cid]['walk']: f['s']=w['s']
for i in active['masters']: frames[i]['face']='right'
for i,f in active.get('face',{}).items(): frames[i]['face']=f   # 그림 한 장뿐인 캐릭터가 보는 방향
for cid,w in walk.items():
    if w.get('standFace'): frames[cid]['face']=w['standFace']   # 걷기 컷을 서 있는 그림으로 쓰는 캐릭터
atlas.save('characters.webp',quality=92,method=6); atlas.save('characters.png')
# 그림 파일 이름에 내용 해시를 넣는다(characters.<해시>.webp). 배포가 퍼지는 동안 새 좌표(json)와 옛 그림이
# 섞여서 받아지면 모든 캐릭터가 엉뚱하게 잘려 보인다 → 이름이 다르면 섞일 수 없다. 게임은 크기(w,h)도 확인한다.
import hashlib, glob; ver=hashlib.sha1(open('characters.webp','rb').read()).hexdigest()[:10]
for old in glob.glob('characters.*.webp'): os.remove(old)
os.replace('characters.webp', f'characters.{ver}.webp')
# 모션 그림(cut_motion.py 가 만든 motions_<id>.json)이 있는 캐릭터: 게임이 캐릭터별 파일로 따로 불러온다
motions=[i for i in ids if os.path.exists(f'motions_{i}.json')]
for i in motions: frames[i]['face']=json.load(open(f'motions_{i}.json'))['face']   # 서 있는 그림이 보는 방향
json.dump({'image':f'characters.{ver}.webp','w':W,'h':H,'scale':0.5,'faces':'left','guests':active['guests'],'masters':active['masters'],'staff':active['staff'],'motions':motions,'seated':[i for i in ids if os.path.exists(f'motions_{i}s.json')],'frames':frames},open('characters.json','w'),separators=(',',':'))
# 확인용: 어두운 바닥 위에 올려 본다
sheet=Image.new('RGBA',(W,H),(90,59,38,255)); sheet.alpha_composite(atlas); sheet.convert('RGB').save('/tmp/chars_check.png')
import os; print(W,H, os.path.getsize(f'characters.{ver}.webp')//1024,'KB webp', os.path.getsize('characters.png')//1024,'KB png')
print(list(frames))
