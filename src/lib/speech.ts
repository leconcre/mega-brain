// Modo de voz (Fase 4) via Web Speech API do webview — atalho v1, sem sidecar.
// STT: SpeechRecognition (ditar) · TTS: speechSynthesis (ler em voz).

const LANG = "pt-BR";

export function speechSupport(): { stt: boolean; tts: boolean } {
  const w = window as any;
  return {
    stt: !!(w.SpeechRecognition || w.webkitSpeechRecognition),
    tts: typeof window.speechSynthesis !== "undefined",
  };
}

// ---------------------------------------------------------------------------
// TTS
// ---------------------------------------------------------------------------

// Voz e velocidade escolhidas pelo usuário (alimentadas pelo store/Configurações).
let chosenVoiceName = "";
let chosenRate = 1.02;

export function setVoice(name: string) {
  chosenVoiceName = name || "";
}
export function setRate(rate: number) {
  if (rate > 0) chosenRate = rate;
}

/** Lista todas as vozes do sistema disponíveis no webview (para a UI escolher). */
export function getVoicesList(): SpeechSynthesisVoice[] {
  return window.speechSynthesis?.getVoices() ?? [];
}

// Alguns webviews só populam as vozes após o evento "voiceschanged"; pré-aquecer
// evita a primeira leitura sair sem voz definida.
if (typeof window !== "undefined" && window.speechSynthesis) {
  window.speechSynthesis.getVoices();
  window.speechSynthesis.onvoiceschanged = () => {
    window.speechSynthesis.getVoices();
  };
}

function pickVoice(): SpeechSynthesisVoice | undefined {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  if (chosenVoiceName) {
    const exact = voices.find((v) => v.name === chosenVoiceName);
    if (exact) return exact;
  }
  return (
    voices.find((v) => v.lang === LANG) ||
    voices.find((v) => v.lang?.toLowerCase().startsWith("pt")) ||
    undefined
  );
}

/** Lê um texto em voz. `onEnd` dispara quando termina (ou em erro). */
export function speak(text: string, onEnd?: () => void) {
  if (!window.speechSynthesis) {
    onEnd?.();
    return;
  }
  // Remove ruído de markdown/código para a leitura ficar natural.
  const clean = text
    .replace(/```[\s\S]*?```/g, " (bloco de código) ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/[#*_>|]/g, "")
    .replace(/\[(.*?)\]\(.*?\)/g, "$1")
    .trim();
  if (!clean) {
    onEnd?.();
    return;
  }
  window.speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(clean);
  const v = pickVoice();
  if (v) {
    u.voice = v;
    u.lang = v.lang || LANG;
  } else {
    u.lang = LANG;
  }
  u.rate = chosenRate;
  u.onend = () => onEnd?.();
  u.onerror = () => onEnd?.();
  window.speechSynthesis.speak(u);
}

export function cancelSpeak() {
  window.speechSynthesis?.cancel();
}

// ---------------------------------------------------------------------------
// STT (ditado)
// ---------------------------------------------------------------------------

export class Dictation {
  private rec: any = null;
  private finalText = "";

  get supported() {
    return speechSupport().stt;
  }

  /**
   * Começa a ouvir. `onUpdate` recebe o texto parcial/atual; `onFinal` recebe o
   * texto consolidado quando o reconhecimento encerra.
   */
  start(onUpdate: (text: string) => void, onFinal: (text: string) => void) {
    const w = window as any;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = LANG;
    rec.interimResults = true;
    rec.continuous = false;
    this.finalText = "";

    rec.onresult = (e: any) => {
      let interim = "";
      let final = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      if (final) this.finalText += final;
      onUpdate((this.finalText + interim).trim());
    };
    rec.onerror = () => {
      onFinal(this.finalText.trim());
    };
    rec.onend = () => {
      onFinal(this.finalText.trim());
    };

    this.rec = rec;
    rec.start();
  }

  stop() {
    try {
      this.rec?.stop();
    } catch {
      // ignora
    }
  }
}
