"""New Vista target list v2 — east + south, scored, ordered outward from Brecksville.
Run from the 'Target List' folder:  python3 score_list.py
Inputs (parent folder): nve-mailing-list.csv, nve-mailing-list-SOUTH.csv, summit-real-sales.txt, nve-street-centroids.csv"""
import pandas as pd, numpy as np, re
P='../'; NOW=pd.Timestamp.today().normalize()
HOME=(41.3195,-81.6268)   # Brecksville center
DROP=250
norm=lambda a:re.sub(r'\s+',' ',str(a)).upper().strip()
SUF={'ROAD':'RD','LANE':'LN','DRIVE':'DR','AVENUE':'AVE','STREET':'ST','BOULEVARD':'BLVD','COURT':'CT','CIRCLE':'CIR','TRAIL':'TRL','PARKWAY':'PKWY','PLACE':'PL','TERRACE':'TER'}
DROPW={'N','S','E','W','RD','LN','DR','AVE','ST','BLVD','CT','CIR','TRL','PKWY','PL','TER','WAY'}
def akey(a,z):
    w=[SUF.get(x,x) for x in re.sub(r'[^A-Z0-9 ]',' ',str(a).upper()).split()]
    if not w or not w[0].isdigit(): return None
    st=[x for x in w[1:] if x not in DROPW]
    return f"{w[0]}|{st[0] if st else ''}"   # number + street; zips disagree between Aspire and the county


e=pd.read_csv(P+'nve-mailing-list.csv'); e['community']=e.site_city.str.title()
s=pd.read_csv(P+'nve-mailing-list-SOUTH.csv'); s['site_city']=s.community.str.upper()
# Summit's parcel file has no sales — merge in the separately pulled real sales (2020-11 on, paid >=40% of value)
sales={}
for l in open(P+'summit-real-sales.txt'):
    a,d=l.strip().split('|'); sales[norm(a)]=d
key2=lambda a:' '.join(norm(a).split()[:2])
sales2={key2(k):v for k,v in sales.items()}
su=s.county=='Summit'
hit=s.loc[su,'site'].map(norm).map(sales).fillna(s.loc[su,'site'].map(key2).map(sales2))
s.loc[su,'sale_date']=hit; s.loc[su,'sale_amt']=np.where(hit.notna(),s.loc[su,'value'],np.nan)
d=pd.concat([e,s],ignore_index=True)
d['side']=np.where(d.index<len(e),'East','South')
raw=len(d)

d['sd']=pd.to_datetime(d.sale_date,errors='coerce')
d['months_owned']=((NOW-d.sd).dt.days/30.44).round(1)
d['years_owned']=(d.months_owned/12).round(1)
d['real_sale']=d.sale_amt.fillna(0)>=0.4*d.value
d=d.sort_values('value',ascending=False).drop_duplicates(['mail_street','mail_zip'])
dedup=len(d)

