// Gera os arquivos de especialistas em ~/.claude/agents a partir do seed Rust,
// para ficarem disponíveis imediatamente (sem precisar do botão na UI).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const src = readFileSync(
  join(process.cwd(), "src-tauri", "src", "agents_seed.rs"),
  "utf8",
);

// Pega só o bloco DEFAULT_AGENTS (antes de DEFAULT_SKILLS).
const agentsBlock = src.split("DEFAULT_SKILLS")[0];

// Cada tupla: ( "name", "desc", "tools", r#"prompt"# )
const re =
  /\(\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]*)",\s*r#"([\s\S]*?)"#\s*,?\s*\)/g;

const dir = join(homedir(), ".claude", "agents");
mkdirSync(dir, { recursive: true });

let count = 0;
let m;
while ((m = re.exec(agentsBlock)) !== null) {
  const [, name, description, tools, prompt] = m;
  let md = "---\n";
  md += `name: ${name}\n`;
  md += `description: ${description}\n`;
  if (tools.trim()) md += `tools: ${tools}\n`;
  md += "---\n\n";
  md += prompt.trim() + "\n";
  writeFileSync(join(dir, `${name}.md`), md, "utf8");
  count++;
  console.log(`  + ${name}`);
}
console.log(`\n${count} especialistas criados em ${dir}`);
