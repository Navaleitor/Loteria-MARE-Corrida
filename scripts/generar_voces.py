"""Genera las pistas de voz de la app (www/audio/<voz>/*.mp3) con Kokoro, una voz sintética libre que corre en tu PC.

    pip install kokoro-onnx lameenc
    python scripts/generar_voces.py CARPETA_MODELOS [v1|v2] [pistas...]

CARPETA_MODELOS debe tener kokoro-v1.0.onnx y voices-v1.0.bin, que se descargan de
https://github.com/thewh1teagle/kokoro-onnx/releases/tag/model-files-v1.0
Los nombres de las cartas se leen de www/js/app.js (lista CARTAS).
"""
import json
import re
import sys
from pathlib import Path

import lameenc
import numpy as np
from kokoro_onnx import Kokoro

RAIZ = Path(__file__).resolve().parent.parent
VOCES = {"v1": "ef_dora", "v2": "em_alex"}  # mujer, hombre
# Cartas cuya escritura se lee mal: aquí va como se pronuncian.
PRONUNCIAR = {"El Violoncello": "El Violonchelo"}
VELOCIDAD = 0.9
# Pistas que se entienden mejor a otra velocidad; con True, además, dichas con exclamación.
AJUSTES = {
    "v1": {"c3": 1.0, "c4": 1.0, "c9": 0.82, "c10": 1.0, "c15": 1.0, "c25": 0.82,
           "c33": 1.0, "n3": 1.0, "n6": 0.82, "n8": (1.0, True), "n11": 1.0, "n13": (1.0, True),
           "n20": 0.82},
    "v2": {"c4": (1.0, True), "c8": 0.75, "c10": 1.0, "c11": 1.0, "c15": 0.82, "c21": 0.75,
           "c31": 0.75, "c33": 1.0, "c38": 0.82, "c52": 0.82, "c54": 1.0, "n1": 1.0,
           "n5": (0.82, True), "n8": (1.0, True), "n11": (1.0, True), "n12": 1.0, "n15": 1.0, "n16": 1.0,
           "n20": 1.0, "n21": 0.82},
}
FRASES = {
    "corre": "¡Corre y se va!",
    "barajando": "Barajando de nuevo.",
    "loteria": "¡Lotería!",
    "acabo": "Se acabó la baraja.",
    "bonita": "¡Bonita!",
}
UNIDADES = ("cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis "
            "diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco "
            "veintiséis veintisiete veintiocho veintinueve").split()
DECENAS = {3: "treinta", 4: "cuarenta", 5: "cincuenta"}


def numero(n):
    if n < 30:
        return UNIDADES[n]
    d, u = divmod(n, 10)
    return DECENAS[d] + (f" y {UNIDADES[u]}" if u else "")


def cartas():
    js = (RAIZ / "www/js/app.js").read_text(encoding="utf-8")
    return json.loads(re.search(r"var CARTAS = (\[.*?\]);", js, re.S).group(1))


def limpiar(a, hz):
    """Quita el silencio de las orillas y empareja el volumen para que todas las cartas suenen igual."""
    v = hz // 100
    rms = np.sqrt(np.mean(a[: len(a) // v * v].reshape(-1, v) ** 2, axis=1))
    activos = np.flatnonzero(rms > rms.max() * 0.02)
    a = a[max(0, activos[0] * v - hz // 25): (activos[-1] + 1) * v + hz // 12]
    fuerte = rms[rms > rms.max() * 0.1]
    a = a * (0.16 / np.sqrt(np.mean(fuerte ** 2)))
    a = np.tanh(a / 0.95) * 0.95  # limita los picos sin tronar
    orilla = hz // 100
    a[:orilla] *= np.linspace(0, 1, orilla)
    a[-orilla:] *= np.linspace(1, 0, orilla)
    return a


def guardar_mp3(ruta, a, hz, kbps=64):
    e = lameenc.Encoder()
    e.set_bit_rate(kbps)
    e.set_in_sample_rate(hz)
    e.set_channels(1)
    e.set_quality(2)
    e.silence()
    pcm = (np.clip(a, -1, 1) * 32767).astype("<i2").tobytes()
    ruta.write_bytes(bytes(e.encode(pcm)) + bytes(e.flush()))


def main():
    modelos = Path(sys.argv[1])
    lineas = {f"c{i}": PRONUNCIAR.get(n, n) + "." for i, n in enumerate(cartas(), 1)}
    lineas.update({f"n{i}": numero(i).capitalize() + "." for i in range(1, len(cartas()) + 1)})
    lineas.update(FRASES)
    solo = sys.argv[3:]
    voz = Kokoro(str(modelos / "kokoro-v1.0.onnx"), str(modelos / "voices-v1.0.bin"))
    for clave in sys.argv[2:3] or VOCES:
        destino = RAIZ / "www/audio" / clave
        destino.mkdir(parents=True, exist_ok=True)
        for nombre, texto in lineas.items():
            if solo and nombre not in solo:
                continue
            vel = AJUSTES[clave].get(nombre, VELOCIDAD)
            if isinstance(vel, tuple):
                vel, texto = vel[0], "¡" + texto.rstrip(".") + "!"
            audio, hz = voz.create(texto, voice=VOCES[clave], speed=vel, lang="es-419")
            guardar_mp3(destino / f"{nombre}.mp3", limpiar(audio, hz), hz)
        print(clave, len(solo or lineas), "pistas")
    # Ruido casi inaudible (-66 dB) que se repite entre cartas para que la bocina Bluetooth no se duerma.
    hz = 24000
    ruido = np.random.default_rng(1).normal(0, 0.0005, hz * 10)
    guardar_mp3(RAIZ / "www/audio/fondo.mp3", ruido, hz, 32)


if __name__ == "__main__":
    main()
