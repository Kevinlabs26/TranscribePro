"""Generate the navy/cyan waveform microphone and Windows ICO sizes.

Run without arguments for the built-in design, or pass a source PNG.
Pillow is a build-time image tool; it is not shipped as an app dependency.
"""
from __future__ import annotations

import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT / "build"
SIZES_ICO = [16, 24, 32, 48, 64, 128, 256]
TRAY_SIZES = [16, 24, 32]


def draw_icon(size: int = 1024) -> Image.Image:
    # Render at master resolution before downsampling for smooth small icons.
    image = Image.new("RGBA", (1024, 1024))
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((0, 0, 1023, 1023), radius=220, fill="#10213b")
    accent = "#59d8f5"
    small = size <= 24
    positions = [416, 512, 608] if small else [384, 448, 512, 576, 640]
    heights = [112, 172, 112] if small else [80, 128, 164, 128, 80]
    width = 76 if small else 44
    for x, height in zip(positions, heights):
        draw.rounded_rectangle((x-width/2, 384-height, x+width/2, 384+height),
                               radius=width/2, fill=accent)
    stroke = 64 if small else 48
    # One microphone cradle and stand; no surrounding rings or text.
    draw.arc((306, 336, 718, 748), 0, 180, fill=accent, width=stroke)
    for x in (306+stroke/2, 718-stroke/2):
        draw.ellipse((x-stroke/2, 432-stroke/2, x+stroke/2, 432+stroke/2), fill=accent)
        draw.rectangle((x-stroke/2, 432, x+stroke/2, 544), fill=accent)
    draw.rectangle((512-stroke/2, 728, 512+stroke/2, 808), fill=accent)
    draw.rounded_rectangle((410, 790, 614, 834), radius=22, fill=accent)
    return image.resize((size, size), Image.Resampling.LANCZOS)


def load_source(path: Path) -> Image.Image:
    im = Image.open(path).convert("RGBA")
    # square crop center
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    im = im.crop((left, top, left + side, top + side))
    return im.resize((1024, 1024), Image.Resampling.LANCZOS)


def make_ico_from_images(images: list[Image.Image], dest: Path) -> None:
    images = sorted(images, key=lambda im: im.width, reverse=True)
    images[0].save(dest, format="ICO", sizes=[im.size for im in images],
                   append_images=images[1:])
    # Check every actual ICO frame: smaller optimized glyphs must survive export.
    with Image.open(dest) as icon:
        assert icon.ico.sizes() == {im.size for im in images}
        for image in images:
            assert icon.ico.getimage(image.size).convert("RGBA").tobytes() == image.tobytes()


def main() -> None:
    BUILD.mkdir(parents=True, exist_ok=True)
    preferred = BUILD / "app-icon-source.png"
    source = Path(sys.argv[1]) if len(sys.argv) > 1 else preferred
    if len(sys.argv) > 1 or source.exists():
        master = load_source(source)
        frames = {size: master.resize((size, size), Image.Resampling.LANCZOS)
                  for size in SIZES_ICO}
    else:
        master = draw_icon()
        frames = {size: draw_icon(size) for size in SIZES_ICO}
    master.save(BUILD / "app-icon-1024.png")
    frames[256].save(BUILD / "icon-256.png")
    docs = ROOT.parent / "docs/assets"
    if docs.is_dir():
        master.resize((512, 512), Image.Resampling.LANCZOS).save(docs / "app-icon.png")
    make_ico_from_images(list(frames.values()), BUILD / "icon.ico")
    make_ico_from_images([frames[size] for size in TRAY_SIZES], BUILD / "tray-icon.ico")
    frames[32].resize((256, 256), Image.Resampling.NEAREST).save(BUILD / "icon-preview-taskbar-32.png")
    print("Generated PNG/ICO assets; all 7 app and 3 tray frames verified.")


if __name__ == "__main__":
    main()
