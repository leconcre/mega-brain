import { useEffect, useState } from "react";
import { useStore } from "@/store/useStore";

// Pequeno burst de confete disparado quando um turno termina com sucesso
// (mesmo gatilho da comemoração do mascote: o contador celebrateSeq da store).
interface Piece {
  id: number;
  left: number; // % da largura
  x: number; // deriva horizontal (px)
  rot: number; // rotação final (deg)
  dur: number; // duração (s)
  delay: number; // atraso (s)
  color: string;
}

const COLORS = ["#2DD4BF", "#5eead4", "#a78bfa", "#fbbf24", "#fb7185", "#4ADE80"];

export function Confetti() {
  const seq = useStore((s) => s.celebrateSeq);
  const [pieces, setPieces] = useState<Piece[]>([]);

  useEffect(() => {
    if (seq === 0) return;
    const burst: Piece[] = Array.from({ length: 28 }, (_, i) => ({
      id: seq * 100 + i,
      left: Math.random() * 100,
      x: Math.random() * 160 - 80,
      rot: Math.random() * 720 - 360,
      dur: 1.1 + Math.random() * 0.8,
      delay: Math.random() * 0.15,
      color: COLORS[i % COLORS.length],
    }));
    setPieces(burst);
    const t = setTimeout(() => setPieces([]), 2200);
    return () => clearTimeout(t);
  }, [seq]);

  if (!pieces.length) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] overflow-hidden">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={{
            left: `${p.left}%`,
            background: p.color,
            animationDuration: `${p.dur}s`,
            animationDelay: `${p.delay}s`,
            ["--x" as string]: `${p.x}px`,
            ["--r" as string]: `${p.rot}deg`,
          }}
        />
      ))}
    </div>
  );
}
