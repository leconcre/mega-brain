// Voz do Claude — fachada agnóstica de engine (Bloco "Voz local").
//
// A UI nunca conhece o engine: chama `voice.speak()` / `voice.cancel()` e cria
// um `Dictation` para ditar. Por baixo, há dois providers:
//   * "local"     → sidecar Python (Kokoro/XTTS/Piper + faster-whisper), 100%
//                   local. Áudio chega em trechos PCM e toca via Web Audio.
//   * "webspeech" → Web Speech API do webview (fallback do que já existia).
//
// A escolha vem das Configurações; se o engine local não estiver pronto, a
// fachada cai para Web Speech automaticamente, então o app nunca fica mudo.

import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import * as web from "./speech";
import { ipc } from "./ipc";

// ---------------------------------------------------------------------------
// Configuração corrente (alimentada pelo store quando as settings mudam)
// ---------------------------------------------------------------------------

type Provider = "local" | "webspeech";

let cfg = {
  // Padrão: Web Speech (funciona no WebView2 sem instalar nada). O sidecar
  // local fica como opção avançada.
  provider: "webspeech" as Provider,
  engine: "kokoro",
  voice: "",
  speed: 1,
};

export function configureVoice(s: Record<string, string>) {
  cfg = {
    provider: (s.voice_provider as Provider) || "webspeech",
    engine: s.voice_engine || "kokoro",
    voice: s.voice_voice || "",
    speed: parseFloat(s.voice_speed || "1") || 1,
  };
  // Repassa a voz e a velocidade escolhidas para a camada Web Speech (TTS).
  web.setVoice(s.voice_webspeech_voice || "");
  web.setRate(cfg.speed);
}

// ---------------------------------------------------------------------------
// Barramento de eventos do sidecar (um único listener global, despacha por id)
// ---------------------------------------------------------------------------

type VoiceEvent = Record<string, any> & { id?: string; type?: string };
type Handler = (ev: VoiceEvent) => void;

const handlers = new Map<string, Handler>();
const taps = new Set<Handler>(); // ouvintes globais (logs/health na tela de settings)
let unlisten: UnlistenFn | null = null;
let subscribing: Promise<void> | null = null;

async function ensureBus() {
  if (unlisten) return;
  if (!subscribing) {
    subscribing = listen<VoiceEvent>("voice:event", (e) => {
      const ev = e.payload;
      taps.forEach((t) => t(ev));
      if (ev.id && handlers.has(ev.id)) handlers.get(ev.id)!(ev);
    }).then((fn) => {
      unlisten = fn;
    });
  }
  await subscribing;
}

/** Ouve TODOS os eventos do sidecar (para a tela de Configurações). */
export function tapVoiceEvents(fn: Handler): () => void {
  void ensureBus();
  taps.add(fn);
  return () => taps.delete(fn);
}

let idSeq = 0;
function nextId(prefix: string) {
  idSeq += 1;
  return `${prefix}-${idSeq}-${Date.now()}`;
}

async function send(request: VoiceEvent) {
  await ensureBus();
  await invoke("voice_send", { request });
}

/** RPC de uma resposta só (health/voices): resolve no evento com o id. */
function rpc<T = VoiceEvent>(
  request: VoiceEvent,
  resolveOn: (ev: VoiceEvent) => boolean,
  timeoutMs = 20000,
): Promise<T> {
  const id = request.id || nextId(request.type || "rpc");
  request.id = id;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      handlers.delete(id);
      reject(new Error("Tempo esgotado falando com o sidecar de voz."));
    }, timeoutMs);
    handlers.set(id, (ev) => {
      if (ev.type === "error") {
        clearTimeout(timer);
        handlers.delete(id);
        reject(new Error(ev.message || "Erro no sidecar de voz."));
      } else if (resolveOn(ev)) {
        clearTimeout(timer);
        handlers.delete(id);
        resolve(ev as T);
      }
    });
    void send(request).catch((e) => {
      clearTimeout(timer);
      handlers.delete(id);
      reject(e);
    });
  });
}

// ---------------------------------------------------------------------------
// Comandos do sidecar (usados pela tela de Configurações)
// ---------------------------------------------------------------------------

export interface VoiceEngineInfo {
  installed: boolean;
  ready: boolean;
  missing: string[];
  install: string;
}
export interface VoiceHealth {
  ok: boolean;
  version: string;
  python: string;
  device: string; // "cuda" | "cpu"
  cache_dir: string;
  engines: Record<string, VoiceEngineInfo>;
  default_tts: string;
}

export async function voiceHealth(): Promise<VoiceHealth> {
  await invoke("voice_start");
  return rpc<VoiceHealth>({ type: "health" }, (ev) => ev.type === "health");
}

export async function listVoices(
  engine: string,
): Promise<{ id: string; label: string }[]> {
  const ev = await rpc({ type: "voices", engine }, (e) => e.type === "voices");
  return (ev as any).voices ?? [];
}

