"""Genera las pistas de voz de la app (www/audio/<voz>/*.mp3) clonando la voz de una grabación, sin salir de tu PC.

    pip install qwen-tts lameenc librosa      (y torch con CUDA: necesita tarjeta NVIDIA)
    python scripts/generar_voces.py MODELO WHISPER REFERENCIAS VOZ [pistas...]

MODELO       carpeta de Qwen/Qwen3-TTS-12Hz-1.7B-Base (Hugging Face, Apache-2.0)
WHISPER      carpeta de openai/whisper-large-v3-turbo: escucha las tomas y elige la que mejor se entiende
REFERENCIAS  carpeta con ref_<voz>.wav (10 a 20 s de la persona hablando) y ref_<voz>.txt (lo que dice, exacto)
VOZ          edu, marta, ...
pistas       c1, n1, corre, x-lupita...; "nombres" son todos los nombres de jugadores. Sin nada, se hacen todas.

Las grabaciones de referencia NO van en el repositorio. Usa solo voces de personas que dieron su permiso.
Los nombres de las cartas se leen de www/js/app.js (lista CARTAS) y los de jugadores de www/js/nombres.js.
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

import lameenc
import librosa
import numpy as np
import torch
from qwen_tts import Qwen3TTSModel
from transformers import WhisperForConditionalGeneration, WhisperProcessor

RAIZ = Path(__file__).resolve().parent.parent
TOMAS = 4      # tomas de cada pista por ronda
RONDAS = 3     # rondas extra para las que no se entendieron
LOTE = 10      # tomas a la vez; si la memoria de la tarjeta se llena, baja este número
# Cartas cuya escritura se lee mal: aquí va como se pronuncian.
PRONUNCIAR = {
    "El Violoncello": "El Violonchelo", "Ximena": "Jimena", "Xime": "Jime", "Xavier": "Javier", "Jair": "Yaír", "Yahir": "Yaír",
    "Jacqueline": "Yáquelin", "Jaqui": "Yaqui", "Janet": "Yanet", "Jonathan": "Yónatan", "Jessica": "Yésica", "Jimmy": "Yimi",
    "Jerry": "Yerri", "Junior": "Yúnior", "Angie": "Ángie", "Richi": "Ríchi", "Brayan": "Bráyan", "Vero": "Véro",
}
FRASES = {
    "corre": "¡Corre y se va!",
    "barajando": "Barajando de nuevo.",
    "loteria": "¡Lotería!",
    "acabo": "Se acabó la baraja.",
    "bonita": "¡Bonita!",
    "bonitade": "Bonita de.",
    "yde": "Y de.",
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


def nombres():
    js = (RAIZ / "www/js/nombres.js").read_text(encoding="utf-8")
    return json.loads(re.search(r"var NOMBRES_GRABADOS = (\[.*?\]);", js, re.S).group(1))


def archivo(nombre):
    """Lupita -> x-lupita, María José -> x-maria-jose (igual que en app.js)."""
    s = "".join(c for c in unicodedata.normalize("NFD", nombre.lower()) if not unicodedata.combining(c))
    return "x-" + "-".join(re.sub("[^a-z0-9]", " ", s).split())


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


def sonido(s):
    """Texto reducido a como suena, para comparar sin que importen ortografía, acentos ni números en cifra."""
    s = re.sub(r"\d+", lambda m: numero(int(m[0])) if int(m[0]) < 60 else m[0], s.lower()).replace("ñ", "ni")
    s = re.sub("[^a-z]", "", unicodedata.normalize("NFD", s))
    for a, b in (("ch", "#"), ("sh", "#"), ("ph", "f"), ("ge", "je"), ("gi", "ji"), ("gue", "ge"), ("gui", "gi"), ("x", "j"), ("w", "u"), ("ce", "se"), ("ci", "si"), ("z", "s"), ("v", "b"), ("ll", "y"), ("qu", "k"), ("c", "k"), ("h", ""), ("y", "i")):
        s = s.replace(a, b)
    return re.sub(r"(.)\1+", r"\1", s)


class Oido:
    def __init__(self, carpeta):
        self.p = WhisperProcessor.from_pretrained(carpeta)
        self.m = WhisperForConditionalGeneration.from_pretrained(carpeta, dtype=torch.float16).cuda().eval()
        self.p.tokenizer.set_prefix_tokens(language="es", task="transcribe", predict_timestamps=False)

    @torch.no_grad()
    def calificar(self, audios, hz, textos):
        """Por cada audio: (se entendió, qué tan probable es que diga el texto, lo que oyó)."""
        a16 = [np.pad(librosa.resample(a, orig_sr=hz, target_sr=16000), 5000) for a in audios]
        x = self.p(a16, sampling_rate=16000, return_tensors="pt").input_features.cuda().half()
        oido = self.p.batch_decode(self.m.generate(x, language="es", task="transcribe", max_new_tokens=16),
                                   skip_special_tokens=True)
        r = []
        for k, t in enumerate(textos):
            ids = torch.tensor([self.p.tokenizer(" " + t).input_ids]).cuda()
            lp = self.m(input_features=x[k:k + 1], decoder_input_ids=ids[:, :-1]).logits.float().log_softmax(-1)
            r.append((sonido(oido[k]) == sonido(t), lp[0].gather(1, ids[0, 1:, None])[3:].mean().item(), oido[k].strip()))
        return r


def main():
    modelo, whisper, refs, voz = sys.argv[1:5]
    lineas = {f"c{i}": PRONUNCIAR.get(n, n) + "." for i, n in enumerate(cartas(), 1)}
    lineas.update({f"n{i}": numero(i).capitalize() + "." for i in range(1, len(cartas()) + 1)})
    lineas.update(FRASES)
    escritura = {archivo(n): n for n in nombres()}
    lineas.update({k: PRONUNCIAR.get(n, n) + "." for k, n in escritura.items()})
    if sys.argv[5:]:
        pedidas = [k for p in sys.argv[5:] for k in (escritura if p == "nombres" else [p])]
        lineas = {k: lineas[k] for k in pedidas}
    torch.manual_seed(7)
    tts = Qwen3TTSModel.from_pretrained(modelo, device_map="cuda:0", dtype=torch.bfloat16)
    oido = Oido(whisper)
    ref = Path(refs) / f"ref_{voz}.wav"
    clon = tts.create_voice_clone_prompt(ref_audio=str(ref), ref_text=ref.with_suffix(".txt").read_text(encoding="utf-8").strip())
    destino = RAIZ / "www/audio" / voz
    destino.mkdir(parents=True, exist_ok=True)
    mejor = {}
    faltan = list(lineas)
    for ronda in range(1 + RONDAS):
        lote = [k for k in faltan for _ in range(TOMAS)]
        for b in range(0, len(lote), LOTE):
            ks = lote[b:b + LOTE]
            textos = [lineas[k] for k in ks]
            audios, hz = tts.generate_voice_clone(text=textos, language=["Spanish"] * len(ks), voice_clone_prompt=clon,
                                                  max_new_tokens=60)
            torch.cuda.empty_cache()
            audios = [limpiar(np.asarray(a, dtype=np.float32), hz) for a in audios]
            for k, a, (ok, lp, h) in zip(ks, audios, oido.calificar(audios, hz, textos)):
                ok = (ok or sonido(h) == sonido(escritura.get(k, lineas[k]))) and len(a) < 2.6 * hz
                if k not in mejor or (ok, lp) > mejor[k][:2]:
                    mejor[k] = (ok, lp, h, a, hz)
            torch.cuda.empty_cache()
            print(f"  {min(b + LOTE, len(lote))}/{len(lote)} tomas", flush=True)
        faltan = [k for k in lineas if not mejor[k][0]]
        print("ronda", ronda + 1, "sin entender:", faltan, flush=True)
        if not faltan:
            break
    for k, (ok, lp, h, a, hz) in mejor.items():
        guardar_mp3(destino / f"{k}.mp3", a, hz)
        if not ok or lp < -1.2:
            print("revisar", k, lineas[k], "| se oyó:", h, round(lp, 2))
    print(voz, len(mejor), "pistas")


if __name__ == "__main__":
    main()
