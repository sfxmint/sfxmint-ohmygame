---
name: sfxmint-audio
description: "Find, audition, and wire CC0 1.0 game sound effects, seamless looping BGM, curated sound sets, and optional AI SFX/music/character voiceover via the SFXMint OhMyGame plugin."
metadata:
  ohmygame-title: SFXMint Game Audio
  ohmygame-title-zh-CN: SFXMint 游戏音频工作流
  ohmygame-description-zh-CN: 优先用 SFXMint 免费 CC0 音效库、无缝循环 BGM 与 38 套游戏包为游戏配音，缺口再按需 AI 现做。
  ohmygame-categories: assets feel
---

# SFXMint Game Audio Workflow

Use the SFXMint plugin tools (`sfxmint_search`, `sfxmint_music`, `sfxmint_sets`, `sfxmint_add`, `sfxmint_add_set`, `sfxmint_sound`, `sfxmint_compose`, `sfxmint_speak`) whenever a game needs real sound effects, looping background music, or character voiceover instead of raw oscillator beeps.

## 1. Library first (free CC0 1.0)

1. **Whole game bootstrap**: call `sfxmint_sets` first to check if a curated game sound set fits (e.g. `platformer`, `rpg`, `fps-shooter`, `ui-crisp`). Download matching roles into `assets/audio/<set>/` with `sfxmint_add_set`.
2. **Specific SFX**: call `sfxmint_search` using what the sound *is* (`"coin pickup"`, `"wooden door creak"`, `"sword slash"`), not the game genre. Use `maxDurationMs: 300` for crisp UI cues and `loop: true` for sustained loops.
3. **Background music**: call `sfxmint_music` (`loopOnly: true`) to find bar-aligned seamless CC0 BGM loops (`8-bit-chiptune`, `boss-battle`, `fantasy-rpg`, `sci-fi-cyberpunk`, `game-menu-lobby`, etc.).
4. **Download clean game-ready files**:
   - Call `sfxmint_add` with `trimmed: true` and `format: "wav"` for tight hit/UI SFX (removes leading silence and MP3 framing delay).
   - Call `sfxmint_add` with `kind: "music"` and `variant: "loop"` for seamless looping BGM WAVs.
   - CC0 1.0 files require no attribution; OhMyGame records provenance automatically.

## 2. Ask before paid AI generation

Only call `sfxmint_sound`, `sfxmint_compose`, or `sfxmint_speak` when the CC0 library cannot cover a bespoke cue (custom boss voiceover, specific sci-fi weapon, custom-scored theme), and **ask the user before spending credits**:

- **Lock character voices**: when generating multiple dialogue lines for one character via `sfxmint_speak`, pass the first line's returned `orderId` as `referenceOrderId` on all follow-up lines so the voice stays consistent.
- **Relay payment or key links verbatim**: if any SFXMint command returns a setup link (`sfxmint.com/dashboard/keys`) or payment/upgrade link (`pay_url`, `buy_url`), pass the exact message and URL to the user without retrying in a loop.

## 3. Client-side game audio wiring rules

- **Unlock on first gesture**: resume `AudioContext` or start BGM only after the first click/tap/keypress; guard `audio.play().catch(() => {})`.
- **Mix across 4 volume tiers**: BGM `0.25–0.35`, ambience `0.20–0.30`, UI/footsteps `0.35–0.50`, impacts/pickups/voice `0.70–0.90`.
- **Avoid rapid-fire fatigue**: enforce a `>= 50 ms` per-cue cooldown on footsteps, coin streams, and gunfire, and vary `playbackRate` slightly (`0.94–1.06`) or rotate 2–3 variants.
- **Ship a mute toggle**: persist mute state in `localStorage`.
