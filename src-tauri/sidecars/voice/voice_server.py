#!/usr/bin/env python3
"""Mega Brain — sidecar de voz (TTS + STT) 100% local.

Segue o mesmo padrão de comunicação do resto do app: um processo de longa
duração que fala **JSON por linha** em stdin/stdout. O backend Rust (voice.rs)
sobe este processo, escreve requisições no stdin e lê eventos do stdout,
repassando-os à UI via eventos Tauri. Nenhum áudio sai da máquina.

Princípios:
  * O servidor SEMPRE sobe, mesmo sem nenhuma engine de ML instalada. O comando
    `health` reporta o que está disponível para a UI decidir o que oferecer.
  * Engines são carregadas de forma **preguiçosa** (lazy): a importação pesada
    (torch, kokoro, TTS, piper, faster_whisper) só acontece quando aquela engine
    é de fato usada. Falta de dependência vira um erro claro com o `pip install`.
  * Áudio de TTS é emitido em trechos (streaming) como PCM float32 mono +
    sample_rate, em base64 — para a UI começar a falar assim que o primeiro
    trecho chega.

Protocolo (uma requisição JSON por linha em stdin):
  {"id":"1","type":"health"}
  {"id":"2","type":"voices","engine":"kokoro"}
  {"id":"3","type":"download","engine":"kokoro"}
  {"id":"4","type":"tts","engine":"kokoro","voice":"pf_dora","speed":1.0,"text":"..."}
  {"id":"5","type":"stt","engine":"whisper","audio_b64":"<wav>","format":"wav"}
  {"id":"6","type":"cancel","target":"4"}
  {"type":"shutdown"}

Eventos (uma resposta JSON por linha em stdout) — ver _emit() abaixo.
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import threading
import traceback
import wave

SERVER_VERSION = "1.0.0"

# Engines de TTS conhecidas (a primeira é o padrão).
TTS_ENGINES = ("kokoro", "xtts", "piper")
# Engine de STT.
STT_ENGINES = ("whisper",)

# Pacotes pip que cada engine exige (para mensagens de erro e para o `health`).
ENGINE_REQUIREMENTS = {
    "kokoro": ["kokoro", "soundfile"],
    "xtts": ["TTS", "torch"],
    "piper": ["piper"],          # piper-tts expõe o módulo `piper`
    "whisper": ["faster_whisper"],
}

# Diretório de cache dos modelos (sob o app-data; passado por env pelo Rust).
CACHE_DIR = os.environ.get("MEGABRAIN_VOICE_CACHE") or os.path.join(
    os.path.expanduser("~"), ".megabrain", "voice"
)
os.makedirs(CACHE_DIR, exist_ok=True)
# Direciona os caches do HuggingFace/torch para dentro do nosso diretório.
os.environ.setdefault("HF_HOME", os.path.join(CACHE_DIR, "hf"))
os.environ.setdefault("TORCH_HOME", os.path.join(CACHE_DIR, "torch"))


# ---------------------------------------------------------------------------
# IO: emissão de eventos thread-safe (uma linha JSON por vez no stdout)
# ---------------------------------------------------------------------------

_out_lock = threading.Lock()


def _emit(obj: dict) -> None:
    line = json.dumps(obj, ensure_ascii=False)
    with _out_lock:
        sys.stdout.write(line + "\n")
        sys.stdout.flush()


def log(message: str, level: str = "info") -> None:
    _emit({"type": "log", "level": level, "message": message})


def error(req_id, message: str) -> None:
    _emit({"id": req_id, "type": "error", "message": message})


def _missing_packages(engine: str) -> list[str]:
    """Lista os pacotes pip que a engine exige e que NÃO estão importáveis."""
    import importlib.util

    missing = []
    for pkg in ENGINE_REQUIREMENTS.get(engine, []):
        if importlib.util.find_spec(pkg) is None:
            missing.append(pkg)
    return missing


def _pip_hint(engine: str) -> str:
    missing = _missing_packages(engine)
    if not missing:
        return ""
    pretty = {
        "TTS": "coqui-tts",          # nome no PyPI do XTTS v2
        "piper": "piper-tts",
        "faster_whisper": "faster-whisper",
    }
    pkgs = " ".join(pretty.get(m, m) for m in missing)
    return f"pip install {pkgs}"


# ---------------------------------------------------------------------------
# Detecção de hardware (informa a UI; XTTS aproveita a GPU)
# ---------------------------------------------------------------------------

def _detect_device() -> str:
    try:
        import torch  # type: ignore

        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"


# ---------------------------------------------------------------------------
# Conversão de áudio
# ---------------------------------------------------------------------------

def _pcm_f32_b64(samples) -> str:
    """Converte um array numpy float32 mono em base64 (little-endian)."""
    import numpy as np  # numpy vem junto com qualquer engine de áudio

    arr = np.asarray(samples, dtype="<f4")
    return base64.b64encode(arr.tobytes()).decode("ascii")


def _decode_wav_to_f32(audio_b64: str):
    """Decodifica um WAV (base64) para (float32 mono, sample_rate)."""
    import numpy as np

    raw = base64.b64decode(audio_b64)
    with wave.open(io.BytesIO(raw), "rb") as wf:
        n_channels = wf.getnchannels()
        sampwidth = wf.getsampwidth()
        sample_rate = wf.getframerate()
        frames = wf.readframes(wf.getnframes())

    if sampwidth == 2:
        data = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768.0
    elif sampwidth == 4:
        data = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648.0
    elif sampwidth == 1:
        data = (np.frombuffer(frames, dtype="u1").astype(np.float32) - 128.0) / 128.0
    else:
        raise ValueError(f"Largura de amostra não suportada: {sampwidth} bytes")

    if n_channels > 1:
        data = data.reshape(-1, n_channels).mean(axis=1)
    return data, sample_rate


def _split_sentences(text: str) -> list[str]:
    """Quebra o texto em trechos curtos (por frase) para streaming de áudio."""
    import re

    text = text.strip()
    if not text:
        return []
    # Quebra após . ! ? … ou nova linha, mantendo o delimitador.
    parts = re.split(r"(?<=[.!?…])\s+|\n+", text)
    chunks = [p.strip() for p in parts if p.strip()]
    return chunks or [text]


# ---------------------------------------------------------------------------
# Engines (carregadas sob demanda; cada uma cacheia sua instância)
# ---------------------------------------------------------------------------

_engine_lock = threading.Lock()
_loaded: dict[str, object] = {}


class KokoroEngine:
    """Kokoro — padrão. Open-source (Apache 2.0), roda em CPU. pt-br via lang 'p'."""

    SAMPLE_RATE = 24000
    DEFAULT_VOICE = "pf_dora"
    VOICES = [
        {"id": "pf_dora", "label": "Dora (feminina, pt-br)"},
        {"id": "pm_alex", "label": "Alex (masculina, pt-br)"},
        {"id": "pm_santa", "label": "Santa (masculina, pt-br)"},
    ]

    def __init__(self) -> None:
        from kokoro import KPipeline  # type: ignore

        # lang_code 'p' = Portuguese (Brazil) no Kokoro.
        self._pipeline = KPipeline(lang_code="p")

    def synth(self, text: str, voice: str, speed: float):
        import numpy as np

        voice = voice or self.DEFAULT_VOICE
        out = []
        for _, _, audio in self._pipeline(text, voice=voice, speed=speed or 1.0):
            out.append(np.asarray(audio, dtype=np.float32))
        if not out:
            return np.zeros(0, dtype=np.float32)
        return np.concatenate(out)


class XttsEngine:
    """XTTS v2 — alta qualidade + clonagem de voz. Licença CPML (não-comercial)."""

    SAMPLE_RATE = 24000
    DEFAULT_VOICE = ""  # usa o speaker embutido se não houver speaker_wav
    VOICES = [{"id": "", "label": "Voz padrão (ou clone via amostra .wav)"}]

    def __init__(self) -> None:
        import torch  # type: ignore
        from TTS.api import TTS  # type: ignore

        device = "cuda" if torch.cuda.is_available() else "cpu"
        self._tts = TTS("tts_models/multilingual/multi-dataset/xtts_v2").to(device)
        self._device = device

    def synth(self, text: str, voice: str, speed: float):
        import numpy as np

        kwargs = {"text": text, "language": "pt"}
        # `voice` pode ser o caminho de um .wav de referência para clonagem.
        if voice and os.path.isfile(voice):
            kwargs["speaker_wav"] = voice
        else:
            # XTTS exige um speaker; usa o primeiro embutido quando há.
            speakers = getattr(self._tts, "speakers", None)
            if speakers:
                kwargs["speaker"] = speakers[0]
        wav = self._tts.tts(**kwargs)
        return np.asarray(wav, dtype=np.float32)


class PiperEngine:
    """Piper — fallback ultraleve (MIT). Usa um modelo pt_BR baixado para o cache."""

    SAMPLE_RATE = 22050
    DEFAULT_VOICE = "pt_BR-faber-medium"
    VOICES = [{"id": "pt_BR-faber-medium", "label": "Faber (masculina, pt-br)"}]

    def __init__(self) -> None:
        from piper import PiperVoice  # type: ignore

        model_path = self._ensure_model(self.DEFAULT_VOICE)
        self._voice = PiperVoice.load(model_path)

    def _ensure_model(self, name: str) -> str:
        path = os.path.join(CACHE_DIR, "piper", f"{name}.onnx")
        if not os.path.isfile(path):
            raise RuntimeError(
                f"Modelo Piper '{name}' não encontrado. Rode o download da engine Piper primeiro."
            )
        return path

    def synth(self, text: str, voice: str, speed: float):
        import numpy as np

        chunks = []
        for audio_bytes in self._voice.synthesize_stream_raw(text):
            chunks.append(np.frombuffer(audio_bytes, dtype="<i2").astype(np.float32) / 32768.0)
        if not chunks:
            return np.zeros(0, dtype=np.float32)
        return np.concatenate(chunks)


class WhisperEngine:
    """STT via faster-whisper, local, com bom pt-br."""

    def __init__(self) -> None:
        from faster_whisper import WhisperModel  # type: ignore

        device = _detect_device()
        model_size = os.environ.get("MEGABRAIN_WHISPER_MODEL", "small")
        compute = "float16" if device == "cuda" else "int8"
        self._model = WhisperModel(model_size, device=device, compute_type=compute)

    def transcribe(self, samples, sample_rate) -> str:
        import numpy as np

        # faster-whisper espera 16kHz mono float32.
        if sample_rate != 16000:
            samples = _resample(np.asarray(samples, dtype=np.float32), sample_rate, 16000)
        segments, _info = self._model.transcribe(samples, language="pt", vad_filter=True)
        return "".join(seg.text for seg in segments).strip()


_ENGINE_CLASSES = {
    "kokoro": KokoroEngine,
    "xtts": XttsEngine,
    "piper": PiperEngine,
    "whisper": WhisperEngine,
}


def _resample(samples, src_rate: int, dst_rate: int):
    import numpy as np

    if src_rate == dst_rate or samples.size == 0:
        return samples
    duration = samples.shape[0] / float(src_rate)
    dst_len = int(round(duration * dst_rate))
    x_old = np.linspace(0.0, duration, num=samples.shape[0], endpoint=False)
    x_new = np.linspace(0.0, duration, num=dst_len, endpoint=False)
    return np.interp(x_new, x_old, samples).astype(np.float32)


def _get_engine(name: str):
    with _engine_lock:
        if name not in _loaded:
            cls = _ENGINE_CLASSES.get(name)
            if cls is None:
                raise ValueError(f"Engine desconhecida: {name}")
            _loaded[name] = cls()
        return _loaded[name]


# ---------------------------------------------------------------------------
# Estado de cancelamento (para parar uma fala em andamento)
# ---------------------------------------------------------------------------

_cancelled: set[str] = set()
_cancel_lock = threading.Lock()


def _is_cancelled(req_id) -> bool:
    with _cancel_lock:
        return req_id in _cancelled


def _clear_cancel(req_id) -> None:
    with _cancel_lock:
        _cancelled.discard(req_id)


# ---------------------------------------------------------------------------
# Handlers de comandos
# ---------------------------------------------------------------------------

def handle_health(req_id, _msg) -> None:
    import importlib.util

    engines = {}
    for name in (*TTS_ENGINES, *STT_ENGINES):
        missing = _missing_packages(name)
        engines[name] = {
            "installed": len(missing) == 0,
            "ready": name in _loaded,
            "missing": missing,
            "install": _pip_hint(name),
        }
    has_numpy = importlib.util.find_spec("numpy") is not None
    _emit(
        {
            "id": req_id,
            "type": "health",
            "ok": True,
            "version": SERVER_VERSION,
            "python": sys.version.split()[0],
            "device": _detect_device(),
            "cache_dir": CACHE_DIR,
            "numpy": has_numpy,
            "engines": engines,
            "default_tts": TTS_ENGINES[0],
        }
    )


def handle_voices(req_id, msg) -> None:
    engine = msg.get("engine", TTS_ENGINES[0])
    cls = _ENGINE_CLASSES.get(engine)
    if cls is None:
        return error(req_id, f"Engine desconhecida: {engine}")
    voices = getattr(cls, "VOICES", [])
    _emit({"id": req_id, "type": "voices", "engine": engine, "voices": voices})


def handle_download(req_id, msg) -> None:
    """Baixa/prepara os pesos de uma engine, reportando progresso por estágio.

    Para Kokoro/XTTS/Whisper, instanciar a engine dispara o download via
    HuggingFace (cacheado em CACHE_DIR). Para o Piper, baixamos o .onnx
    explicitamente. O progresso é best-effort (estágios), pois nem toda
    biblioteca expõe percentual fino.
    """
    engine = msg.get("engine", TTS_ENGINES[0])
    missing = _missing_packages(engine)
    if missing:
        return error(
            req_id,
            f"A engine '{engine}' precisa de dependências. Instale com: {_pip_hint(engine)}",
        )

    def progress(pct, label):
        _emit({"id": req_id, "type": "progress", "engine": engine, "pct": pct, "label": label})

    try:
        progress(0.05, f"Preparando {engine}…")
        if engine == "piper":
            _download_piper(progress)
        else:
            # Instancia a engine: dispara o download dos pesos para o cache.
            progress(0.2, "Baixando o modelo (pode levar alguns minutos)…")
            _get_engine(engine)
        progress(1.0, "Pronto")
        _emit({"id": req_id, "type": "ready", "engine": engine})
    except Exception as exc:  # noqa: BLE001
        log(traceback.format_exc(), level="error")
        error(req_id, f"Falha ao baixar {engine}: {exc}")


def _download_piper(progress) -> None:
    import urllib.request

    name = PiperEngine.DEFAULT_VOICE
    base = (
        "https://huggingface.co/rhasspy/piper-voices/resolve/main/pt/pt_BR/faber/medium/"
    )
    out_dir = os.path.join(CACHE_DIR, "piper")
    os.makedirs(out_dir, exist_ok=True)
    files = [f"{name}.onnx", f"{name}.onnx.json"]
    for i, fname in enumerate(files):
        dst = os.path.join(out_dir, fname)
        if os.path.isfile(dst):
            continue
        progress(0.2 + 0.6 * (i / len(files)), f"Baixando {fname}…")
        urllib.request.urlretrieve(base + fname, dst)


def handle_tts(req_id, msg) -> None:
    engine = msg.get("engine", TTS_ENGINES[0])
    text = (msg.get("text") or "").strip()
    voice = msg.get("voice") or ""
    speed = float(msg.get("speed") or 1.0)

    if not text:
        return _emit({"id": req_id, "type": "audio_end"})

    missing = _missing_packages(engine)
    if missing:
        return error(
            req_id,
            f"A engine '{engine}' não está instalada. Instale com: {_pip_hint(engine)}",
        )

    _clear_cancel(req_id)
    try:
        eng = _get_engine(engine)
        sample_rate = getattr(eng, "SAMPLE_RATE", 24000)
        seq = 0
        for sentence in _split_sentences(text):
            if _is_cancelled(req_id):
                break
            samples = eng.synth(sentence, voice, speed)
            if samples is None or len(samples) == 0:
                continue
            _emit(
                {
                    "id": req_id,
                    "type": "audio",
                    "seq": seq,
                    "sample_rate": sample_rate,
                    "format": "pcm_f32",
                    "b64": _pcm_f32_b64(samples),
                }
            )
            seq += 1
        _emit({"id": req_id, "type": "audio_end"})
    except Exception as exc:  # noqa: BLE001
        log(traceback.format_exc(), level="error")
        error(req_id, f"Falha na síntese ({engine}): {exc}")
    finally:
        _clear_cancel(req_id)


def handle_stt(req_id, msg) -> None:
    if _missing_packages("whisper"):
        return error(
            req_id,
            f"O reconhecimento de fala precisa do faster-whisper. Instale: {_pip_hint('whisper')}",
        )
    audio_b64 = msg.get("audio_b64")
    if not audio_b64:
        return error(req_id, "Requisição de STT sem áudio.")
    try:
        samples, sample_rate = _decode_wav_to_f32(audio_b64)
        eng = _get_engine("whisper")
        text = eng.transcribe(samples, sample_rate)
        _emit({"id": req_id, "type": "transcript", "text": text, "lang": "pt"})
    except Exception as exc:  # noqa: BLE001
        log(traceback.format_exc(), level="error")
        error(req_id, f"Falha na transcrição: {exc}")


def handle_cancel(_req_id, msg) -> None:
    target = msg.get("target")
    if target is not None:
        with _cancel_lock:
            _cancelled.add(target)


HANDLERS = {
    "health": handle_health,
    "voices": handle_voices,
    "download": handle_download,
    "tts": handle_tts,
    "stt": handle_stt,
    "cancel": handle_cancel,
}


# ---------------------------------------------------------------------------
# Loop principal
# ---------------------------------------------------------------------------

def _dispatch(msg: dict) -> None:
    req_id = msg.get("id")
    mtype = msg.get("type")
    if mtype == "shutdown":
        os._exit(0)
    handler = HANDLERS.get(mtype)
    if handler is None:
        return error(req_id, f"Comando desconhecido: {mtype}")
    # Comandos longos (tts/stt/download) rodam numa thread para não bloquear o loop.
    if mtype in ("tts", "stt", "download"):
        threading.Thread(target=handler, args=(req_id, msg), daemon=True).start()
    else:
        handler(req_id, msg)


def main() -> None:
    # stdout/stderr em utf-8, linha a linha.
    try:
        sys.stdout.reconfigure(encoding="utf-8", newline="\n")
        sys.stdin.reconfigure(encoding="utf-8")
    except Exception:
        pass

    _emit({"type": "started", "version": SERVER_VERSION, "cache_dir": CACHE_DIR})

    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            msg = json.loads(line)
        except json.JSONDecodeError:
            error(None, f"Linha não-JSON ignorada: {line[:80]}")
            continue
        try:
            _dispatch(msg)
        except Exception as exc:  # noqa: BLE001
            log(traceback.format_exc(), level="error")
            error(msg.get("id"), str(exc))


if __name__ == "__main__":
    main()
