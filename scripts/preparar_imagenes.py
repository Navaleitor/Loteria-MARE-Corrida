"""Copia las 54 figuras de Loterias-MARE-web/imagenes_loteria a www/img a un tamaño ligero para el teléfono.
Uso: python scripts/preparar_imagenes.py RUTA/imagenes_loteria"""
import sys, pathlib
from PIL import Image
src = pathlib.Path(sys.argv[1]); dst = pathlib.Path(__file__).resolve().parent.parent / "www" / "img"
dst.mkdir(parents=True, exist_ok=True)
for i in range(1, 55):
    im = Image.open(src / f"{i}.jpg").convert("RGB")
    im = im.resize((560, round(560 * im.height / im.width)), Image.LANCZOS)
    im.save(dst / f"{i}.jpg", quality=82, optimize=True, progressive=True)
print("listo:", dst)
