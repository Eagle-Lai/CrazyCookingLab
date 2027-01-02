"""V1.1 relational checks after Luban resolves field references."""
from collections import Counter, defaultdict
from math import comb
import re
from validate import require


def index(rows, key):
    result = {r[key]: r for r in rows}
    require(len(result) == len(rows), key, "重复键")
    return result


def validate_cuisines(d):
    translations = index(d['Localization'], 'source')
    require(any(r['id'].startswith('Boot.') for r in translations.values()), '多语言', '缺少启动文案')
    for row in translations.values():
        for field in ('source', 'zhHans', 'zhHant', 'en'):
            require(row[field].strip(), row['id'], f'{field} 为空')
        require(not re.search(r'[\u3400-\u9fff]', row['en']), row['id'], '英文中含未翻译的汉字')
        params = [Counter(re.findall(r'\{\d+\}', row[field])) for field in ('zhHans', 'zhHant', 'en')]
        require(params[0] == params[1] == params[2], row['id'], '三种语言的占位符不一致')
    dishes = index(d['Dish'], 'id')
    items = index(d['Ingredient'] + d['Dish'], 'id')
    index(items.values(), 'name')
    cards = index(d['MenuCard'], 'dishId')
    evidence = index(d['MenuEvidence'], 'dishId')
    journals = index(d['Journal'], 'dishId')
    levels = index(d['Level'], 'levelId')
    arts = index(d['ArtSource'], 'artId')
    slots = defaultdict(list)
    for row in sorted(d['RecipeInput'], key=lambda r:r['slotIndex']):
        slots[row['recipeId']].append(row)
    materials = {k for k,v in items.items() if v['canBeRecipeInput']}
    basics = {k for k,v in items.items() if v['acquisition']=='BASE'}
    require(len(materials)==353 and len(basics)==348,'备料池','取得方式或牌数异常')
    reachable = set(basics)
    candidates = index(d['CandidateIndex'],'recipeId')
    for dish in dishes.values():
        recipe = dish['recipeId']
        rows = slots[recipe]
        require(all(r['selectorType']=='ID' and not r['alternativeIds'] and r['count']==1 for r in rows),
                recipe,'当前候选索引只覆盖每槽一个独立实例的精确配方')
        for slot in rows:
            require(slot['selector'] in materials,recipe,'输入不可领取或不可入配方')
        require(dish['acquisition']=='CONFIRM' and not dish['canTripleMatch'],dish['id'],'成品取得方式或三同资格错误')
        require(dish['canBeRecipeInput']==(dish['collection']=='PREP'),dish['id'],'中间料身份错误')
        require(candidates[recipe]['inputKey']=='+'.join(sorted(r['selector'] for r in rows)) and candidates[recipe]['size']==len(rows),
                recipe,'候选索引与输入槽不一致')
    require(set(candidates)=={r['recipeId'] for r in dishes.values()},'CandidateIndex','缺失或孤立的配方')
    while True:
        more={k for k,v in dishes.items() if all(s['selector'] in reachable for s in slots[v['recipeId']])}-reachable
        if not more: break
        reachable.update(more)
    require(reachable==items.keys(),'配方可达性',f'未从常驻基础料到达 {sorted(items.keys()-reachable)}')
    require(Counter(v['collection'] for v in dishes.values())=={'FORMAL':160,'PREP':5,'ODD':2,'DARK':len(d['DarkRecipe'])},'产物归属','收藏分母错误')
    require(set(cards)==set(evidence)=={k for k,v in dishes.items() if v['collection']=='FORMAL'},'正式册','卡片或溯源缺失')
    require(set(journals)=={k for k,v in cards.items() if v['discovery']=='寻艺'},'手记','寻艺指向不一致')
    source_ids=set(index(d['CultureSource'],'id'))
    for k,card in cards.items():
        e=evidence[k]
        require([items[r['selector']]['name'] for r in slots[dishes[k]['recipeId']]]==e['materialNames'],k,'输入槽与菜单逐行记录不一致')
        require(card['sourceIds'] and set(card['sourceIds'])<=source_ids,k,'资料外键无效')
        require(card['relatedDishId'] in cards and card['relatedDishId']!=k,k,'关联菜无效')
    counts=Counter(len(e['materialNames']) for e in evidence.values())
    require(counts=={2:23,3:96,4:41} and len({v for e in evidence.values() for v in e['materialNames']})==344,
            '末次确认','用料分布或原文料名数不符')
    order=sorted(d['Cuisine'],key=lambda r:r['sortIndex'])
    require([c['name'] for c in order]==[s+'菜' for s in '湘鲁粤浙川苏徽闽'],'菜系','次序错误')
    tier_counts=[(10,6,4),(8,7,5),(7,9,4),(7,9,4),(7,9,4),(6,9,5),(7,10,3),(6,10,4)]
    objectives=defaultdict(list)
    for goal in d['LevelObjective']:
        if goal['type'].startswith('CRAFT_'): objectives[goal['levelId']].append(goal['targetId'])
    order_dishes = {dish for goals in objectives.values() for dish in goals}
    cookbook_dishes = set()

    def base_cost(dish_id):
        if dish_id in basics:
            return Counter({dish_id: 1})
        cost = Counter()
        for slot in slots[dishes[dish_id]['recipeId']]:
            cost.update(base_cost(slot['selector']))
        return cost

    for row in d['CookbookChallenge']:
        level_id = row['levelId']
        level = levels.get(level_id)
        require(level and level['mode'] == 'MAIN' and not level['requireBoardEmpty'] and
                not level['moveLimit'] and not level['timeLimitSeconds'], level_id, '图鉴加做应放在无清盘、步数或计时限制的正篇')
        cost = Counter()
        require(row['dishIds'], level_id, '缺少加做料理')
        for dish_id in row['dishIds']:
            require(dish_id in dishes and dish_id not in order_dishes | cookbook_dishes, dish_id, '图鉴加做重复或料理不存在')
            require(dish_id not in cards or cards[dish_id]['cuisineId'] == level['cuisineId'], dish_id, '加做菜系与正篇不一致')
            cookbook_dishes.add(dish_id)
            cost |= base_cost(dish_id)
        require(Counter(row['ingredientIds']) == cost and sum(cost.values()) <= level['trayCapacity'],
                level_id, '加做区缺料、用料数量不符或超出槽容量')
    require(order_dishes | cookbook_dishes == dishes.keys(), '图鉴挑战', '缺少对应关卡的料理')
    for ci,c in enumerate(order):
        menu=[r for r in cards.values() if r['cuisineId']==c['id']]
        require(tuple(sum(r['tier']==tier for r in menu) for tier in ('日常家味','地方招牌','高端宴席'))==tier_counts[ci],c['id'],'档次数量不符')
        require(Counter((bool(r['routeId']),r['discovery']) for r in menu)=={(False,'明单'):3,(False,'寻艺'):1,(True,'明单'):14,(True,'寻艺'):2},c['id'],'正篇/地方分布错误')
        require((c['sealCount'],c['folioCount'])==(20,3),c['id'],'收藏阈值错误')
    groups = {'南北差异','地方风味','味道反差','口感变化','香气碰撞'}
    require({r['darkGroup'] for r in d['DarkRecipe']} == groups and
            all(r['originLabel'] and r['tastingNote'] and (r['originLabel'] != '厨房试作') == (r['darkGroup'] in ('地方风味','南北差异'))
                for r in d['DarkRecipe']), 'DarkRecipe', '分类、来源或品尝说明错误')
    dark_recipes = {r['outputDishId']: r for r in d['DarkRecipe']}
    for dish, recipe in dark_recipes.items():
        partner = recipe['partnerDishId']
        if recipe['darkGroup'] == '南北差异':
            require(partner != dish and partner in dark_recipes and dark_recipes[partner]['partnerDishId'] == dish,
                    dish, '南北差异应双向关联两道不同的料理')
        else:
            require(partner is None, dish, '只有南北差异有配对成品')
    dark_orders = [k for l in levels.values() if l['mode']=='DARK' for k in objectives[l['levelId']] if dishes[k]['collection']=='DARK']
    require(Counter(dark_orders)==Counter(r['outputDishId'] for r in d['DarkRecipe']), 'DarkRecipe', '挑战与菜谱应逐一对应')
    require(Counter(r['mode'] for r in levels.values())=={'MAIN':36,'LOCAL':64,'DARK':len(d['DarkRecipe'])},'关卡','模式数量错误')
    main=sorted((r for r in levels.values() if r['mode']=='MAIN'),key=lambda r:r['position'])
    for previous,current in zip([None]+main,main):
        require(current['openAfter']==(previous['levelId'] if previous else None),current['levelId'],'正篇解锁错误')
        require(all(cards[k]['discovery']=='明单' for k in objectives[current['levelId']]),current['levelId'],'正篇必做菜含寻艺或另册')
    for l in levels.values():
        seen=set()
        k=l['levelId']
        while k:
            require(k not in seen and k in levels,l['levelId'],'解锁环或悬空引用')
            seen.add(k);k=levels[k]['openAfter']
        if l['mode']=='DARK': require(not l['openAfter'],l['levelId'],'挑战应常驻')
    for route in d['Route']:
        r=route['id']
        feature=levels.get(route['featureLevelId'])
        require(route['featureLevelId'] is None or (feature and feature['mode']=='MAIN' and feature['cuisineId']==route['cuisineId']),r,'路线推荐关错误')
        menu=sorted([k for k,c in cards.items() if c['routeId']==r],key=lambda k:evidence[k]['row'])
        desks=sorted([l for l in levels.values() if l['routeId']==r],key=lambda l:l['position'])
        require(len(desks)==4 and len(menu)==8,r,'路线内容不足')
        for j,l in enumerate(desks):
            require(l['openAfter'] is None and objectives[l['levelId']]==menu[2*j:min(7,2*j+2)],l['levelId'],'委托应从开局任选且食单须与桌次相符')
        require(journals[menu[7]]['rewardLevelId']==desks[3]['levelId'],r,'第4桌领图错误')
    uses=set()
    for group in ['Dish','Ingredient','Route','Cuisine','Backdrop','MenuCard','Journal']:
        for row in d[group]:
            uses.update(v for k,v in row.items() if k=='artId' or k.endswith('ArtId'))
    require(uses==set(arts)==set(index(d['Art'],'artId')),'素材双向绑定',f'未绑定 {set(arts)-uses}；悬空 {uses-set(arts)}')
    index(arts.values(),'sourcePath');index(arts.values(),'targetPath')
    for j in journals.values():
        require(levels[j['rewardLevelId']]['rewardJournalId']==j['id'] and j['discoverEvent']=='CraftResolved' and j['rewardEvent']=='FirstLevelWin',j['id'],'领图与发现事件或双向引用错误')
    for row in d['CoverageSummary']:
        size=row['size']; group=[r for r in candidates.values() if r['size']==size]
        require(row['pool']==len(materials) and row['universe']==comb(len(materials)+size-1,size) and
                row['recipes']==len(group) and row['positive']==len({v['inputKey'] for v in group}) and
                row['sampleCount']==comb(len(row['samplePool'])+size-1,size),size,'覆盖统计错误')
    require({r['levelId'] for r in d['LevelWitness']}==set(levels)==set(index(d['LevelCheck'],'levelId')),'回放范围','存在无路径的关卡')

