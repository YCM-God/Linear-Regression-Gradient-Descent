"""检查 tests/artifacts/ 里的截图不是空白页（用 Pillow，Python 依赖已随环境提供）。

用法：
    python tests/check-screenshots.py

判定：文件存在、尺寸合理（宽 >= 600）、像素不单一（唯一颜色数 > 50）、
非背景像素占比 > 2%；并把每张图的统计打印出来。退出码 0 = 全部通过。
"""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

ARTIFACTS = Path(__file__).resolve().parent / "artifacts"
EXPECTED = [
    "smoke-initial-1280.png",
    "smoke-step4-1280.png",
    "smoke-nc-1280.png",
    "smoke-layout-1280.png",
    "smoke-layout-900.png",
    "smoke-layout-640.png",
    "smoke-zoom-data-1280.png",
    "particles-single.png",
    "particles-multi.png",
]


def analyze(path: Path) -> tuple[bool, str]:
    with Image.open(path) as im:
        rgb = im.convert("RGB")
        width, height = rgb.size
        colors = rgb.getcolors(maxcolors=1_000_000) or []
        unique = len(colors)
        background = rgb.getpixel((0, 0))
        bg_count = next((count for count, px in colors if px == background), 0)
        ratio = 1 - bg_count / (width * height)
        ok = width >= 600 and height >= 400 and unique > 50 and ratio > 0.02
        detail = (
            f"{path.name}: {width}x{height}, 唯一颜色 {unique}, "
            f"非背景占比 {ratio:.1%}, 背景 {background}"
        )
        return ok, detail


def main() -> int:
    failed = 0
    for name in EXPECTED:
        path = ARTIFACTS / name
        if not path.exists():
            print(f"[FAIL] 缺少截图 {name}")
            failed += 1
            continue
        ok, detail = analyze(path)
        print(f"[{'PASS' if ok else 'FAIL'}] {detail}")
        if not ok:
            failed += 1
    print(f"\n截图检查：{len(EXPECTED) - failed}/{len(EXPECTED)} 通过")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
