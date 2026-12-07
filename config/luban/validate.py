"""Check relationships that need more than a single Luban field validator."""

from collections import Counter, defaultdict
from itertools import combinations, combinations_with_replacement
import json
from math import comb


def require(condition, location, message):
    if not condition:
        raise ValueError(f"{location}: {message}")


def validate(tables, source):
    for table in tables:
        name = table["name"]
        fields = table["index"].split("+")
        seen = {}
        for number, row in enumerate(source[name], 2):
            require(row.keys() == table["fields"].keys(), f"{name} 第 {number} 行", "字段集合不一致")
            key = tuple(row[field] for field in fields)
            require(all(value is not None and value != "" for value in key),
                    f"{name} 第 {number} 行", "主键为空")
            require(key not in seen, f"{name} 第 {number} 行", f"主键 {key!r} 重复，首见第 {seen.get(key)} 行")
            seen[key] = number

    data = {name.split("_", 1)[0]: rows for name, rows in source.items()}
    ingredient = {r["id"]: r for r in data["Ingredient"]}
    dish = {r["id"]: r for r in data["Dish"]}
    require(ingredient.keys().isdisjoint(dish), "食材配置/料理成品", "物品 ID 重复")
    items = ingredient | dish
    tags = {r["tagId"]: r for r in data["Tag"]}
    states = {r["stateId"]: r for r in data["State"]}
    effects = {r["effectId"]: r for r in data["DishEffect"]}
    tools = {r["toolId"] for r in data["Tool"]}
    levels = {r["levelId"]: r for r in data["Level"]}

    flags = {r["key"]: r["value"] for r in data["GlobalSetting"]}
    for key in ("dishOccupiesSlot", "dishCanTriple", "prepSwipeEnabled"):
        require(type(flags.get(key)) is bool, key, "缺少必需的布尔规则")
    for row in data["GlobalSetting"]:
        kind = {"int": int, "boolean": bool, "string": str}.get(row["valueType"])
        require(type(row["value"]) is kind, row["key"], "值与 valueType 不一致")

    recipes = {}
    for group, category in (("NormalRecipe", "NORMAL"), ("OddRecipe", "ODD"), ("DarkRecipe", "DARK")):
        for row in data[group]:
            key = row["recipeId"]
            require(key not in recipes, key, "配方 ID 跨表重复")
            recipes[key] = row
            output = dish.get(row["outputDishId"])
            require(output and output["recipeId"] == key, key, "成品与配方关联不对称")
            require(row["category"] == output["category"] == category, key, "料理类别不一致")
    for key, row in dish.items():
        require(recipes.get(row["recipeId"], {}).get("outputDishId") == key, key, "成品没有对应产出配方")

    item_tags = defaultdict(set)
    for row in data["IngredientTag"]:
        item_tags[row["ingredientId"]].add(row["tagId"])
    slots = defaultdict(list)
    for row in data["RecipeInput"]:
        recipe_id = row["recipeId"]
        slots[recipe_id].append(row)
        selector = row["selector"]
        address = f"{recipe_id} 槽 {row['slotIndex']}"
        if row["selectorType"] == "TAG":
            require(tags.get(selector, {}).get("recipeSelectable"), address, f"标签 {selector} 不可选")
        else:
            require(items.get(selector, {}).get("canBeRecipeInput"), address, f"物品 {selector} 不可入配方")
        for alternate in row["alternativeIds"]:
            require(items.get(alternate, {}).get("canBeRecipeInput"), address, f"替代物品 {alternate} 不可入配方")
        require(not set(row["requiredStates"]) & set(row["forbiddenStates"]), address, "必需状态和禁止状态重叠")
        require(row["count"] == 1, address, "每槽 count 必须为 1")

    def matches(slots, remaining):
        if not slots:
            return not remaining
        slot = slots[0]
        for index, item_id in enumerate(remaining):
            item_states = set(items[item_id]["defaultStates"])
            if not set(slot["requiredStates"]) <= item_states or set(slot["forbiddenStates"]) & item_states:
                continue
            if slot["selectorType"] == "ID":
                selected = item_id == slot["selector"] or item_id in slot["alternativeIds"]
            else:
                selected = slot["selector"] in item_tags[item_id]
            if selected and matches(slots[1:], remaining[:index] + remaining[index + 1:]):
                return True
        return False

    for key, row in recipes.items():
        count = row["inputCount"]
        require(2 <= count <= 4, key, "输入数量超出 2–4")
        require(sorted(s["slotIndex"] for s in slots[key]) == list(range(1, count + 1)),
                key, "输入槽与 inputCount 不一致")
        require((row["matchType"] == "ATTRIBUTE") == any(s["selectorType"] == "TAG" for s in slots[key]),
                key, "匹配类型与输入槽不一致")
        example = row["exampleInputIds"]
        if not example:
            continue
        require(len(example) == count and all(item in items for item in example), key, "示例食材或数量无效")
        require(not any(set(row["forbiddenTags"]) & item_tags[item] for item in example), key, "示例命中禁止标签")
        require(matches(slots[key], example), key, "示例物品默认状态无法分配到输入槽")

    for row in data["DishEffect"]:
        params = row["params"]
        refs = [params[k] for k in ("state", "remove", "add") if k in params]
        refs += params.get("from", []) + params.get("excludeStates", [])
        require(all(state in states for state in refs), row["effectId"], "效果参数引用未知状态")
    for row in data["LevelMechanism"]:
        params = row["params"]
        for field, target in {
            "effectId": effects, "thawEffect": effects, "ingredientId": ingredient,
            "recipeId": recipes, "state": states,
        }.items():
            if field in params:
                require(params[field] in target, row["mechanismId"], f"{field} 引用未知值 {params[field]}")
        require(set(params.get("blockedToolIds", [])) <= tools, row["mechanismId"], "禁用道具引用未知值")

    interactions = {}
    for row in data["IngredientInteraction"]:
        pair = tuple(sorted((row["sourceId"], row["targetId"])))
        require(pair not in interactions, row["interactionId"], "无序交互对重复")
        interactions[pair] = row["interactionId"]

    board = defaultdict(dict)
    for row in data["BoardInstance"]:
        board[row["levelId"]][row["instanceId"]] = row
    for key, level in levels.items():
        instances = board[key]
        require(len(instances) == level["boardItemCount"], key, "boardItemCount 与实例数量不一致")
        require(set(level["toolStocks"]) <= tools, key, "道具库存引用未知道具")
        for instance, row in instances.items():
            for blocker in row["blockedBy"]:
                require(blocker in instances and instances[blocker]["layer"] > row["layer"], instance,
                        f"遮挡项 {blocker} 必须属于同一关且位于更高层")
    for row in data["LevelObjective"]:
        kind, target = row["type"], row["targetId"]
        if kind in {"CRAFT_DISH", "CRAFT_DARK_DISH"}:
            valid = target in dish and (kind != "CRAFT_DARK_DISH" or dish[target]["category"] == "DARK")
        elif kind in {"CLEAR_ITEM", "COLLECT_ITEM"}:
            valid = target in items
        else:
            valid = target is None
        require(valid, row["objectiveId"], f"目标类型 {kind} 与引用 {target!r} 不一致")

    if "MenuCard" in data:
        from validate_v11 import validate_cuisines
        validate_cuisines(data)
        return

    witness = defaultdict(list)
    for row in data["LevelWitness"]:
        witness[row["levelId"]].append(row)
    for key, rows in witness.items():
        created = set()
        for step, row in enumerate(sorted(rows, key=lambda r: r["stepIndex"]), 1):
            require(row["stepIndex"] == step, key, "见证路径步骤不连续")
            target = row["target"]
            if row["action"] == "CLICK":
                require(target in board[key], key, f"点击引用未知棋盘实例 {target}")
            else:
                recipe, separator, selected = target.partition("|")
                require(separator and recipe in recipes, key, f"路径引用未知配方 {recipe}")
                inputs = json.loads(selected)
                require(len(inputs) == recipes[recipe]["inputCount"] and len(set(inputs)) == len(inputs),
                        key, f"步骤 {step} 合成输入数量或实例去重失败")
                require(set(inputs) <= board[key].keys() | created, key, f"步骤 {step} 引用未知或尚未产出的实例")
                created.add(f"{key}_D{step:03d}")

    validate_coverage(data, ingredient, recipes, interactions)


