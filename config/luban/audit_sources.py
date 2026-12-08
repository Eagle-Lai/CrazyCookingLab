"""Read-only V1.1 acceptance check against original PDF cells, PNG manifest and editable Excel."""
import csv
from collections import Counter
from copy import deepcopy
from pathlib import Path

import pdfplumber
from PIL import Image
from openpyxl import load_workbook
from export import ROOT, OUTPUTS, read_schema, read_json, workbook_rows, validate
from validate_v11 import validate_cuisines
from validate import require

PROJECT = ROOT.parents[1]
ART = PROJECT / 'output' / '八大菜系_明亮日光美术资源_V1.1'
PDF = PROJECT / 'output/pdf/疯狂料理研究所_八大菜系美食内容策划案_V1.1.pdf'


def check_books():
    tables = read_schema()
    data = {}
    differences = []
    for t in tables:
        rows = read_json(OUTPUTS[t['group']] / (t['output'] + '.json'))
        data[t['output']] = rows
        w = load_workbook(ROOT / 'Datas' / t['input'], read_only=True, data_only=True)
        try:
            if w.sheetnames != [t['sheet']]:
                differences.append(f"{t['input']} 页签 {w.sheetnames}，预期 {t['sheet']}")
            sheet = w.active
            for i, (cells, expected) in enumerate(zip(sheet.values, workbook_rows(t, rows), strict=True), 1):
                for col,(value,want) in enumerate(zip(cells,expected,strict=True),1):
                    # JSON-encoded arrays or maps can use different insignificant spacing.
                    if i > 3 and isinstance(want,str) and isinstance(value,str) and want[:1] in ('[','{'):
                        import json
                        value,want = json.loads(value),json.loads(want)
                    if value != want or type(value) is not type(want):
                        differences.append(f"{t['input']} 行 {i} 列 {col}: {value!r}，预期 {want!r}")
        finally:
            w.close()
    if differences:
        raise ValueError("\n".join(differences))
    validate(tables,{t['name']:data[t['output']] for t in tables})
    for group,root in OUTPUTS.items():
        assert {f.stem for f in root.glob('*.json')} == {t['output'] for t in tables if t['group']==group}, root
    assert {f.name for f in (ROOT/'Datas').glob('*.xlsx')}=={t['input'] for t in tables}
    return data


