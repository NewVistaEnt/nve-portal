"""Google Maps / Google Earth file of the mailing list, one pin per street, foldered by drop.
Run from 'Target List':  python3 make_kml.py   ->  NVE-Mailing-Streets-by-Drop.kml"""
import pandas as pd,re,html
x=pd.read_excel('NVE-Target-List.xlsx',sheet_name='Drops (mail-ready)')
d=pd.read_csv('nve-scored-all.csv',low_memory=False)
x['street']=x.site.astype(str).str.replace(r'\s+',' ',regex=True).str.upper().str.replace(r'^\d+\w?\s+','',regex=True).str.title()
COL=['ff3d6b2f','ff4f8a3c','ff6aa54f','ff3c7a9a','ff2f6aa6','ff3a5dc0','ff5a52c4','ff7a4fb0','ff9a4a8a','ffa64a5a','ffb06a3a','ff8a8a8a']  # aabbggrr
out=['<?xml version="1.0" encoding="UTF-8"?>','<kml xmlns="http://www.opengis.net/kml/2.2"><Document>',
 '<name>New Vista mailing list, by drop</name>',
 '<description>One pin per street. Each folder is one 250-book drop, starting in Brecksville and working outward. Pin text shows how many households on that street get the book and which letters. Past New Vista projects ($25K+) are in their own folder.</description>']
for i,c in enumerate(COL,1):
    out.append(f'<Style id="d{i}"><IconStyle><color>{c}</color><scale>1.0</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle></Style>')
out.append('<Style id="nv"><IconStyle><color>ff3c7a9a</color><scale>1.3</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/star.png</href></Icon></IconStyle><LabelStyle><scale>0.8</scale></LabelStyle></Style>')
esc=lambda s:html.escape(str(s))
for k,g in x.groupby('drop'):
    m=g[g.holdout=='MAIL']
    comm=', '.join(m.community.value_counts().index[:3])
    out.append(f'<Folder><name>{esc(f"Drop {k}: {comm} ({len(m)} books)")}</name><open>0</open>')
    for (cm,st),s in m.groupby(['community','street']):
        lat,lon=s.lat.median(),s.lon.median()
        if pd.isna(lat): continue
        lets=', '.join(f'{v} {n}' for n,v in s.letter.value_counts().items())
        nb=s.nearest_nv_street.dropna().astype(str)
        nbt=f'<br/>Near our project on: {esc(nb.mode()[0])}' if len(nb) and nb.mode()[0] else ''
        desc=(f'Drop {k} · {esc(cm)}<br/>Books on this street: {len(s)}<br/>Letters: {esc(lets)}<br/>'
              f'Median home value: ${int(s.value.median()):,}<br/>Median est. project: ${int(s.est_project.median()):,}{nbt}<br/><br/>'
              f'<a href="https://www.google.com/maps?q=&amp;layer=c&amp;cbll={lat:.6f},{lon:.6f}">Street View</a>')
        out.append(f'<Placemark><name>{esc(st)} ({len(s)})</name><styleUrl>#d{min(k,12)}</styleUrl><description><![CDATA[{desc}]]></description><Point><coordinates>{lon:.6f},{lat:.6f},0</coordinates></Point></Placemark>')
    out.append('</Folder>')
# past projects, street-level only (no names)
p=d[d.client_construction>=25000].dropna(subset=['lat','lon']).copy()
p['street']=p.site.astype(str).str.replace(r'\s+',' ',regex=True).str.upper().str.replace(r'^\d+\w?\s+','',regex=True).str.title()
out.append(f'<Folder><name>Past New Vista projects, $25K+ ({len(p)})</name>')
for (cm,st),s in p.groupby(['community','street']):
    out.append(f'<Placemark><name>{esc(st)}</name><styleUrl>#nv</styleUrl><description><![CDATA[New Vista project{"s" if len(s)>1 else ""} on this street: {len(s)}<br/>{esc(cm)}]]></description><Point><coordinates>{s.lon.median():.6f},{s.lat.median():.6f},0</coordinates></Point></Placemark>')
out.append('</Folder></Document></kml>')
open('NVE-Mailing-Streets-by-Drop.kml','w').write('\n'.join(out))
print('streets',sum(1 for l in out if '<Placemark>' in l and '#d' in l),'projects',len(p))