def validate_coverage(data, ingredient, recipes, interactions):
    stats = {(r["inputCount"], r["resultClass"]): r for r in data["CoverageStats"]}
    ingredient_ids = sorted(ingredient)
    full_triples_by_pair = Counter()
    for size, name in ((2, "PairCoverage"), (3, "TripleCoverage"), (4, "QuadCoverageSample")):
        rows = data[name]
        counts = Counter(row["resultClass"] for row in rows)
        for row in rows:
            inputs = [row["ingredient" + letter] for letter in "ABCD"[:size]]
            key = row["combinationKey"]
            require(inputs == sorted(inputs) and key == "+".join(inputs), key, "组合键与成员不一致")
            candidates = row.get("candidateKeys", row.get("recipeIds", []))
            require(row["candidateCount"] == len(set(candidates)) == len(candidates),
                    key, "候选数与候选列表不一致")
            candidate_recipes = set()
            has_full_candidate = False
            for candidate in row.get("candidateKeys", []):
                recipe, separator, subset = candidate.partition("@")
                require(separator and recipe in recipes, key, f"候选引用未知配方 {recipe}")
                parts = subset.split("+")
                require(len(parts) == recipes[recipe]["inputCount"] and Counter(parts) <= Counter(inputs),
                        key, f"候选输入不是对应配方所需的有效子集 {candidate}")
                candidate_recipes.add(recipe)
                has_full_candidate |= len(parts) == size
            if size == 3:
                require(candidate_recipes == set(row["recipeIds"]), key, "recipeIds 与候选键的配方集合不一致")
                if has_full_candidate:
                    full_triples_by_pair.update(set(combinations(inputs, 2)))
        if size < 4:
            expected = {"+".join(ids) for ids in combinations_with_replacement(ingredient_ids, size)}
            require({row["combinationKey"] for row in rows} == expected, name, "明细未覆盖全部无序可重组合")
            for (count, category), stat in stats.items():
                if size == count:
                    require(counts[category] == stat["detailCount"] == stat["generatedCount"],
                            name, f"{category} 缓存数量与明细不一致")
    for row in data["PairCoverage"]:
        pair = row["ingredientA"], row["ingredientB"]
        require(row["tripleExtensions"] == full_triples_by_pair[pair], row["combinationKey"],
                "三件扩展数量与使用全部三件的候选不一致")
    for row in data["RecipeCoverageCheck"]:
        recipe = recipes[row["recipeId"]]
        fields = ("scope", "category", "matchType", "exampleInputIds")
        require(all(row[field] == recipe[field] for field in fields), row["recipeId"], "配方校验快照与配方不一致")
    for row in data["CoverageCheck"]:
        size = row["inputCount"]
        total = sum(stat["generatedCount"] for (count, _), stat in stats.items() if count == size)
        require(row["ingredientCount"] == len(ingredient) and
                row["theoreticalCount"] == row["enumeratedCount"] == row["detailCount"] ==
                total == comb(len(ingredient) + size - 1, size), "覆盖验算", f"{size} 件组合数量不一致")

    matrix = {row["ingredientId"]: row for row in data["InteractionMatrix"]}
    require(matrix.keys() == ingredient.keys(), "食材交互矩阵", "行食材范围不一致")
    for a, row in matrix.items():
        require(row.keys() - {"ingredientId", "name"} == ingredient.keys(), a, "矩阵列食材范围不一致")
        for b in ingredient:
            value = row[b]
            require(value == matrix[b][a], f"{a}/{b}", "交互矩阵不对称")
            pair = tuple(sorted((a, b)))
            expected = interactions.get(pair)
            if expected:
                expected_value = f"{expected} / {full_triples_by_pair[pair]}"
            else:
                expected_value = full_triples_by_pair[pair]
            require(type(value) is type(expected_value) and value == expected_value, f"{a}/{b}",
                    "矩阵交互或三件扩展数量不一致")
