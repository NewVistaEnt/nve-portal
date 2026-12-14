"""Builds review-houses.json for Yard Check: every drop's mailed + control households, plus a bench
of next-best households near each drop (score 38-44) to replace Lows and for-sale houses."""
import pandas as pd,numpy as np,json,re
x=pd.read_excel('NVE-Target-List.xlsx',sheet_name='Drops (mail-ready)')
d=pd.read_csv('nve-scored-all.csv',low_memory=False)
L={'New Owner':'O','Settling In':'S','Neighbor':'N','Core':'C'}
el=d[((d.value>=7.5e5)|(d.sqft>=3500))&~d.past_client.astype(bool)&d.score.between(38,44)].copy()
el=el.dropna(subset=['lat','lon'])
dm=x[x.holdout=='MAIL'].dropna(subset=['lat','lon'])
A=np.radians(dm[['lat','lon']].values); B=np.radians(el[['lat','lon']].values)
best=np.zeros(len(el),int); bd=np.full(len(el),9e9)
for i in range(0,len(B),500):
    b=B[i:i+500]
    dist=np.sin((b[:,None,0]-A[None,:,0])/2)**2+np.cos(b[:,None,0])*np.cos(A[None,:,0])*np.sin((b[:,None,1]-A[None,:,1])/2)**2
    j=dist.argmin(1); best[i:i+500]=dm['drop'].values[j]; bd[i:i+500]=3958.8*2*np.arcsin(np.sqrt(dist.min(1)))
el['drop']=best; el=el[bd<=1.5]
el=el.sort_values('score',ascending=False).groupby('drop').head(60)
el['holdout']='BENCH'
cols=['drop','letter','holdout','site','community','site_zip','value','est_project','sqft','built','score','nearest_nv_street','mail_name','mail_street','mail_city','mail_state','mail_zip']
allr=pd.concat([x[cols],el[cols]])
rows=[];seen={}
def s(v): return '' if pd.isna(v) else str(v)
for r in allr.itertuples(index=False):
    site=re.sub(r'\s+',' ',s(r.site)).strip().title(); z=str(int(r.site_zip)) if pd.notna(r.site_zip) else ''
    hid=re.sub(r'[^A-Za-z0-9]+','-',f'{site}-{z}').strip('-')[:120]
    if hid in seen: seen[hid]+=1; hid=f'{hid}-{seen[hid]}'
    else: seen[hid]=1
    # The county writes "No Suffix" when a street has no Dr/Rd/Ln. The id keeps it (so saved ratings
    # still match); the address people see doesn't. If the owner lives there, their mailing address
    # has the real street name and zip, so use that.
    if re.search(r'\bno suffix\b', site, re.I):
        ms = re.sub(r'\s+', ' ', s(r.mail_street)).strip()
        if ms.split(' ')[:1] == site.split(' ')[:1] and s(r.mail_state).strip().upper() == 'OH':
            site = ms.title(); z = z or s(r.mail_zip).split('.')[0][:5]
        else:
            site = re.sub(r'\s*\bno suffix\b', '', site, flags=re.I).strip()
    role={'MAIL':1,'HOLD':0,'BENCH':2}[r.holdout]
    num=lambda v:int(v) if pd.notna(v) and v else 0
    rows.append([hid,int(r.drop),L[r.letter],role,site,s(r.community),z,num(r.value),num(r.est_project),num(r.sqft),num(r.built),num(r.score),s(r.nearest_nv_street),
                 re.sub(r'\s+',' ',s(r.mail_name)).strip(),re.sub(r'\s+',' ',s(r.mail_street)).strip(),s(r.mail_city).strip(),s(r.mail_state).strip(),s(r.mail_zip).split('.')[0]])
json.dump(rows,open('review-houses.json','w'),separators=(',',':'))
b=pd.Series([r[1] for r in rows if r[3]==2]).value_counts().sort_index()
print(len(rows),'rows; bench per drop:',b.to_dict())
