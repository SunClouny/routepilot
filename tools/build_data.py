"""Build public Osaka reference data. No customer records or API credentials are used."""
import base64
import collections
import csv
import gzip
import io
import json
import math
from pathlib import Path
import struct
import sys
import zipfile

src = Path(sys.argv[1])
out = Path(__file__).resolve().parents[1] / 'data'
cities = '茨木市 高槻市 吹田市 摂津市 豊中市 池田市 箕面市 三島郡島本町 豊能郡豊能町 豊能郡能勢町'.split()

def pack(name, value):
    if not isinstance(value, bytes):
        value = json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode()
    compressed = base64.b64encode(gzip.compress(value, compresslevel=6, mtime=0)).decode()
    (out / (name+'.js')).write_text('// See data/README.md for source and license.\nRouteData.'+name+'="'+compressed+'";\n')
    print(name, len(value), len(compressed))

def directory():
    groups = [[], []]
    with zipfile.ZipFile(src / 'osaka.zip') as z:
        rows = csv.reader(io.TextIOWrapper(z.open(next(n for n in z.namelist() if n.endswith('.csv'))),encoding='utf-8-sig'))
        for r in rows:
            if r[19] or r[29]!='0' or not r[6] or not r[10]:
                continue
            groups[int(r[10] not in cities)].append([r[6], r[10]+r[11], r[28]])
    for k, rows in zip(['north','osaka'],groups):
        print(k,len(rows))
        pack(k, sorted(rows))
    addr = []
    for city in json.load(open(src/'cities.json'))['大阪府']:
        for t in json.load(open(src/(city+'.json'))):
            if t['lng'] and t['lat']:
                addr.append([city+t['town'],t['lng'],t['lat']])
    print(len(addr),'towns')
    (out/'addresses.js').write_text('// Geolonia Japanese Addresses (CC BY 4.0), see data/README.md\nconst addressTable='+json.dumps(addr,ensure_ascii=False,separators=(',',':'))+';\n')

# Approximate speeds for planning only. Flags: motor traffic, reverse, walking, toll, expressway.
speeds={'motorway':70,'trunk':42,'primary':32,'secondary':30,'tertiary':25,'residential':17,
        'unclassified':19,'living_street':12,'service':10,'pedestrian':0,'footway':0,'steps':0,'path':0,'cycleway':0}
def roads():
    import osmium
    pts,ways,degree,stations={ },[],collections.Counter(),{}
    def inside(p):
        return 135.30<=p.lon<=135.73 and 34.68<=p.lat<=35.10
    scanner=osmium.FileProcessor(src/'kansai.osm.pbf').with_locations('sparse_mem_array').with_filter(osmium.filter.KeyFilter('railway','highway'))
    for obj in scanner:
        t=obj.tags
        if obj.is_node():
            if t.get('railway') in ('station','halt') and inside(obj.location) and t.get('name'):
                stations[t.get('name')+'駅']=[obj.location.lon,obj.location.lat]
            continue
        if not obj.is_way() or not t.get('highway') or not len(obj.nodes):continue
        if not obj.nodes[0].location.valid() or not inside(obj.nodes[0].location):continue
        tag=t['highway']; category=tag.replace('_link','')
        if category not in speeds or t.get('access') in ('private','no','customers') or t.get('area')=='yes':continue
        if category=='service' and t.get('service') in ['driveway','parking_aisle']:continue
        express=category=='motorway' or t.get('motorroad')=='yes'
        toll=t.get('toll')=='yes' or (category=='motorway' and t.get('toll')!='no')
        walk=not express and t.get('foot') not in ('no','private') and (tag!='cycleway' or t.get('foot') in ('yes','designated'))
        drive=speeds[category]>0 and all(t.get(k) not in ('private','no') for k in ['motor_vehicle','motorcar','vehicle'])
        if not walk and not drive:continue
        one=t.get('oneway','yes' if category=='motorway' or t.get('junction')=='roundabout' else 'no')
        flags=(1 if drive and one!='-1' else 0)|(2 if drive and one not in ('1','true','yes') else 0)|(4 if walk else 0)|(8 if toll else 0)|(16 if express else 0)
        speed=min(speeds[category],30 if tag.endswith('_link') else 90)
        refs=[]
        for n in obj.nodes:
            if not n.location.valid() or not inside(n.location):break
            refs.append(n.ref)
            pts[n.ref]=(round((n.location.lon-135.30)*100000),round((n.location.lat-34.68)*100000))
            degree[n.ref]+=1
        if len(refs)>1:ways.append((refs,flags,speed))
    nodes,edges={},bytearray()
    for refs,flags,speed in ways:
        a=refs[0];meters=0
        for prev,b in zip(refs,refs[1:]):
            x,y=pts[prev];u,v=pts[b]
            meters+=math.hypot((x-u)*.915,(y-v)*1.11)
            if degree[b]>1 or b==refs[-1] or meters>=90:
                i=nodes.setdefault(a,len(nodes));j=nodes.setdefault(b,len(nodes))
                if i!=j:edges.extend(struct.pack('<IIHBB',i,j,max(1,round(meters)),flags,speed))
                a=b;meters=0
    data=struct.pack('<II',len(nodes),len(edges)//12)+b''.join(struct.pack('<HH',*pts[i]) for i in nodes)+edges
    print('nodes',len(nodes),'edges',len(edges)//12,'stations',len(stations))
    pack('roads',data)
    (out/'stations.js').write_text('// OpenStreetMap contributors ODbL 1.0\nconst stations='+json.dumps(stations,ensure_ascii=False,separators=(',',':'))+';\n')

if __name__=='__main__':
    {'directory':directory,'roads':roads}[sys.argv[2]]()
