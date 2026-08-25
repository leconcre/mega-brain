// Sons curtos e sutis via WebAudio (sem assets). Usados como feedback opcional
// ao concluir um turno (chime) ou quando dá erro (thud). Controlados pela
// configuração `sound_enabled`.

let ctx: AudioContext | null = null;

function audioCtx(): AudioContext | null {
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      ctx = new Ctor();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(
  c: AudioContext,
  freq: number,
  start: number,
  dur: number,
  type: OscillatorType,
  peak: number,
) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, c.currentTime + start);
  gain.gain.setValueAtTime(0, c.currentTime + start);
  gain.gain.linearRampToValueAtTime(peak, c.currentTime + start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.02);
}

// Glissando: uma nota que desliza de f0 a f1 (para "boings" e "whooshes").
function glide(
  c: AudioContext,
  f0: number,
  f1: number,
  start: number,
  dur: number,
  type: OscillatorType,
  peak: number,
) {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(f0, c.currentTime + start);
  osc.frequency.exponentialRampToValueAtTime(
    Math.max(1, f1),
    c.currentTime + start + dur,
  );
  gain.gain.setValueAtTime(0, c.currentTime + start);
  gain.gain.linearRampToValueAtTime(peak, c.currentTime + start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  osc.connect(gain).connect(c.destination);
  osc.start(c.currentTime + start);
  osc.stop(c.currentTime + start + dur + 0.02);
}

// Um som distinto para cada reação de clique do mascote.
export function playReaction(name: string) {
  const c = audioCtx();
  if (!c) return;
  switch (name) {
    case "spin": // sobe girando
      glide(c, 420, 1180, 0, 0.36, "sawtooth", 0.05);
      tone(c, 1320, 0.34, 0.1, "triangle", 0.05);
      break;
    case "jump": // boing pra cima
      glide(c, 300, 900, 0, 0.2, "triangle", 0.08);
      break;
    case "bounce": // quique-quique descendo
      tone(c, 720, 0, 0.1, "triangle", 0.07);
      tone(c, 520, 0.11, 0.12, "triangle", 0.06);
      break;
    case "wiggle": // gracinha tremida
      tone(c, 640, 0, 0.06, "square", 0.04);
      tone(c, 860, 0.07, 0.06, "square", 0.04);
      tone(c, 640, 0.14, 0.06, "square", 0.04);
      tone(c, 880, 0.21, 0.07, "square", 0.04);
      break;
    case "flip": // whoosh desce e sobe
      glide(c, 950, 320, 0, 0.18, "sine", 0.06);
      glide(c, 360, 760, 0.18, 0.16, "sine", 0.06);
      break;
    case "love": // arpejo fofo
      tone(c, 660, 0, 0.14, "triangle", 0.06);
      tone(c, 880, 0.08, 0.14, "triangle", 0.06);
      tone(c, 1175, 0.16, 0.2, "triangle", 0.06);
      break;
    case "dance": // mini groove de quatro tempos
      tone(c, 392, 0, 0.1, "square", 0.045);
      tone(c, 523, 0.14, 0.1, "square", 0.045);
      tone(c, 392, 0.28, 0.1, "square", 0.045);
      tone(c, 659, 0.42, 0.14, "square", 0.05);
      tone(c, 784, 0.56, 0.18, "triangle", 0.06);
      break;
    case "backflip": // whoosh girando + "ta-dá" na aterrissagem
      glide(c, 500, 1400, 0, 0.3, "sine", 0.05);
      tone(c, 660, 0.34, 0.08, "triangle", 0.07);
      tone(c, 990, 0.42, 0.16, "triangle", 0.07);
      break;
    case "moonwalk": // deslizada funky de baixo
      glide(c, 220, 110, 0, 0.28, "sawtooth", 0.05);
      tone(c, 330, 0.3, 0.08, "square", 0.04);
      tone(c, 440, 0.4, 0.1, "square", 0.04);
      break;
    case "dizzy": // tontura oscilante
      glide(c, 700, 500, 0, 0.16, "sine", 0.05);
      glide(c, 500, 720, 0.16, 0.16, "sine", 0.05);
      glide(c, 720, 460, 0.32, 0.2, "sine", 0.05);
      tone(c, 260, 0.55, 0.14, "triangle", 0.05);
      break;
    default:
      tone(c, 700, 0, 0.12, "triangle", 0.06);
  }
}

// Pequeno "ploc" alegre de duas notas ascendentes.
export function playChime() {
  const c = audioCtx();
  if (!c) return;
  tone(c, 660, 0, 0.18, "triangle", 0.08);
  tone(c, 988, 0.09, 0.22, "triangle", 0.07);
}

// Tom grave descendente, discreto, para erros.
export function playThud() {
  const c = audioCtx();
  if (!c) return;
  tone(c, 240, 0, 0.22, "sine", 0.09);
  tone(c, 150, 0.08, 0.26, "sine", 0.08);
}

// Whoosh curto para cima — mensagem enviada.
export function playSend() {
  const c = audioCtx();
  if (!c) return;
  glide(c, 520, 1040, 0, 0.14, "sine", 0.05);
}

// Cliquezinho seco — mensagem adicionada à fila.
export function playQueueTick() {
  const c = audioCtx();
  if (!c) return;
  tone(c, 880, 0, 0.05, "square", 0.035);
  tone(c, 1320, 0.05, 0.06, "square", 0.03);
}

// Duas notas suaves chamando atenção — pedido de permissão/aprovação.
export function playAttention() {
  const c = audioCtx();
  if (!c) return;
  tone(c, 587, 0, 0.16, "triangle", 0.07);
  tone(c, 784, 0.18, 0.22, "triangle", 0.07);
}

// "Rebobinar": deslizada rápida para baixo + tick — turno revertido.
export function playRevert() {
  const c = audioCtx();
  if (!c) return;
  glide(c, 1100, 320, 0, 0.24, "sawtooth", 0.04);
  tone(c, 660, 0.26, 0.1, "triangle", 0.06);
}
