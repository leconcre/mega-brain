# Sidecar de voz — Mega Brain (TTS + STT local)

Servidor local de **síntese de fala (TTS)** e **transcrição (STT)** em pt-BR,
100% offline e gratuito. O backend Rust (`src-tauri/src/voice.rs`) sobe este
processo e conversa com ele por **JSON por linha** em stdin/stdout — o mesmo
padrão que o app usa para pilotar o `claude`.

## Engines

| Função | Engine | Licença | Notas |
|--------|--------|---------|-------|
| TTS (padrão) | **Kokoro** | Apache 2.0 | Roda em CPU, <2GB VRAM, voz pt-br boa. |
| TTS (alta qualidade) | **XTTS v2** | CPML (**não-comercial**) | Mais natural + clonagem de voz. Usa a GPU (RTX 5080). |
| TTS (fallback) | **Piper** | MIT | Ultraleve, baixa latência. |
| STT | **faster-whisper** | MIT | Ditado em pt-br. |

## Instalação (na máquina do usuário)

O servidor sobe **sem nenhuma dependência** — o comando `health` reporta o que
está instalado e o que falta, e a UI mostra o `pip install` certo. Para usar uma
engine, instale-a num venv:

```powershell
# Recomendado: Python 3.11 (algumas libs de ML ainda não têm wheels p/ 3.14)
py -3.11 -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
```

### XTTS v2 com a GPU (RTX 5080)

Instale o PyTorch com CUDA **antes** de `coqui-tts` e descomente a linha no
`requirements.txt`:

```powershell
.\.venv\Scripts\pip install torch --index-url https://download.pytorch.org/whl/cu124
.\.venv\Scripts\pip install coqui-tts
```

## Cache dos modelos

Os pesos são baixados no primeiro uso (com barra de progresso na UI) e cacheados
em `MEGABRAIN_VOICE_CACHE` (definido pelo Rust, dentro do app-data). HuggingFace
e Torch são redirecionados para lá.

## Empacotamento (futuro)

Para distribuir sem exigir Python do usuário, empacotar com **PyInstaller**:

```powershell
.\.venv\Scripts\pyinstaller --onefile --name voice_server voice_server.py
```

O binário gerado vira um **sidecar Tauri** (`externalBin`), copiado para
`src-tauri/binaries/voice_server-<target-triple>`. Enquanto isso, o Rust procura
um interpretador Python (configurável nas Configurações) e roda este script.

## Protocolo

Requisições (uma JSON por linha no stdin):

```json
{"id":"1","type":"health"}
{"id":"2","type":"voices","engine":"kokoro"}
{"id":"3","type":"download","engine":"kokoro"}
{"id":"4","type":"tts","engine":"kokoro","voice":"pf_dora","speed":1.0,"text":"Olá!"}
{"id":"5","type":"stt","engine":"whisper","audio_b64":"<wav base64>","format":"wav"}
{"id":"6","type":"cancel","target":"4"}
{"type":"shutdown"}
```

Eventos (uma JSON por linha no stdout): `started`, `health`, `voices`,
`progress` (`pct`,`label`), `ready`, `audio` (`seq`,`sample_rate`,`format`,`b64`),
`audio_end`, `transcript` (`text`), `log`, `error`.

O áudio de TTS é emitido em trechos (por frase) como **PCM float32 mono** em
base64, para a UI começar a falar assim que o primeiro trecho chega.