# location: street centroid, fallback to community centroid
c=pd.read_csv(P+'nve-street-centroids.csv')
c['k']=c.community_up.str.upper().str.strip()+'|'+c.street.map(norm)
cc=c.groupby(c.community_up.str.upper().str.strip())[['lat','lon']].mean()
d['street']=d.site.map(norm).str.replace(r'^\d+[A-Z]?\s+','',regex=True)
d['k']=d.site_city.str.upper().str.strip()+'|'+d.street
d=d.merge(c[['k','lat','lon']].drop_duplicates('k'),on='k',how='left')
miss=d.lat.isna()
d.loc[miss,'lat']=d.loc[miss,'site_city'].str.upper().str.strip().map(cc.lat)
d.loc[miss,'lon']=d.loc[miss,'site_city'].str.upper().str.strip().map(cc.lon)
la,lo=np.radians(d.lat),np.radians(d.lon); h0,h1=np.radians(HOME[0]),np.radians(HOME[1])
d['miles']=(3958.8*2*np.arcsin(np.sqrt(np.sin((la-h0)/2)**2+np.cos(h0)*np.cos(la)*np.sin((lo-h1)/2)**2))).round(1)
ang=np.degrees(np.arctan2((d.lon-HOME[1])*np.cos(h0),d.lat-HOME[0]))%360
d['direction']=np.array(['N','NE','E','SE','S','SW','W','NW'])[((ang+22.5)//45).fillna(0).astype(int)%8]
d['ring']=pd.cut(d.miles,[-1,6,12,20,99],labels=['1 Home (0-6 mi)','2 Near (6-12)','3 Mid (12-20)','4 Far (20+)']).astype(str)

def score(r):
    # weights set from 46 New Vista clients with $25K+ of construction in 2024-25 vs all $500K+ homes (see How it works)
    pts,why=0,[]
    v=25 if r.value>=1.5e6 else 20 if r.value>=1e6 else 10 if r.value>=7.5e5 else 0
    if v: pts+=v; why.append(f'value +{v}')
    if r.county in('Lake','Medina') or not r.sqft: z=8; why.append('size unknown +8')
    else:
        z=20 if r.sqft>=5000 else 15 if r.sqft>=3500 else 0
        if z: why.append(f'{int(r.sqft):,} sq ft +{z}')
    pts+=z
    if r.side=='East' and r.built:
        e_=15 if r.built<=1960 else 3 if r.built<=1980 else 0
        if e_: pts+=e_; why.append(f'built {int(r.built)} +{e_}')
    else: pts+=5; why.append('era neutral +5')
    m=r.months_owned
    if r.real_sale and pd.notna(m) and m<=72:
        p=15 if m<=24 else 8
        pts+=p; why.append(f'bought {m/12:.1f} yrs ago +{p}')
    if r.near_client>0:
        nb=15 if r.near_client>=2 else 10
        pts+=nb; why.append(f'{int(r.near_client)} NV project(s) within 1/2 mi +{nb}')
    if r.owner_occ=='N': pts-=5; why.append('not owner-occupied -5')
    return pts,'; '.join(why)
cl=pd.read_csv(P+'nve-aspire-opps-2024-2025.csv')
cl['k']=[akey(x,z) for x,z in zip(cl.addr,cl.zip)]
clk=set(cl.k.dropna())
cv=cl[cl.division=='Construction'].groupby('k').amt.sum()
d['k2']=[akey(x,z) for x,z in zip(d.site,d.site_zip.fillna(0).astype(int))]
d['past_client']=d.k2.isin(clk)|pd.Series([akey(x,0) for x in d.mail_street],index=d.index).isin(clk)
d['client_construction']=d.k2.map(cv).fillna(0)
anc=d[d.client_construction>=25000].dropna(subset=['lat','lon'])
anchors=anc[['lat','lon']].values
la_,lo_=np.radians(d.lat.values)[:,None],np.radians(d.lon.values)[:,None]
A=np.radians(anchors)
dist=3958.8*2*np.arcsin(np.sqrt(np.sin((la_-A[:,0])/2)**2+np.cos(la_)*np.cos(A[:,0])*np.sin((lo_-A[:,1])/2)**2))
d['near_client']=((dist<=0.5)&(dist>0.01)).sum(1)
dd=np.where(dist>0.01,dist,np.inf); j=dd.argmin(1)
d['nearest_nv_street']=np.where(d.near_client>0,anc.street.values[j].astype(str),'')
d['nearest_nv_street']=d.nearest_nv_street.str.title()
d['nearest_nv_miles']=np.where(d.near_client>0,dd.min(1).round(2),np.nan)
d[['score','why']]=d.apply(lambda r: pd.Series(score(r)),axis=1)
def seg(r):
    if r.past_client: return '0 Past Client'
    if r.real_sale and r.months_owned<=24: return '1 New Owner'
    if r.real_sale and r.months_owned<=72: return '2 Settling In'
    if r.near_client>0: return '3 Neighbor'
    return '4 Core'
d['segment']=d.apply(seg,axis=1)
d['letter']=d.segment.str[2:]
d['est_project']=(d.value*0.165).round(-3)
d['holdout']=np.where(np.random.default_rng(2026).random(len(d))<0.12,'HOLD','MAIL')

cols=['letter','nearest_nv_street','nearest_nv_miles','score','segment','past_client','near_client','client_construction','community','ring','miles','direction','tier','holdout','est_project','why','mail_name','mail_street','mail_city','mail_state','mail_zip',
      'site','site_city','site_zip','county','side','value','sqft','acres','built','years_owned','sale_date','sale_amt','real_sale','owner_occ','owner','lat','lon']
d=d[cols].sort_values('score',ascending=False)
d.to_csv('nve-scored-all.csv',index=False)

t=d[(d.value>=7.5e5)|(d.sqft>=3500)].copy()
t=t[~t.past_client]
t['band']=np.select([t.score>=55,t.score>=45],['Priority','Reserve'],'Hold back')
# ---- drops: Priority first, communities ordered by distance from Brecksville; Reserve follows, same order
cm=t.groupby('community').miles.median()
rows=[];listing=[]
def build(pool,label):
    pool=pool.assign(cmiles=pool.community.map(cm)).sort_values(['cmiles','community','score'],ascending=[True,True,False])
    # exactly DROP mailed per drop (books are ordered 250 at a time); control rows ride with the drop they sit in
    pool=pool.copy(); pool['_k']=((pool.holdout=='MAIL').cumsum()-1).clip(lower=0)//DROP
    for i,ch in pool.groupby('_k'):
        m=ch[ch.holdout=='MAIL']; h=ch[ch.holdout=='HOLD']
        partial=len(m)<DROP
        comms=m.community.value_counts()
        name=' + '.join(comms.index[:3])+(f' +{len(comms)-3} more' if len(comms)>3 else '')
        k=len(rows)+1; sm=m.segment.str[2:].value_counts()
        rows.append({'Drop':k,'Wave':label,'Communities':name,'Ring':m.ring.mode()[0],'Miles from Brecksville':f"{m.miles.min():.0f}-{m.miles.max():.0f}",'Priority 55+':int((m.score>=55).sum()),'Direction':m.direction.mode()[0],
          'Median miles':m.miles.median(),'Status':'Partial: top up with new buyers before mailing' if partial else 'Ready','Mailed':len(m),'Held back':len(h),'Avg score':round(m.score.mean(),1),
          'New Owner':sm.get('New Owner',0),'Settling In':sm.get('Settling In',0),'Neighbor':sm.get('Neighbor',0),'Core':sm.get('Core',0),
          '$1M+':int(m.tier.str[0].isin(['A','B']).sum()),'Median value':int(m.value.median()),'Median est. project':int(m.est_project.median())})
        listing.append(pd.concat([m,h]).assign(drop=k,drop_name=name))
build(t[t.band!='Hold back'],'Score 45+')
plan=pd.DataFrame(rows)
# ---- who lives here: Census ACS 2024 5-year, by town (all households in the town, not just our targets)
acs=pd.read_csv(P+'acs-2024-county-subdivisions.txt',sep='|').set_index('name')
AMAP={'Brecksville':['Brecksville city'],'Broadview Heights':['Broadview Heights city'],'Independence':['Independence city'],
 'Richfield':['Richfield township'],'Richfield Twp':['Richfield township'],'Valley View':['Valley View village'],'Northfield Twp':['Northfield Center township'],
 'Hinckley':['Hinckley township'],'Boston Heights':['Boston Heights village'],'Bath':['Bath township'],'Hudson':['Hudson city'],'Copley Twp':['Copley township'],
 'Twinsburg':['Twinsburg city'],'Strongsville':['Strongsville city'],'North Royalton':['North Royalton city'],'Olmsted Falls':['Olmsted Falls city'],
 'Medina':['Medina township','Montville township (Medina)','Granger township'],'Valley City':['Liverpool township'],
 'Shaker Heights':['Shaker Heights city'],'Cleveland Heights':['Cleveland Heights city'],'University Heights':['University Heights city'],
 'Orange':['Orange village'],'Moreland Hills':['Moreland Hills village'],'Beachwood':['Beachwood city'],'Pepper Pike':['Pepper Pike city'],
 'Mayfield':['Mayfield village'],'Gates Mills':['Gates Mills village'],'Chagrin Falls':['Bainbridge township','South Russell village','Chagrin Falls township'],
 'Lakewood':['Lakewood city'],'Rocky River':['Rocky River city'],'Bratenahl':['Bratenahl village'],'Novelty':['Russell township'],
 'Chesterland':['Chester township'],'Auburn Township':['Auburn township'],'Newbury':['Newbury township'],'Chardon':['Chardon township'],
 'Kirtland':['Kirtland city'],'Concord':['Concord township'],'Mentor':['Mentor city'],'Willoughby Hills':['Willoughby Hills city'],
 'Burton':['Burton township'],'Montville':['Montville township (Geauga)'],'Leroy':['Leroy township']}
AC=['median_age','pct_hh_kids','pct_hh_65plus','median_hh_income','pct_income_200k','pct_bachelors','pct_work_from_home']
def comm_acs(c):
    ns=[n for n in AMAP.get(c,[]) if n in acs.index]
    if not ns: return None
    g=acs.loc[ns]; w=g.households
    return (g[AC].mul(w,axis=0).sum()/w.sum())
cstats={c:comm_acs(c) for c in t.community.unique()}
def who(r):
    bits=[]
    if r.median_age>=50: bits.append('older, settled')
    elif r.median_age<=43: bits.append('younger households')
    if r.pct_hh_kids>=32: bits.append('lots of kids at home')
    if r.pct_hh_65plus>=43: bits.append('many empty nesters and retirees')
    if r.pct_income_200k>=35: bits.append('very high incomes')
    if r.pct_bachelors>=70: bits.append('highly educated')
    if r.pct_work_from_home>=24: bits.append('big work-from-home share')
    return ', '.join(bits).capitalize() if bits else 'Close to the list average'
dstats=[]
for k,g in pd.concat(listing).groupby('drop'):
    g=g[g.holdout=='MAIL']; vc=g.community.value_counts()
    rowsw=[(cstats[c],n) for c,n in vc.items() if cstats.get(c) is not None]
    tot=sum(n for _,n in rowsw)
    v=sum(sv*n for sv,n in rowsw)/tot
    v['census_coverage']=round(tot/len(g)*100); dstats.append(v)
ds=pd.DataFrame(dstats).round(1); ds['Who lives here']=ds.apply(who,axis=1)
ds=ds.rename(columns={'median_age':'Median age','pct_hh_kids':'% homes w/ kids','pct_hh_65plus':'% homes w/ 65+','median_hh_income':'Median income','pct_income_200k':'% $200K+ income','pct_bachelors':"% bachelor's+",'pct_work_from_home':'% work from home','census_coverage':'% of drop with Census match'})
ds['Median income']=ds['Median income'].round(-3)
plan=pd.concat([plan,ds],axis=1)
whotab=pd.DataFrame([dict(community=c,**{k:round(v[k],1) for k in AC},census_towns=' + '.join(AMAP[c])) for c,v in cstats.items() if v is not None]).sort_values('community')
whotab['who_lives_here']=whotab.apply(who,axis=1)
drops=pd.concat(listing)[['drop','drop_name','holdout']+[x for x in cols if x!='holdout']].sort_values(['drop','holdout','miles'],ascending=[True,False,True])

comm=t.groupby('community').agg(side=('side','first'),miles=('miles','median'),direction=('direction',lambda x:x.mode()[0]),
   eligible_homes=('score','size'),priority=('band',lambda x:(x=='Priority').sum()),reserve=('band',lambda x:(x=='Reserve').sum()),
   new_owners=('segment',lambda x:(x=='1 New Owner').sum()),median_value=('value','median')).sort_values('miles').reset_index()

el=d[(d.value>=7.5e5)|(d.sqft>=3500)]; bigc=el[el.client_construction>=25000]
cap=(bigc.score>=45).mean(); share=(t.score>=45).mean()
recent=t[t.years_owned<=2]
funnel=pd.DataFrame([
 ['Mailable $500K+ homes, east + south (6 counties)',raw,'County auditor records'],
 ['One per household',dedup,'Same owner, same mailing address, multiple parcels'],
 ['Big enough: $750K+ value OR 3,500+ sq ft',len(t)+int(el.past_client.sum()),'89% of our clients have 3,500+ sq ft; a third are under $750K'],
 ['Minus past clients (2024-25 Aspire)',len(t),'They get the past-client program, not a cold book'],
 ['Score 45+ (mail list)',int((t.band!='Hold back').sum()),f'Top {share:.0%} of the list holds {cap:.0%} of our past big clients'],
 ['   …Priority 55+',int((t.band=='Priority').sum()),'Strongest matches'],
 ['   …within 12 miles of Brecksville',int(((t.band!='Hold back')&(t.miles<=12)).sum()),'First drops'],
 ['   …bought in the last 24 months (real sale)',int(((t.band!='Hold back')&(t.segment=='1 New Owner')).sum()),'New Owner letter'],
 ['   …within 1/2 mile of a New Vista project',int(((t.band!='Hold back')&(t.near_client>0)).sum()),'Neighbor letter'],
 ['Monthly drop',DROP,'Nearest communities first, working outward'],
],columns=['Step','Households','Why'])
notes=pd.DataFrame({'How this list is built':[
 'SOURCE: county auditor parcel data — Cuyahoga, Geauga, Lake (east) and S. Cuyahoga, Summit, Medina (south) — plus New Vista opportunities from Aspire, 2024 and 2025.',
 'GEOGRAPHY FIRST: every house is placed on its street and measured from Brecksville. Drops start at home and work outward. The score decides WHO gets the book; geography decides WHEN.',
 '',
 'CALIBRATED ON OUR OWN CLIENTS. 46 clients with $25K+ of construction in 2024-25 were matched to county records and compared with every $500K+ home:',
 '  Worth $1M+ ............... clients 46% · all homes 13%   → strong signal',
 '  3,500+ sq ft ............. clients 89% · all homes 45%   → strongest signal, used as the entry gate',
 '  Built 1960 or earlier .... clients 57% · all homes 12%   → strong on the east side (south big homes are all newer, so neutral there)',
 '  Bought within 6 years .... clients 41% · all homes 32%   → modest signal',
 '  1+ acre lot .............. clients 48% · all homes 51%   → NO signal — dropped',
 '  Owned 15+ years .......... clients 20% · all homes 22%   → NO signal — dropped',
 '  Under $750K .............. a third of clients — big old houses in Shaker / Cleveland Hts. So the gate is $750K OR 3,500 sq ft, not value alone.',
 '',
 'SCORE (max 90):',
 '  Value: $1.5M+ = 25 · $1–1.5M = 20 · $750K–1M = 10',
 '  Size: 5,000+ sq ft = 20 · 3,500+ = 15 · unknown (Lake, Medina) = 8',
 '  Era (east): built ≤1960 = 15 · 1961–80 = 3 · south = flat 5',
 '  Real purchase (paid ≥40% of value): last 2 yrs = 15 · 2–6 yrs = 8',
 '  Neighbor: New Vista project ($25K+) within 1/2 mile = 10 · two or more = 15',
 '  Not owner-occupied (trust, LLC, second home) = −5',
 '',
 f'RESULT: score 45+ is the top {share:.0%} of the list and holds {cap:.0%} of our past big clients — about {cap/share:.1f}x better than mailing at random. Honest caveat: these are the same clients the weights were set from, and neighbor points favor clustered clients, so expect real-world lift to be lower. Without neighbor points the top 21% still holds about half.',
 f'REAL SALE MATTERS: of the {len(recent)} eligible homes that changed hands in the last 2 years (where sale data exists), {int((~recent.real_sale).sum())} were $0 transfers — trust, estate, spouse. Not new owners.',
 'SEGMENTS drive the cover letter: 1 New Owner · 2 Settling In · 3 Neighbor · 4 Core. Past clients are removed from the cold list entirely.',
 'HOLDOUT: ~12% of each drop is held back at random and NOT mailed. Compare their call/consult rate to the mailed group = what the book actually caused.',
 '',
 'KNOWN GAPS: Medina has no year built or sq ft. Summit sales only cover real sales since Nov 2020. 2026 Aspire data not yet added. Not yet scored: building permits · Dura Lawn customers.',
 'RE-RUN monthly: refresh the source CSVs, run score_list.py.']})
ln=cl.prop.str.extract(r"([A-Za-z'-]+)\s+Residence",expand=False).dropna().str.upper()
ln=set(ln)
allast=d.owner.astype(str).str.upper().str.extract(r"^([A-Z'-]+)",expand=False)
common=set(allast.value_counts()[lambda v:v>=8].index)
drops['owner_last']=drops.owner.astype(str).str.upper().str.extract(r"^([A-Z'-]+)",expand=False)
review=drops[drops.owner_last.isin(ln-common)][['drop','owner_last','owner','mail_name','site','community','value','score']]
with pd.ExcelWriter('NVE-Target-List.xlsx',engine='openpyxl') as w:
    review.to_excel(w,sheet_name='Check - client surname',index=False)
    notes.to_excel(w,sheet_name='How it works',index=False)
    funnel.to_excel(w,sheet_name='Funnel',index=False)
    plan.to_excel(w,sheet_name='Drop plan',index=False)
    comm.to_excel(w,sheet_name='Communities',index=False)
    whotab.to_excel(w,sheet_name='Who lives here',index=False)
    drops.to_excel(w,sheet_name='Drops (mail-ready)',index=False)
    t[t.band=='Priority'].sort_values('miles').to_excel(w,sheet_name='Priority 55+',index=False)
    t[t.band=='Reserve'].sort_values('miles').to_excel(w,sheet_name='Reserve 45-54',index=False)
    from openpyxl.styles import Font,PatternFill
    for ws in w.book.worksheets:
        ws.freeze_panes='A2'
        for cl in ws[1]: cl.font=Font(bold=True,color='FFFFFF'); cl.fill=PatternFill('solid',fgColor='2F4A3A')
        for col in ws.columns:
            L=max(len(str(x.value or '')) for x in list(col)[:200])
            ws.column_dimensions[col[0].column_letter].width=min(max(9,L+2),160 if ws.title=='How it works' else 55)
        hdr=[x.value for x in ws[1]]
        for key in ['value','est_project','sale_amt','Median value','Median est. project','median_value']:
            if key in hdr:
                j=hdr.index(key)+1
                for r in ws.iter_rows(min_row=2,min_col=j,max_col=j): r[0].number_format='$#,##0'
        if ws.max_row>20: ws.auto_filter.ref=ws.dimensions
import os
os.makedirs('Mail House',exist_ok=True); os.makedirs('Mail House/Control groups - DO NOT MAIL',exist_ok=True)
LD={'New Owner':1,'Settling In':2,'Neighbor':3,'Core':4}
drops['book_code']=drops['drop']*100+drops.letter.map(LD)
BASE='https://newvistaent.com/book/?c='
drops['book_url']=BASE+drops.book_code.astype(str)
codes=drops[drops.holdout=='MAIL'].groupby(['drop','letter','book_code','book_url']).size().reset_index(name='books').sort_values('book_code')
codes.to_csv('Mail House/book-codes.csv',index=False)
# lookup for the response tracker: address key -> drop, letter, group (no names)
import json
lk={}
for r in drops.itertuples():
    v=[int(r.drop),LD[r.letter],1 if r.holdout=='MAIL' else 0,re.sub(r'\s+',' ',str(r.site)).title(),r.community]
    for a,z in ((r.site,0),(r.mail_street,0)):
        k=akey(a,z)
        if k and k not in lk: lk[k]=v
json.dump(lk,open('tracker-lookup.json','w'),separators=(',',':'))
mh=['drop','letter','book_code','book_url','nearest_nv_street','mail_name','mail_street','mail_city','mail_state','mail_zip','site','community']
for k,g in drops.groupby('drop'):
    g[g.holdout=='MAIL'].sort_values(['letter','mail_zip'])[mh].to_csv(f'Mail House/Drop-{k:02d}-MAIL.csv',index=False)
    g[g.holdout=='HOLD'][mh].to_csv(f'Mail House/Control groups - DO NOT MAIL/Drop-{k:02d}-CONTROL.csv',index=False)
print(raw,dedup,'located',int(d.lat.notna().sum()),'street-level',int((~miss).sum()))
print(funnel.to_string()); print(plan.drop(columns=['Held back']).to_string())
print(comm.head(25).to_string())
