# -*- coding: utf-8 -*-
"""
班务星 · 图标资源生成流水线
===========================

输入：front/icon-new-source.png（1254x1254，带白边的原始图标）

流程：
  1) 高清修复：Lanczos 二倍放大 + LAB 亮度通道轻度 USM 锐化（不改变画面内容）
  2) 去白边：按实测卡片边界裁切（去掉四周白边与外发光阴影），
     再套上实测圆角（半径 = 边长的 23.3%）的抗锯齿遮罩，圆角外全透明
  3) 输出：
     - icon-master-2048.png          主图（2048 RGBA，圆角外透明）
     - icon-512.png                  512 尺寸主图
     - public/images/app-icon.png    App 启动页图标（Launch.tsx 使用）
     - public/favicon.png            网页图标
     - android .../res/mipmap-*/     ic_launcher / ic_launcher_round / ic_launcher_foreground
     - android .../res/drawable*/    splash.png（各屏幕密度的启动背景）

用法： python front/scripts/gen-icon-assets.py
"""
import os
import sys
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
FRONT = os.path.dirname(HERE)
RES = os.path.join(FRONT, "android", "app", "src", "main", "res")

SRC = os.path.join(FRONT, "icon-new-source.png")

# ---- 实测参数（基于 1254x1254 原图像素分析）---------------------------------
# 卡片内部边界：左 104 / 右 1147 / 上 110 / 下 1150（边界外是白边与外发光阴影）
CARD_LEFT, CARD_TOP = 105, 110
CARD_SIZE = 1041                      # 正方形裁切边长（1254 尺度）
CORNER_RATIO = 0.2333                 # 圆角半径 / 卡片边长（实测 243.5 / 1044）
SHARPEN = (1.6, 42, 2)                # USM: radius, percent, threshold

SPLASH_BG = (168, 212, 245)           # #A8D4F5 启动背景色（沿用原设计）

DENSITIES = {"mdpi": 1.0, "hdpi": 1.5, "xhdpi": 2.0, "xxhdpi": 3.0, "xxxhdpi": 4.0}
LAUNCHER_SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}

# 启动背景：沿用原工程的屏幕规格
SPLASH_SPECS = {
    "drawable": (480, 800, 0.35),
    "drawable-port-hdpi": (480, 800, 0.35),
    "drawable-port-xhdpi": (720, 1280, 0.30),
    "drawable-port-xxhdpi": (1080, 1920, 0.28),
    "drawable-port-xxxhdpi": (1440, 2560, 0.25),
    "drawable-land-hdpi": (800, 480, 0.35),
    "drawable-land-xhdpi": (1280, 720, 0.30),
    "drawable-land-xxhdpi": (1920, 1080, 0.28),
    "drawable-land-xxxhdpi": (2560, 1440, 0.25),
}


def restore_upscale(src: Image.Image, factor: float) -> Image.Image:
    """高清修复：Lanczos 重建 + 仅对亮度通道做轻度锐化，避免彩色描边。"""
    w, h = src.size
    big = src.resize((int(round(w * factor)), int(round(h * factor))), Image.LANCZOS)
    radius, percent, threshold = SHARPEN
    lab = big.convert("LAB")
    l, a, b = lab.split()
    l = l.filter(ImageFilter.UnsharpMask(radius=radius, percent=percent, threshold=threshold))
    return Image.merge("LAB", (l, a, b)).convert("RGB")


def rounded_mask(size: int, radius: float, ss: int = 4) -> Image.Image:
    """抗锯齿圆角遮罩（4 倍超采样后降采样）。"""
    big = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(big)
    r = radius * ss
    d.rounded_rectangle([0, 0, size * ss - 1, size * ss - 1], radius=r, fill=255)
    return big.resize((size, size), Image.LANCZOS)


def circle_mask(size: int, ss: int = 4) -> Image.Image:
    big = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(big)
    d.ellipse([0, 0, size * ss - 1, size * ss - 1], fill=255)
    return big.resize((size, size), Image.LANCZOS)


