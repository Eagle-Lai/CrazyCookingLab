"""Pack the legacy 156 px dish icons as indexed PNGs in the WeChat build."""
import io
import json
import re
import sys
from pathlib import Path

from PIL import Image


def pack(project, build):
    source = project / "assets/bundles/dish-art"
    # Shared textures can be emitted in a dependency bundle. Match the shipped UUID.
    native = {file.stem: file for file in build.rglob("*.png") if file.parent.parent.name == "native"}
    saved = 0
    count = 0
    for png in sorted(source.glob("*.png")):
        if not re.fullmatch(r"[dno][0-9]{3}", png.stem):
            continue
        uuid = json.loads(png.with_suffix(".png.meta").read_bytes())["uuid"]
        target = native[uuid]
        with Image.open(png) as image, Image.open(target) as shipped:
            if image.size != shipped.size:
                raise ValueError(f"Unexpected build dimensions for {png.name}")
            encoded = io.BytesIO()
            image.convert("RGBA").quantize(256, method=Image.Quantize.FASTOCTREE).save(
                encoded, "PNG", optimize=True)
        data = encoded.getvalue()
        if len(data) < target.stat().st_size:
            saved += target.stat().st_size - len(data)
            temporary = target.with_suffix(".packing")
            temporary.write_bytes(data)
            temporary.replace(target)
            count += 1
    print(f"WeChat legacy portraits: {count} optimized, {saved:,} bytes saved")


if __name__ == "__main__":
    pack(Path(__file__).resolve().parents[1], Path(sys.argv[1]).resolve())