def check_pdf(d):
    dishes = {r['id']:r for r in d['Dish']}
    cuisine = {r['id']:r['name'] for r in d['Cuisine']}
    cards = {r['dishId']:r for r in d['MenuCard']}
    routes = {r['id']:r for r in d['Route']}
    evidence = {(r['page'],r['row']):r for r in d['MenuEvidence']}
    sources = {(r['page'],r['position']):r for r in d['CultureSource']}
    art = {r['artId']:r['sourcePath'] for r in d['ArtSource']}
    journals = {r['dishId']:r for r in d['Journal']}
    levels = {r['levelId']:r for r in d['Level']}
    goals = {lid:[dishes[g['targetId']]['name'] for g in d['LevelObjective'] if g['levelId']==lid and g['type'].startswith('CRAFT_')] for lid in levels}
    nlinks = 0
    with pdfplumber.open(PDF) as pdf:
        route_names=[r[1].splitlines() for r in pdf.pages[4].extract_table()[1:]]
        for page in range(6,30):
            source = pdf.pages[page-1]
            menu = source.extract_table()[1:]
            ci,part=divmod(page-6,3)
            for j,(name_cell,grade,ingredients,feature) in enumerate(menu,1):
                e=evidence[page,j]; key=e['dishId']; dish=dishes[key];card=cards[key]
                where=f'p{page} 第{j}行'
                name,*place = name_cell.splitlines()
                assert (name_cell,grade,ingredients.replace('\n','').split('＋'),feature.replace('\n','')) == (e['nameCell'],e['tierCell'],e['materialNames'],e['featureCell']),where
                tier={'日常':'日常家味','招牌':'地方招牌','高端':'高端宴席'}[grade[:2]]
                assert dish['name']==name and card['feature']==e['featureCell'] and card['tier']==tier,where
                assert card['setting']==(''.join(place) or source.extract_text().splitlines()[2]),where
                assert ('稀有' in grade)==(key in journals),where
                c=cuisine[card['cuisineId']]
                assert art[dish['artId']]==f'成品/{c}/{c}_{name}_成品.png',where
                if key in journals:
                    jr=journals[key]
                    assert art[jr['craftArtId']]==f'工艺/{c}/{c}_{name}_工艺.png' and art[jr['unknownArtId']]=='图鉴/未知盖碗.png',where
                    manuscript=''.join(source.extract_text().split())
                    if page==27: manuscript+=''.join(pdf.pages[30].extract_text().split())
                    assert jr['riddle'] in manuscript,where
                if part:
                    rt=routes[card['routeId']]
                    assert rt['name']==route_names[ci][part-1] and art[rt['coverArtId']]==f"背景/地方路线/{rt['name']}.png",where
                    if j<8:assert name in goals[f"{rt['id']}_{(j+1)//2:02}"],where
                elif j<4: assert goals[f'LEVEL_{ci*4+j:03}']==[name],where
            if not part:
                lines=source.extract_text().split('四张正篇食单\n')[1].split('\n寻艺手记')[0].splitlines()
                for j,line in enumerate(lines,1):
                    r=levels[f'LEVEL_{ci*4+j:03}']
                    title,brief=line.split('｜')[1].split(' ',1)
                    assert (title,brief)==(r['name'],r['orderText']),r['levelId']
        for page,p in enumerate(pdf.pages,1):
            if not p.hyperlinks:continue
            labels=p.extract_text().split('文化资料\n')[1].split('\n八大菜系美食内容策划案')[0].splitlines()
            for i,(label,link) in enumerate(zip(labels,sorted(p.hyperlinks,key=lambda v:v['top']),strict=True),1):
                saved=sources[page,i]
                assert (saved['title'],saved['url'])==(label,link['uri']),saved['id']
                nlinks+=1
    assert len(evidence)==160 and len(sources)==nlinks
    print(f'PDF: 160 menu cells/rows, 112 local orders, 24 journal riddles/art pairs, 32 main briefs and {nlinks} link annotations checked.')


def check_images(d):
    rows=list(csv.DictReader((ART/'资源清单.csv').open(encoding='utf-8-sig')))
    manifest={r['相对路径']:r for r in rows}
    registered={r['sourcePath']:r for r in d['ArtSource']}
    disk={f.relative_to(ART).as_posix() for f in ART.rglob('*.png')}
    require(set(manifest)==set(registered)==disk and len(rows)==len(disk)==len(d['Art']),'资源清单',
            f'未登记 {disk-set(registered)}；缺文件 {set(registered)-disk}')
    groups=Counter()
    for p,r in registered.items():
        m=manifest[p]
        assert (r['category'],r['width'],r['height'],r['colorMode'])==(m['分类'],int(m['宽度']),int(m['高度']),m['颜色模式']),p
        with Image.open(ART/p) as image:
            assert image.format=='PNG' and image.size==(r['width'],r['height']) and image.mode==r['colorMode'],p
            groups[(*image.size,image.mode)]+=1
            image.verify()
    assert groups=={(384,256,'RGB'):83,(1024,1024,'RGBA'):525,(1200,900,'RGB'):25,(1536,1024,'RGB'):16,(750,1624,'RGB'):4}
    path_of={r['artId']:r['sourcePath'] for r in registered.values()}
    for row in d['Ingredient']+d['Dish']:
        group=row['collection']
        if group in ('BASE','PREP','ODD','DARK'):
            folder='原料与备料' if group in ('BASE','PREP') else '研究所试作'
            if group=='DARK' and path_of[row['artId']].startswith('挑战料理/'):
                folder='挑战料理'
            assert path_of[row['artId']]==f"{folder}/{row['name']}.png",row['id']
    for r in d['Backdrop']: assert path_of[r['artId']]==f"背景/界面/{r['label']}.png"
    for r in d['MenuCard']: assert path_of[r['tierArtId']]==f"图鉴/{r['tier']}标记.png"
    for r in d['Cuisine']: assert path_of[r['sealArtId']]=='图鉴/菜系席印.png'
    for r in d['Journal']:
        assert path_of[r['emblemArtId']]=='图鉴/寻艺纹章.png' and path_of[r['pageArtId']]=='图鉴/工艺手记底页.png'
    print('Manifest/disk/PNG integrity:',dict(groups),'added 0, missing 0.')


