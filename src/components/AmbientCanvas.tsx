// Backdrop ambiente: uma esfera de pontos girando devagar atrás do chat.
//
// Renderizado em Canvas2D (projeção 3D feita à mão) de propósito: no WebView2 do
// Windows o contexto WebGL é frágil — ao alternar entre seções (o chat remonta,
// a Memória também usa WebGL) o sistema derruba o contexto e o canvas fica em
// branco ("piscava e sumia"). Canvas2D não tem esse problema e 900 pontos num
// único loop são baratíssimos. Além disso, é montado UMA vez no App, então nem
// remonta ao trocar de seção.
//
// Orçamento de performance:
//   * carregado sob demanda (React.lazy);
//   * pausa quando a janela está oculta;
//   * respeita prefers-reduced-motion (desenha um quadro estático);
//   * limita o DPR a 2.

import { useEffect, useRef } from "react";

const ACCENT = "45, 212, 191"; // RGB do acento do tema
const COUNT = 850;

export default function AmbientCanvas() {
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    const canvas = document.createElement("canvas");
    Object.assign(canvas.style, { width: "100%", height: "100%", display: "block" });
    wrap.appendChild(canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      canvas.remove();
      return;
    }

    // Pontos distribuídos na superfície de uma esfera (espiral de Fibonacci).
    const pts: { x: number; y: number; z: number }[] = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < COUNT; i++) {
      const y = 1 - (i / (COUNT - 1)) * 2;
      const r = Math.sqrt(1 - y * y);
      const theta = golden * i;
      pts.push({ x: Math.cos(theta) * r, y, z: Math.sin(theta) * r });
    }

    let w = 1;
    let h = 1;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    function resize() {
      w = wrap!.clientWidth || 1;
      h = wrap!.clientHeight || 1;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    // Inclinação base no eixo X (a "pose" da esfera).
    const TILT = 0.5;
    let ry = 0;

    // Interação com o mouse: como o wrapper é pointer-events-none, ouvimos o
    // movimento no window. A esfera inclina seguindo o cursor (parallax) e os
    // pontos próximos ao cursor brilham e crescem (holofote).
    const MAX_TILT = 0.45;
    let targetTiltX = 0;
    let targetTiltY = 0;
    let tiltX = 0;
    let tiltY = 0;
    let spotX = -9999;
    let spotY = -9999;
    function onPointerMove(e: PointerEvent) {
      const rect = wrap!.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      const nx = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
      const ny = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
      targetTiltY = Math.max(-1, Math.min(1, nx)) * MAX_TILT;
      targetTiltX = Math.max(-1, Math.min(1, ny)) * MAX_TILT;
      const inside =
        e.clientX >= rect.left &&
        e.clientX <= rect.right &&
        e.clientY >= rect.top &&
        e.clientY <= rect.bottom;
      spotX = inside ? (e.clientX - rect.left) * dpr : -9999;
      spotY = inside ? (e.clientY - rect.top) * dpr : -9999;
    }
    window.addEventListener("pointermove", onPointerMove, { passive: true });

    function draw() {
      const cx = (w * dpr) / 2;
      // Um pouco acima do centro: fica atrás do mascote/título da tela de
      // boas-vindas, sem ser cortada pelo compositor embaixo.
      const cy = h * dpr * 0.46;
      const R = Math.min(w, h) * dpr * 0.38;
      const focal = 2.6;
      // Rotação Y (auto + cursor) e inclinação X (base + cursor).
      const angY = ry + tiltY;
      const angX = TILT + tiltX;
      const cosY = Math.cos(angY);
      const sinY = Math.sin(angY);
      const cosT = Math.cos(angX);
      const sinT = Math.sin(angX);
      const SPOT = 160 * dpr; // raio do holofote do mouse
      const SPOT2 = SPOT * SPOT;

      ctx!.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        // Rotação em Y, depois inclinação em X.
        const x1 = p.x * cosY + p.z * sinY;
        const z1 = -p.x * sinY + p.z * cosY;
        const y2 = p.y * cosT - z1 * sinT;
        const z2 = p.y * sinT + z1 * cosT;
        // Projeção em perspectiva.
        const persp = focal / (focal - z2);
        const sx = cx + x1 * persp * R;
        const sy = cy + y2 * persp * R;
        const depth = (z2 + 1) / 2; // 0 (fundo) .. 1 (frente)
        let radius = (0.8 + depth * 2.0) * dpr;
        let alpha = 0.18 + depth * 0.35;
        // Holofote: pontos perto do cursor brilham e crescem.
        const dx = sx - spotX;
        const dy = sy - spotY;
        const d2 = dx * dx + dy * dy;
        if (d2 < SPOT2) {
          const k = 1 - Math.sqrt(d2) / SPOT; // 0 (borda) .. 1 (no cursor)
          radius += k * k * 2.6 * dpr;
          alpha = Math.min(1, alpha + k * 0.6);
        }
        ctx!.beginPath();
        ctx!.arc(sx, sy, radius, 0, Math.PI * 2);
        ctx!.fillStyle = `rgba(${ACCENT}, ${alpha.toFixed(3)})`;
        ctx!.fill();
      }
    }

    // Loop simples com requestAnimationFrame. O próprio rAF já pausa quando a
    // página está oculta e retoma ao voltar — NÃO usamos document.hidden para
    // parar/iniciar, porque o WebView2 às vezes reporta "hidden" mesmo com a
    // janela visível, o que deixava o canvas parado e preto.
    let raf = 0;
    function loop() {
      ry += 0.0016;
      // Suaviza a inclinação até o alvo do cursor (efeito elástico/parallax).
      tiltX += (targetTiltX - tiltX) * 0.06;
      tiltY += (targetTiltY - tiltY) * 0.06;
      draw();
      raf = requestAnimationFrame(loop);
    }

    if (reduced) {
      draw(); // quadro estático único
    } else {
      raf = requestAnimationFrame(loop);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      ro.disconnect();
      canvas.remove();
    };
  }, []);

  return (
    <div
      ref={wrapRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 opacity-60 [mask-image:radial-gradient(circle_at_50%_44%,black_38%,transparent_78%)]"
    />
  );
}