def build_master() -> Image.Image:
    """返回 2048px 主图：已去白边、四角透明。"""
    src = Image.open(SRC).convert("RGB")
    print(f"源图: {src.size[0]}x{src.size[1]}")

    # 1) 高清修复（放大到 ~2 倍后再裁切，保证遮罩与缩放都在更高分辨率下进行）
    scale = 2.0
    up = restore_upscale(src, scale)
    print(f"高清修复: -> {up.size[0]}x{up.size[1]} (Lanczos + USM {SHARPEN})")

    # 2) 裁掉四周白边（只取卡片本体）
    box = (
        int(round(CARD_LEFT * scale)),
        int(round(CARD_TOP * scale)),
        int(round((CARD_LEFT + CARD_SIZE) * scale)),
        int(round((CARD_TOP + CARD_SIZE) * scale)),
    )
    card = up.crop(box)
    print(f"去白边裁切: box={box} -> {card.size[0]}x{card.size[1]}")

    # 3) 统一尺寸 + 圆角遮罩（圆角外透明）
    master_size = 2048
    card = card.resize((master_size, master_size), Image.LANCZOS)
    mask = rounded_mask(master_size, CORNER_RATIO * master_size)
    out = card.convert("RGBA")
    out.putalpha(mask)
    print(f"主图: {master_size}x{master_size} RGBA, 圆角半径={CORNER_RATIO * master_size:.1f}px")
    return out


def save_png(img: Image.Image, path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path, "PNG", optimize=True)
    print(f"  + {os.path.relpath(path, FRONT)}  {img.size[0]}x{img.size[1]}  {os.path.getsize(path) / 1024:.1f} KB")


def gen_launcher(master: Image.Image) -> None:
    print("\n[Android 桌面图标]")
    for dens, size in LAUNCHER_SIZES.items():
        base = os.path.join(RES, f"mipmap-{dens}")

        # 传统方形图标（Android 8 以下 / 不支持自适应图标的启动器）
        icon = master.resize((size, size), Image.LANCZOS)
        save_png(icon, os.path.join(base, "ic_launcher.png"))

        # 圆形图标：白底圆 + 内缩的图标
        circ = Image.new("RGBA", (size, size), (255, 255, 255, 0))
        d = ImageDraw.Draw(circ)
        d.ellipse([0, 0, size - 1, size - 1], fill=(255, 255, 255, 255))
        inner = int(round(size * 0.88))
        card = master.resize((inner, inner), Image.LANCZOS)
        off = (size - inner) // 2
        circ.alpha_composite(card, (off, off))
        circ.putalpha(Image.composite(circ.getchannel("A"), Image.new("L", (size, size), 0), circle_mask(size)))
        save_png(circ, os.path.join(base, "ic_launcher_round.png"))

        # 自适应图标前景：108dp 画布，图标占 72dp（即 66.7%），四周透明
        canvas = int(round(108 * DENSITIES[dens]))
        fg = Image.new("RGBA", (canvas, canvas), (255, 255, 255, 0))
        icon_size = int(round(canvas * 72 / 108))
        card = master.resize((icon_size, icon_size), Image.LANCZOS)
        off = (canvas - icon_size) // 2
        fg.alpha_composite(card, (off, off))
        save_png(fg, os.path.join(base, "ic_launcher_foreground.png"))


def gen_splash(master: Image.Image) -> None:
    print("\n[Android 启动背景]")
    for dens, (w, h, ratio) in SPLASH_SPECS.items():
        canvas = Image.new("RGBA", (w, h), SPLASH_BG + (255,))
        icon_size = int(round(min(w, h) * ratio))
        card = master.resize((icon_size, icon_size), Image.LANCZOS)
        off = ((w - icon_size) // 2, (h - icon_size) // 2)
        canvas.alpha_composite(card, off)
        save_png(canvas.convert("RGB"), os.path.join(RES, dens, "splash.png"))


def gen_web(master: Image.Image) -> None:
    print("\n[Web 图标]")
    save_png(master.resize((512, 512), Image.LANCZOS), os.path.join(FRONT, "public", "images", "app-icon.png"))
    save_png(master.resize((256, 256), Image.LANCZOS), os.path.join(FRONT, "public", "favicon.png"))


def main() -> int:
    if not os.path.exists(SRC):
        print(f"找不到源图: {SRC}", file=sys.stderr)
        return 1

    master = build_master()
    save_png(master, os.path.join(FRONT, "icon-master-2048.png"))
    save_png(master.resize((512, 512), Image.LANCZOS), os.path.join(FRONT, "icon-512.png"))

    gen_launcher(master)
    gen_splash(master)
    gen_web(master)
    print("\n完成。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
