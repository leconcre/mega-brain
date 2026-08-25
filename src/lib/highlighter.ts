// Highlighter Shiki "fine-grained": em vez de `codeToHtml` do pacote completo
// (que arrasta TODAS as linguagens e temas — centenas de chunks, +600KB de wasm),
// montamos um único highlighter com o motor Oniguruma e apenas o conjunto de
// linguagens que um assistente de código realmente usa, mais um tema.
//
// Linguagens fora desta lista caem para texto puro (sem erro). Se precisar de
// mais alguma, basta adicionar o import abaixo — cada uma é um chunk pequeno.
import { createHighlighterCore, type HighlighterCore } from "shiki/core";
import { createOnigurumaEngine } from "shiki/engine/oniguruma";

import vitesseDark from "@shikijs/themes/vitesse-dark";

import ts from "@shikijs/langs/typescript";
import tsx from "@shikijs/langs/tsx";
import js from "@shikijs/langs/javascript";
import jsx from "@shikijs/langs/jsx";
import json from "@shikijs/langs/json";
import python from "@shikijs/langs/python";
import rust from "@shikijs/langs/rust";
import go from "@shikijs/langs/go";
import java from "@shikijs/langs/java";
import c from "@shikijs/langs/c";
import cpp from "@shikijs/langs/cpp";
import csharp from "@shikijs/langs/csharp";
import shell from "@shikijs/langs/shellscript";
import powershell from "@shikijs/langs/powershell";
import html from "@shikijs/langs/html";
import css from "@shikijs/langs/css";
import scss from "@shikijs/langs/scss";
import sql from "@shikijs/langs/sql";
import yaml from "@shikijs/langs/yaml";
import toml from "@shikijs/langs/toml";
import markdown from "@shikijs/langs/markdown";
import php from "@shikijs/langs/php";
import ruby from "@shikijs/langs/ruby";
import swift from "@shikijs/langs/swift";
import kotlin from "@shikijs/langs/kotlin";
import docker from "@shikijs/langs/docker";
import diff from "@shikijs/langs/diff";

export const THEME = "vitesse-dark";

// Conjunto de linguagens efetivamente carregadas (para fallback a "text").
const LOADED = new Set([
  "typescript", "ts", "tsx", "javascript", "js", "jsx", "json",
  "python", "py", "rust", "rs", "go", "java", "c", "cpp", "c++",
  "csharp", "cs", "shellscript", "shell", "sh", "bash", "powershell", "ps", "ps1",
  "html", "css", "scss", "sql", "yaml", "yml", "toml", "markdown", "md",
  "php", "ruby", "rb", "swift", "kotlin", "kt", "docker", "dockerfile", "diff",
]);

export function isLoadedLang(lang: string): boolean {
  return LOADED.has(lang.toLowerCase());
}

let singleton: Promise<HighlighterCore> | null = null;

// Cria (uma única vez) e reaproveita o highlighter. Carregar o motor/wasm é caro;
// fazê-lo uma vez só evita o travão a cada bloco de código.
export function getHighlighter(): Promise<HighlighterCore> {
  if (!singleton) {
    singleton = createHighlighterCore({
      themes: [vitesseDark],
      langs: [
        ts, tsx, js, jsx, json, python, rust, go, java, c, cpp, csharp,
        shell, powershell, html, css, scss, sql, yaml, toml, markdown,
        php, ruby, swift, kotlin, docker, diff,
      ],
      engine: createOnigurumaEngine(import("shiki/wasm")),
    });
  }
  return singleton;
}

// Destaca `code` e devolve o HTML. Linguagem desconhecida vira texto puro.
export async function highlight(code: string, lang: string): Promise<string> {
  const hl = await getHighlighter();
  const safeLang = isLoadedLang(lang) ? lang.toLowerCase() : "text";
  return hl.codeToHtml(code, { lang: safeLang, theme: THEME });
}
