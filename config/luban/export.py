"""Export the editable Luban workbooks and verify the project's typed JSON."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from urllib.parse import urlsplit
from xml.etree import ElementTree

from validate import validate


ROOT = Path(__file__).resolve().parent
SCHEMA = ROOT / "Defines" / "tables.xml"
OUTPUTS = {
    "run": ROOT.parent.parent / "assets" / "resources" / "config",
    "qa": ROOT / "json" / "QA",
    "doc": ROOT / "json" / "DOC",
}
CULTURE_INDEX = ROOT.parent.parent / "assets" / "scripts" / "ui" / "CultureSources.ts"
BOOT_INDEX = CULTURE_INDEX.with_name("BootLanguage.ts")
JSON_FIELDS = {
    "Overview": {"actual", "target"},
    "GlobalSetting": {"value"},
    "DishEffect": {"params"},
    "LevelMechanism": {"params"},
}
SOURCE_TYPES = {
    "string": (str,),
    "enum": (str,),
    "int": (int,),
    "boolean": (bool,),
    "string[]": (list,),
    "JSON": (dict,),
    "number|string": (int, float, str),
    "string|int|boolean": (str, int, bool),
}


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"重复 JSON 属性 {key!r}")
        result[key] = value
    return result


def parse_json(text):
    return json.loads(text, object_pairs_hook=unique_object)


def compact_json(value):
    return json.dumps(value, ensure_ascii=False, allow_nan=False, separators=(",", ":"))


def read_json(path):
    return parse_json(path.read_text(encoding="utf-8-sig"))


def write_rows(path, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    # One record per line keeps the full coverage exports usable in diffs.
    body = ",\n".join("  " + compact_json(row) for row in rows)
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text("[\n" + body + "\n]\n", encoding="utf-8", newline="\n")
    temporary.replace(path)


def fields_as_json(table):
    name = table["name"].split("_", 1)[0]
    if name == "InteractionMatrix":
        return set(table["fields"]) - {"ingredientId", "name"}
    return JSON_FIELDS.get(name, ())


def workbook_rows(table, records):
    fields = table["fields"]
    containers = {field for field, kind in fields.items() if kind.startswith(("list,", "map,"))}
    json_fields = containers | set(fields_as_json(table))
    yield ["##var", *(f"{field}#format=json" if field in containers else field for field in fields)]
    yield ["##type", *fields.values()]
    yield ["##comment", *table["comments"].values()]
    for record in records:
        values = []
        for field in fields:
            value = record[field]
            if field == "toolStocks":
                value = list(value.items())
            values.append(compact_json(value) if field in json_fields else value)
        yield [None, *values]


def build_workbooks(args, work, tables, source):
    payload = work / "workbooks.json"
    payload.write_text(
        compact_json([
            {"name": table["name"], "sheet": table["sheet"],
             "rows": list(workbook_rows(table, source[table["name"]]))}
            for table in tables
        ]),
        encoding="utf-8",
    )
    env = os.environ.copy()
    if args.artifact_node_modules:
        env["LUBAN_ARTIFACT_NODE_MODULES"] = str(args.artifact_node_modules.resolve())
    subprocess.run(
        ["node", str(ROOT / "write_xlsx.mjs"), str(payload), str(work / "Datas")],
        check=True, env=env,
    )


def from_luban(table, row):
    row = dict(row)
    for field in fields_as_json(table):
        row[field] = parse_json(row[field])
    if "toolStocks" in row:
        row["toolStocks"] = unique_object(row["toolStocks"])
    for field, kind in table["fields"].items():
        if "?" in kind.split("#", 1)[0]:
            row.setdefault(field, None)
    return row


def source_value(value, kind, required, address):
    if value is None:
        if required:
            raise ValueError(f"{address} 缺少必填值")
        return None
    if kind in {"string[]", "JSON"}:
        try:
            value = parse_json(value)
        except (TypeError, ValueError) as error:
            raise ValueError(f"{address} JSON 无效: {error}") from error
    if type(value) not in SOURCE_TYPES[kind]:
        raise ValueError(f"{address} 期望 {kind}，实际为 {type(value).__name__}")
    if kind == "string[]" and any(type(element) is not str for element in value):
        raise ValueError(f"{address} 数组含有非字符串元素")
    if kind == "int" and not (-2**31 <= value < 2**31):
        raise ValueError(f"{address} 超出 Luban int 范围")
    if required and isinstance(value, str) and not value.strip():
        raise ValueError(f"{address} 必填文本为空")
    return value


def read_workbook(path, tables):
    from openpyxl import load_workbook
    from openpyxl.utils import get_column_letter

    cached = load_workbook(path, read_only=True, data_only=True)
    expressions = load_workbook(path, read_only=True, data_only=False)
    try:
        dictionary = unique_object(
            ((row[0], row[2]), row[1:]) for row in list(cached["数据字典"].values)[1:]
        )
        if set(cached.sheetnames) != {table["sheet"] for table in tables}:
            raise ValueError("工作簿的页签与 Luban 定义不一致")
        if set(dictionary) != {(t["sheet"], field) for t in tables for field in t["fields"]}:
            raise ValueError("数据字典的字段与 Luban 定义不一致")
        result = {}
        formula_count = 0
        for table in tables:
            sheet = table["sheet"]
            values = iter(cached[sheet].iter_rows())
            formulas = iter(expressions[sheet].iter_rows())
            columns = tuple(cell.value for cell in next(values))
            next(formulas)
            if columns != tuple(table["fields"]):
                raise ValueError(f"{sheet} 表头与 Luban 定义不一致")
            rows = []
            for row_number, (value_row, formula_row) in enumerate(zip(values, formulas, strict=True), 2):
                if all(cell.value is None for cell in formula_row):
                    continue
                record = {}
                for col, (field, value, formula) in enumerate(zip(columns, value_row, formula_row, strict=True), 1):
                    address = f"{sheet}!{get_column_letter(col)}{row_number} ({field})"
                    if value.data_type == "e" or formula.data_type == "e":
                        raise ValueError(f"{address} Excel 错误 {value.value!r}")
                    if formula.data_type == "f":
                        formula_count += 1
                        if value.value is None:
                            raise ValueError(f"{address} 公式缺少缓存值，请在 Excel 中重算并保存")
                    role, _, kind, required, _, _ = dictionary[sheet, field]
                    if role.lower() != table["group"]:
                        raise ValueError(f"{address} 角色与 Luban 定义不一致")
                    if (sheet, field) == ("数据字典", "example"):
                        # The dictionary declares its example column required but contains blanks.
                        required = False
                    record[field] = source_value(value.value, kind, required, address)
                rows.append(record)
            result[table["name"]] = rows
        print(f"Excel: {len(tables)} sheets, {formula_count} cached formula cells")
        return result
    finally:
        cached.close()
        expressions.close()


def read_schema():
    root = ElementTree.parse(SCHEMA).getroot()
    beans = {bean.attrib["name"]: bean for bean in root.findall("bean")}
    return [
        {
            **table.attrib,
            "sheet": table.attrib["comment"],
            "fields": {
                field.attrib["name"]: field.attrib["type"]
                for field in beans[table.attrib["value"]].findall("var")
            },
            "comments": {
                field.attrib["name"]: field.attrib["comment"]
                for field in beans[table.attrib["value"]].findall("var")
            },
        }
        for table in root.findall("table")
    ]


def assert_rows_equal(table, expected, actual):
    if len(expected) != len(actual):
        raise ValueError(f"{table['name']} 导出前后行数不一致")
    for row_number, (before, after) in enumerate(zip(expected, actual, strict=True), 2):
        # JSON comparison also distinguishes true from 1 and preserves array order.
        if json.dumps(before, sort_keys=True) != json.dumps(after, sort_keys=True):
            raise ValueError(f"{table['name']} 第 {row_number} 行导出前后数据不一致")


def run(args):
    tables = read_schema()
    if any(table["output"] == "MenuCard" for table in tables):
        if args.workbook:
            raise ValueError("V1.1 的编辑源是 Datas/*.xlsx。要重放 V1.0 总工作簿迁移，请在单独目录解开 archive/V1.0.zip 并使用归档脚本。")
        expected_books = {table["input"] for table in tables}
        actual_books = {p.name for p in (ROOT / "Datas").glob("*.xlsx") if not p.name.startswith("~$")}
        if expected_books != actual_books:
            raise ValueError(f"Datas 与定义不一致。缺少 {expected_books - actual_books}，多出 {actual_books - expected_books}")
        if args.check:
            for group, folder in OUTPUTS.items():
                expected = {t["output"] for t in tables if t["group"] == group}
                actual = {p.stem for p in folder.glob("*.json")}
                if expected != actual:
                    raise ValueError(f"{folder} 的发布文件不一致。缺少 {expected - actual}，多出 {actual - expected}")
    source = read_workbook(args.workbook, tables) if args.workbook else None
    if source is not None:
        validate(tables, source)

    with TemporaryDirectory(prefix="crazy-cooking-luban-") as work:
        work = Path(work)
        rebuild = source is not None and not args.check
        conf = ROOT / "luban.conf"
        if rebuild:
            conf = work / "luban.conf"
            shutil.copy2(ROOT / "luban.conf", conf)
            shutil.copytree(ROOT / "Defines", work / "Defines")
            build_workbooks(args, work, tables, source)

        output = work / "output"
        cli = [args.dotnet, str(args.luban_dll.resolve())]
        help_text = subprocess.run([*cli, "--help"], capture_output=True, text=True,
                                   encoding="utf-8", errors="replace")
        options = help_text.stdout + help_text.stderr
        strict = "--strict" if "--strict" in options else "--validationFailAsError"
        if strict not in options:
            raise ValueError("Luban 不支持严格校验参数，请使用受支持版本")
        subprocess.run(
            [
                args.dotnet, str(args.luban_dll.resolve()), "--conf", str(conf),
                "-t", "all", "-d", "json", strict,
                "-x", f"outputDataDir={output}",
            ],
            check=True,
            cwd=work,
        )
        if {path.stem for path in output.glob("*.json")} != {table["output"] for table in tables}:
            raise ValueError("Luban 产出的 JSON 文件集合与配置表不一致")
        exported = {}
        for table in tables:
            name = table["name"]
            filename = f'{table["output"]}.json'
            exported[name] = [from_luban(table, row) for row in read_json(output / filename)]
            if source is not None:
                assert_rows_equal(table, source[name], exported[name])
            if args.check:
                actual = read_json(OUTPUTS[table["group"]] / filename)
                assert_rows_equal(table, exported[name], actual)
        validate(tables, exported)
        culture = []
        culture_name = next(table["name"] for table in tables if table["output"] == "CultureSource")
        for row in exported[culture_name]:
            url = urlsplit(row["url"])
            if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password:
                raise ValueError(f"禁止外部来源地址 {row['id']}")
            culture.append([row["id"], {"title": row["title"], "uri": row["url"]}])
        content = ("// Generated from Luban CultureSource by config/luban/export.py.\n"
                   "export const cultureSources = new Map<string, { title: string; uri: string }>(" +
                   json.dumps(culture, ensure_ascii=False, indent=4) + ");\n")
        # 首帧及资源加载出错时，完整语言表可能还不可用。
        boot = [row for row in exported["Localization_多语言"] if row["id"].startswith("Boot.")]
        boot_content = ("// 由 config/luban/export.py 从多语言表生成，请勿手改。\n"
                        "export const bootLanguage = " + json.dumps(boot, ensure_ascii=False, indent=4) + ";\n")
        if args.check:
            if BOOT_INDEX.read_text(encoding="utf-8") != boot_content:
                raise ValueError("启动文案与 Luban 多语言表不一致")
            if CULTURE_INDEX.read_text(encoding="utf-8") != content:
                raise ValueError("客户端文化来源白名单与 Luban 不一致")
        else:
            staged = {}
            for table in tables:
                if rebuild:
                    staged[ROOT / "Datas" / table["input"]] = work / "Datas" / table["input"]
                filename = table["output"] + ".json"
                target = OUTPUTS[table["group"]] / filename
                rows = exported[table["name"]]
                # 旧版存档按 JSON 字段顺序计算兼容标识。只改译文时保留其他表的原始顺序。
                if target.exists() and json.dumps(read_json(target), sort_keys=True) == json.dumps(rows, sort_keys=True):
                    continue
                source_file = work / filename
                write_rows(source_file, rows)
                staged[target] = source_file
            ts = work / CULTURE_INDEX.name
            ts.write_text(content, encoding="utf-8", newline="\n")
            staged[CULTURE_INDEX] = ts
            boot_ts = work / BOOT_INDEX.name
            boot_ts.write_text(boot_content, encoding="utf-8", newline="\n")
            staged[BOOT_INDEX] = boot_ts
            previous = {}
            try:
                for target, source_file in staged.items():
                    target.parent.mkdir(parents=True, exist_ok=True)
                    old = target.read_bytes() if target.exists() else None
                    payload = source_file.read_bytes()
                    if old == payload:
                        continue
                    temporary = target.with_suffix(target.suffix + ".publishing")
                    try:
                        temporary.write_bytes(payload)
                        temporary.replace(target)
                    finally:
                        temporary.unlink(missing_ok=True)
                    previous[target] = old
            except OSError:
                for target, old in reversed(previous.items()):
                    if old is None:
                        target.unlink()
                    else:
                        target.write_bytes(old)
                raise
        print(f"Verified {len(exported)} tables, {sum(map(len, exported.values()))} records")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", type=Path, help="拆分原工作簿。配合 --check 时用于原表比对")
    parser.add_argument("--artifact-node-modules", type=Path,
                        help="拆分原工作簿时，提供包含 @oai/artifact-tool 的 node_modules 路径")
    parser.add_argument("--luban-dll", type=Path, required=True)
    parser.add_argument("--dotnet", default="dotnet")
    parser.add_argument("--check", action="store_true", help="只核对生成结果与项目里的文件")
    args = parser.parse_args()
    if not args.luban_dll.is_file():
        parser.error("--luban-dll 必须指向 Luban.dll")
    if Path(args.dotnet).is_file():
        args.dotnet = str(Path(args.dotnet).resolve())
    run(args)


if __name__ == "__main__":
    main()