/** Baixa/prepara os pesos de uma engine, reportando progresso (0..1). */
export async function downloadEngine(
  engine: string,
  onProgress: (pct: number, label: string) => void,
): Promise<void> {
  const id = nextId("download");
  await ensureBus();
  return new Promise<void>((resolve, reject) => {
    handlers.set(id, (ev) => {
      if (ev.type === "progress") onProgress(ev.pct ?? 0, ev.label ?? "");
      else if (ev.type === "ready") {
        handlers.delete(id);
        resolve();
      } else if (ev.type === "error") {
        handlers.delete(id);
        reject(new Error(ev.message || "Falha no download."));
      }
    });
    void send({ id, type: "download", engine }).catch((e) => {
      handlers.delete(id);
      reject(e);
    });
  });
}

export async function stopVoiceSidecar() {
  try {
    await invoke("voice_stop");
  } catch {
    /* ignora */
  }
}

// ---------------------------------------------------------------------------
// Playback de áudio em streaming (fila gapless via Web Audio)
// ---------------------------------------------------------------------------

let audioCtx: AudioContext | null = null;
function ctx(): AudioContext {
  if (!audioCtx) audioCtx = new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

function b64ToFloat32(b64: string): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Float32Array(bytes.buffer);
}

class StreamingPlayer {
  private sources = new Set<AudioBufferSourceNode>();
  private nextStart = 0;
  private stopped = false;

  enqueue(samples: Float32Array, sampleRate: number) {
    if (this.stopped || samples.length === 0) return;
    const ac = ctx();
    const buffer = ac.createBuffer(1, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    const src = ac.createBufferSource();
    src.buffer = buffer;
    src.connect(ac.destination);
    const startAt = Math.max(ac.currentTime, this.nextStart);
    src.start(startAt);
    this.nextStart = startAt + buffer.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  stop() {
    this.stopped = true;
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        /* já parou */
      }
    }
    this.sources.clear();
  }
}

let currentPlayer: StreamingPlayer | null = null;
let currentTtsId: string | null = null;

// ---------------------------------------------------------------------------
// Fachada pública: speak / cancel
// ---------------------------------------------------------------------------

function useLocal(): boolean {
  return cfg.provider === "local";
}

/** Lê um texto em voz. Em "local", toca os trechos conforme chegam. */
export function speak(text: string, onEnd?: () => void) {
  const clean = text?.trim();
  if (!clean) {
    onEnd?.();
    return;
  }
  if (!useLocal()) {
    web.speak(clean, onEnd);
    return;
  }
  cancel(); // encerra qualquer fala anterior
  const id = nextId("tts");
  currentTtsId = id;
  const player = new StreamingPlayer();
  currentPlayer = player;

  void ensureBus().then(() => {
    handlers.set(id, (ev) => {
      if (ev.type === "audio") {
        player.enqueue(b64ToFloat32(ev.b64), ev.sample_rate ?? 24000);
      } else if (ev.type === "audio_end") {
        handlers.delete(id);
        if (currentTtsId === id) currentTtsId = null;
        onEnd?.();
      } else if (ev.type === "error") {
        handlers.delete(id);
        if (currentTtsId === id) currentTtsId = null;
        // Fallback: se o engine local falhar, lê pela Web Speech.
        web.speak(clean, onEnd);
      }
    });
    void send({
      id,
      type: "tts",
      engine: cfg.engine,
      voice: cfg.voice,
      speed: cfg.speed,
      text: clean,
    }).catch(() => {
      handlers.delete(id);
      web.speak(clean, onEnd);
    });
  });
}

