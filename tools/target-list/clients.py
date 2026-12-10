import pandas as pd,re,numpy as np
SUF={'ROAD':'RD','LANE':'LN','DRIVE':'DR','AVENUE':'AVE','STREET':'ST','BOULEVARD':'BLVD','COURT':'CT','CIRCLE':'CIR','TRAIL':'TRL','PARKWAY':'PKWY','PLACE':'PL','TERRACE':'TER','WAY':'WAY','OVAL':'OVAL','HILL':'HL'}
def n(a):
    a=re.sub(r'[^A-Z0-9 ]',' ',str(a).upper()); w=[SUF.get(x,x) for x in a.split()]
    return w
def key(a,z):
    w=n(a)
    if not w or not w[0].isdigit(): return None
    st=[x for x in w[1:] if x not in('N','S','E','W','RD','LN','DR','AVE','ST','BLVD','CT','CIR','TRL','PKWY','PL','TER','WAY')]
    return f"{w[0]}|{st[0] if st else ''}|{str(z)[:5]}"
o=pd.read_csv('../nve-aspire-opps-2024-2025.csv')
o['k']=[key(a,z) for a,z in zip(o.addr,o.zip)]; o['source']=o.source.fillna('Unknown'); o=o[o.k.notna()]
prop=o.groupby('k').agg(prop=('prop','first'),addr=('addr','first'),zip=('zip','first'),total=('amt','sum'),
  construction=('amt',lambda x:x[o.loc[x.index,'division']=='Construction'].sum()),
  years=('year',lambda x:','.join(map(str,sorted(set(x))))),source=('source',lambda x:x.mode()[0]),opps=('opp','size')).reset_index()
d=pd.read_csv('nve-scored-all.csv',low_memory=False)
d['k']=[key(a,z) for a,z in zip(d.site,d.site_zip.fillna(0).astype(int))]
m=prop.merge(d[['k','score','tier','community','miles','value','segment','lat','lon','site']],on='k',how='left')
m.to_csv('nve-past-clients-2024-2025.csv',index=False)
big=m[m.construction>=50000]
print('properties',len(prop),'matched',m.score.notna().sum(),'| $50K+ construction',len(big),'matched',big.score.notna().sum())
# validation: where do big clients rank among all $750k+ households?
t=d[d.tier.str[0].isin(list('ABC'))]
bm=big[big.score.notna()]
pct=[(t.score<s).mean()*100 for s in bm.score]
print('big clients on list:',len(bm),'median score',bm.score.median(),'vs list median',t.score.median(),'| median percentile',np.median(pct))
print('share of big clients scoring 40+:',(bm.score>=40).mean(),' vs list share 40+:',(t.score>=40).mean())
print(bm.groupby('tier').size())
print(big[big.score.isna()][['prop','addr','zip','construction']].head(25).to_string())
print(m[m.zip.astype(str).isin(['44141','44286','44147','44131','44233'])].sort_values('total',ascending=False)[['prop','addr','zip','total','construction','source','score','value']].head(25).to_string())
