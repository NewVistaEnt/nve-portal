"""Monthly match-back: which mailed (or control) households became Aspire opportunities?
Usage:  python3 matchback.py "<Aspire 'Opportunities by Zip Code' export>.xlsx"
Writes matchback-YYYY-MM-DD.csv next to this script. Hand that file to Claude to add
anything not already logged to the Book Response Tracker as 'Found in Aspire'."""
import sys,re,pandas as pd
from datetime import date
SUF={'ROAD':'RD','LANE':'LN','DRIVE':'DR','AVENUE':'AVE','STREET':'ST','BOULEVARD':'BLVD','COURT':'CT','CIRCLE':'CIR','TRAIL':'TRL','PARKWAY':'PKWY','PLACE':'PL','TERRACE':'TER'}
DW={'N','S','E','W','RD','LN','DR','AVE','ST','BLVD','CT','CIR','TRL','PKWY','PL','TER','WAY'}
def akey(a):
    w=[SUF.get(x,x) for x in re.sub(r'[^A-Z0-9 ]',' ',str(a).upper()).split()]
    if not w or not w[0].isdigit(): return None
    st=[x for x in w[1:] if x not in DW]; return w[0]+'|'+(st[0] if st else '')
# parse Aspire's grouped report (division row, zip row, then opportunity rows)
x=pd.read_excel(sys.argv[1],header=None).iloc[1:]; rows=[]; div=None
for _,r in x.iterrows():
    if pd.notna(r[0]): div=r[0]; continue
    if pd.notna(r[2]): rows.append(dict(division=div,property=r[2],address=r[3],opportunity=r[4],lead_source=r[5],amount=r[6]))
o=pd.DataFrame(rows); o['k']=o.address.map(akey)
d=pd.read_excel('NVE-Target-List.xlsx',sheet_name='Drops (mail-ready)')
d['k']=d.site.map(akey); d['k2']=d.mail_street.map(akey)
lk={}
for r in d.itertuples():
    for k in (r.k,r.k2):
        if k and k not in lk: lk[k]=(r.drop,r.letter,'Got the book' if r.holdout=='MAIL' else 'Control group',r.site,r.community)
o=o[o.k.isin(lk)].copy()
if o.empty:
    print('0 households on the list show up in this Aspire export. Nothing to add.'); sys.exit()
o[['drop','letter','group','list_site','community']]=pd.DataFrame([lk[k] for k in o.k],index=o.index)
out=o.groupby(['property','address','drop','letter','group','community']).agg(opportunities=('opportunity','size'),total=('amount','sum'),lead_source=('lead_source','first')).reset_index()
f=f'matchback-{date.today()}.csv'; out.to_csv(f,index=False)
print(f'{len(out)} households on the list show up in Aspire -> {f}'); print(out.groupby('group').size().to_string())
