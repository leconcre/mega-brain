// Diff linha-a-linha (LCS) para o visualizador de edições. Em vez de mostrar
// "tudo removido + tudo adicionado", calcula o menor conjunto de mudanças e
// preserva as linhas de contexto (iguais), como um diff de verdade.

export interface DiffRow {
  type: "eq" | "del" | "add";
  text: string;
  oldNo?: number;
  newNo?: number;
}

// Acima deste produto (linhas_antigas × linhas_novas) o LCS fica caro demais;
// caímos no diff simples (bloco removido + bloco adicionado).
const MAX_CELLS = 2_000_000;

export function lineDiff(oldStr: string, newStr: string): DiffRow[] {
  const a = String(oldStr).split("\n");
  const b = String(newStr).split("\n");
  const n = a.length;
  const m = b.length;

  if (n * m > MAX_CELLS) {
    const rows: DiffRow[] = [];
    a.forEach((text, i) => rows.push({ type: "del", text, oldNo: i + 1 }));
    b.forEach((text, i) => rows.push({ type: "add", text, newNo: i + 1 }));
    return rows;
  }

  // dp[i][j] = comprimento da maior subsequência comum de a[i..], b[j..].
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(m + 1).fill(0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] =
        a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  let oldNo = 1;
  let newNo = 1;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: "eq", text: a[i], oldNo: oldNo++, newNo: newNo++ });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: "del", text: a[i], oldNo: oldNo++ });
      i++;
    } else {
      rows.push({ type: "add", text: b[j], newNo: newNo++ });
      j++;
    }
  }
  while (i < n) rows.push({ type: "del", text: a[i++], oldNo: oldNo++ });
  while (j < m) rows.push({ type: "add", text: b[j++], newNo: newNo++ });
  return rows;
}

export function countChanges(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const r of rows) {
    if (r.type === "add") added++;
    else if (r.type === "del") removed++;
  }
  return { added, removed };
}
