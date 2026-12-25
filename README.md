# SFXMint for OhMyGame

Official [SFXMint](https://sfxmint.com) audio plugin for [OhMyGame](https://github.com/WhiteTowerAI/ohmygame).

## What it adds

- **Right-side SFXMint project panel** (`SFX` / `BGM` / `Sets`) with instant browser auditioning, category/genre filtering, drag-to-chat, and one-click project download.
- **Zero-config discovery**: search and audition **12,400+ CC0 1.0 sound effects**, **532 seamless looping BGM tracks**, and **38 curated game sound sets** with no API key required.
- **One API key for downloads + full-modality AI audio**: configure one free-to-start key from [sfxmint.com/dashboard/keys](https://sfxmint.com/dashboard/keys) to download silence-trimmed WAV/MP3/OGG files directly into your OhMyGame project (registered in Asset Canvas automatically; CC0 1.0 files require no `CREDITS.md` entry) and optionally generate custom SFX, looping ambience, 48 kHz seamless BGM, and locked character voiceover.
- **Bundled `sfxmint-audio` Skill**: teaches OhMyGame coding agents to search the free CC0 library first, download trimmed game-ready audio, wire clean four-tier game mixing, and ask before paid AI generation.

## Install

In OhMyGame, open **Plugins › Discover**, filter by **Audio**, and install **SFXMint**, or run:

```bash
omg plugin add sfxmint/sfxmint
```

Configure your SFXMint API key (needed for downloading files and AI generation; searching & auditioning work without a key):

```bash
omg plugin config sfxmint apiKey sfx_live_...
```

## Commands

| Command | Risk | Key needed | Purpose |
| --- | --- | --- | --- |
| `omg sfxmint search "coin pickup"` | `read` | No | Search 12,400+ CC0 1.0 sound effects |
| `omg sfxmint music "boss battle"` | `read` | No | Search 532 seamless looping CC0 BGM tracks |
| `omg sfxmint sets [id]` | `read` | No | Browse 38 curated game/app sound sets |
| `omg sfxmint add <slug> [--kind music]` | `write` | Yes | Download a CC0 SFX (trimmed WAV/MP3/OGG) or looping BGM into the project |
| `omg sfxmint add_set <id>` | `write` | Yes | Download a curated sound set + `sounds.json` manifest |
| `omg sfxmint sound "<prompt>"` | `paid` | Yes | Generate custom AI SFX or looping ambience (48 kHz) |
| `omg sfxmint compose "<prompt>"` | `paid` | Yes | Generate custom 30s 48 kHz seamless looping instrumental BGM |
| `omg sfxmint speak "<line>"` | `paid` | Yes | Generate preset, custom-designed, or locked character voiceover |

## Alternative: Remote MCP

You can also connect SFXMint's Remote MCP server directly in OhMyGame without installing the plugin:

```bash
omg mcp-server add sfxmint --url https://sfxmint.com/mcp
```

## License

Plugin source code is licensed under Apache-2.0. SFXMint public library audio is CC0 1.0; AI-generated audio follows [SFXMint Terms](https://sfxmint.com/terms).