/** Interrompe a fala atual (qualquer provider). */
export function cancel() {
  web.cancelSpeak();
  if (currentPlayer) {
    currentPlayer.stop();
    currentPlayer = null;
  }
  if (currentTtsId) {
    const id = currentTtsId;
    handlers.delete(id);
    currentTtsId = null;
    void send({ type: "cancel", target: id }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Ditado (STT)
// ---------------------------------------------------------------------------

export interface IDictation {
  start(onUpdate: (t: string) => void, onFinal: (t: string) => void): void;
  stop(): void;
}

/** Cria um ditador conforme o provider corrente. */
export function createDictation(): IDictation {
  // O WebView2 não tem SpeechRecognition, então no modo "webspeech" o ditado vai
  // por nuvem (Whisper). O modo "local" usa o sidecar Python.
  return useLocal() ? new LocalDictation() : new CloudDictation();
}

/** Suporte de voz disponível agora (para decidir mostrar botões). */
export function voiceSupport(): { stt: boolean; tts: boolean } {
  // STT (local ou nuvem) exige microfone; TTS usa o speechSynthesis do webview.
  const mic = !!navigator.mediaDevices?.getUserMedia;
  return {
    stt: mic,
    tts: useLocal() ? true : typeof window.speechSynthesis !== "undefined",
  };
}

// Último erro de transcrição (para a tela de Configurações mostrar).
let lastSttError = "";
export function getLastSttError(): string {
  return lastSttError;
}

// Ditado local: grava o microfone e transcreve em lote via Whisper. (Sem
// resultado parcial — o Whisper é em lote; mostramos "Ouvindo…".)
class LocalDictation implements IDictation {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private onFinal: (t: string) => void = () => {};
  private onUpdate: (t: string) => void = () => {};
  private stream: MediaStream | null = null;

  start(onUpdate: (t: string) => void, onFinal: (t: string) => void) {
    this.onUpdate = onUpdate;
    this.onFinal = onFinal;
    this.chunks = [];
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        this.stream = stream;
        const rec = new MediaRecorder(stream);
        this.recorder = rec;
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) this.chunks.push(e.data);
        };
        rec.onstop = () => void this.finish();
        rec.start();
        this.onUpdate("Ouvindo…");
      })
      .catch(() => this.onFinal(""));
  }

  stop() {
    try {
      this.recorder?.stop();
    } catch {
      /* ignora */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  private async finish() {
    try {
      const blob = new Blob(this.chunks, { type: this.chunks[0]?.type || "audio/webm" });
      this.onUpdate("Transcrevendo…");
      const wavB64 = await blobToWavBase64(blob);
      const ev = await rpc(
        { type: "stt", engine: "whisper", audio_b64: wavB64, format: "wav" },
        (e) => e.type === "transcript",
        60000,
      );
      this.onFinal(((ev as any).text || "").trim());
    } catch {
      this.onFinal("");
    }
  }
}

// Ditado por NUVEM (Groq/OpenAI Whisper): grava o microfone e transcreve em lote
// via o backend Rust. É o caminho confiável no Windows (o webview não tem STT).
class CloudDictation implements IDictation {
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private onFinal: (t: string) => void = () => {};
  private onUpdate: (t: string) => void = () => {};
  private stream: MediaStream | null = null;

  start(onUpdate: (t: string) => void, onFinal: (t: string) => void) {
    this.onUpdate = onUpdate;
    this.onFinal = onFinal;
    this.chunks = [];
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then((stream) => {
        this.stream = stream;
        const rec = new MediaRecorder(stream);
        this.recorder = rec;
        rec.ondataavailable = (e) => {
          if (e.data.size > 0) this.chunks.push(e.data);
        };
        rec.onstop = () => void this.finish();
        rec.start();
        this.onUpdate("Ouvindo…");
      })
      .catch((e) => {
        lastSttError = "Sem acesso ao microfone: " + String(e);
        this.onFinal("");
      });
  }

  stop() {
    try {
      this.recorder?.stop();
    } catch {
      /* ignora */
    }
    this.stream?.getTracks().forEach((t) => t.stop());
  }

  private async finish() {
    try {
      const blob = new Blob(this.chunks, { type: this.chunks[0]?.type || "audio/webm" });
      if (blob.size === 0) {
        this.onFinal("");
        return;
      }
      this.onUpdate("Transcrevendo…");
      const wavB64 = await blobToWavBase64(blob);
      const text = await ipc.transcribeAudio(wavB64, "wav");
      lastSttError = "";
      this.onFinal((text || "").trim());
    } catch (e) {
      lastSttError = String(e instanceof Error ? e.message : e);
      this.onFinal("");
    }
  }
}

// ---------------------------------------------------------------------------
// Codificação de áudio: blob (webm/opus) -> WAV 16kHz mono base64
// ---------------------------------------------------------------------------

async function blobToWavBase64(blob: Blob): Promise<string> {
  const arrayBuf = await blob.arrayBuffer();
  const ac = ctx();
  const decoded = await ac.decodeAudioData(arrayBuf.slice(0));
  // Downmix para mono.
  const n = decoded.length;
  const mono = new Float32Array(n);
  for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
    const data = decoded.getChannelData(ch);
    for (let i = 0; i < n; i++) mono[i] += data[i];
  }
  if (decoded.numberOfChannels > 1)
    for (let i = 0; i < n; i++) mono[i] /= decoded.numberOfChannels;
  // Reamostra para 16kHz (linear) — o Whisper espera 16k.
  const target = 16000;
  const resampled = resampleLinear(mono, decoded.sampleRate, target);
  return encodeWavBase64(resampled, target);
}

function resampleLinear(samples: Float32Array, srcRate: number, dstRate: number): Float32Array {
  if (srcRate === dstRate) return samples;
  const ratio = srcRate / dstRate;
  const outLen = Math.round(samples.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(i0 + 1, samples.length - 1);
    const frac = pos - i0;
    out[i] = samples[i0] * (1 - frac) + samples[i1] * frac;
  }
  return out;
}

function encodeWavBase64(samples: Float32Array, sampleRate: number): string {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let off = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
    off += 2;
  }
  // ArrayBuffer -> base64
  const bytes = new Uint8Array(buffer);
  let bin = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}