def check_preparations(d):
    items={r['id']:r for r in d['Ingredient']+d['Dish']}
    rows={r['name']:r for r in d['Dish']}
    slots={}
    for r in sorted(d['RecipeInput'],key=lambda r:r['slotIndex']):
        slots.setdefault(r['recipeId'],[]).append(items[r['selector']]['name'])
    chains=[
        ('糯米 鸭血','糯米血粑','凤凰血粑鸭'),('鱼肉 番薯淀粉','敲鱼片','三丝敲鱼'),
        ('浓鸡汤 澄汤鸡茸','精制清汤','开水白菜'),('火腿骨 鲜猪骨','火腿骨汤','问政山笋'),
        ('猪瘦肉 地瓜粉','手打燕皮','福州肉燕')]
    for base,prep,final in chains:
        assert slots[rows[prep]['recipeId']]==base.split() and prep in slots[rows[final]['recipeId']],prep
    assert slots[rows['永定芋子包']['recipeId']]==['芋泥','木薯粉','笋丁肉馅']
    for name,category,inputs in [('茶云豆花','ODD','豆腐 龙井茶'),('糖衣笋丁','ODD','笋丁 糖'),
                                 ('糖霜蒜山','DARK','蒜瓣 糖霜'),('姜汁醋冻','DARK','鲜姜汁 醋汁 食用凝冻底'),
                                 ('葱香茶雪','DARK','葱花 龙井茶 碎冰'),('糖衣剁椒球','DARK','剁椒 糖霜 糯米团')]:
        assert rows[name]['collection']==category and slots[rows[name]['recipeId']]==inputs.split(),name
    print('Five preparation chains, one-step taro parcel and six side-book recipes passed.')


def check_failures(d):
    def reject(data,message):
        try: validate_cuisines(data)
        except ValueError as e:
            assert message in str(e),str(e)
        else: raise AssertionError('未检出 '+message)
    copy=dict(d,ArtSource=[*d['ArtSource'],d['ArtSource'][0]])
    reject(copy,'重复键')
    copy=deepcopy(d)
    dish=next(r for r in copy['Dish'] if r['collection']=='PREP')
    rows=[r for r in copy['RecipeInput'] if r['recipeId']==dish['recipeId']]
    rows[0]['selector']=dish['id']
    next(r for r in copy['CandidateIndex'] if r['recipeId']==dish['recipeId'])['inputKey']='+'.join(sorted(r['selector'] for r in rows))
    reject(copy,'未从常驻基础料到达')
    copy=deepcopy(d)
    copy['ArtSource'][0]['sourcePath']='缺失/缺图.png'
    try: check_images(copy)
    except ValueError as e: assert '缺图.png' in str(e)
    else: raise AssertionError('未检出缺图')
    print('Negative controls: duplicate ID, unreachable preparation cycle and missing PNG rejected.')


if __name__=='__main__':
    data=check_books()
    check_pdf(data)
    check_preparations(data)
    check_images(data)
    check_failures(data)
    print('Editable workbooks, headers, cell types and JSON sets passed.')

