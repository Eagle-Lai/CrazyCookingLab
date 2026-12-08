"""Create Creator-sized PNGs from the registered, content-verified V1.1 masters."""

import hashlib
import io
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
MASTER = ROOT / 'output' / '八大菜系_明亮日光美术资源_V1.1'


def import_art(row):
    data = (MASTER / row['sourcePath']).read_bytes()
    if hashlib.sha256(data).hexdigest() != row['sha256']:
        raise ValueError(row['sourcePath'])
    with Image.open(io.BytesIO(data)) as image:
        if image.size != (row['width'], row['height']) or image.mode != row['colorMode']:
            raise ValueError(row['sourcePath'])
        category = row['category'].split('/')[0]
        limit = {
            # The transparent renditions serve compact icons and the missing-photo fallback.
            # Full-colour board and cookbook photos are rendered from the masters by import-food-photos.cjs.
            '原料与备料': (112, 112), '成品': (128, 128), '研究所试作': (128, 128), '挑战料理': (144, 96),
            '工艺': (424, 318), '图鉴': (256, 256), '背景': (480, 1040),
        }[category]
        image.thumbnail(limit, Image.Resampling.LANCZOS)
        palette = Image.Quantize.FASTOCTREE if image.mode == 'RGBA' else Image.Quantize.MEDIANCUT
        image = image.quantize(colors=256, method=palette)
        target = (ROOT / row['targetPath']).resolve()
        if not target.is_relative_to(ROOT / 'assets') or target.suffix != '.png':
            raise ValueError(row['targetPath'])
        target.parent.mkdir(parents=True, exist_ok=True)
        buffer = io.BytesIO()
        image.save(buffer, 'PNG', optimize=True)
        rendition = buffer.getvalue()
        if not target.exists() or target.read_bytes() != rendition:
            target.write_bytes(rendition)
        return len(rendition)


if __name__ == '__main__':
    rows = json.loads((ROOT / 'config/luban/json/DOC/ArtSource.json').read_text(encoding='utf8'))
    if len({row['targetPath'] for row in rows}) != len(rows):
        raise ValueError('ArtSource targetPath')
    with ThreadPoolExecutor(max_workers=6) as pool:
        size = sum(pool.map(import_art, rows))
    print(f'{len(rows)} Creator PNGs, {size:,} bytes')
