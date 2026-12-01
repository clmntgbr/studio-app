# Watch SRT overlay — design

Dec 1, 2026

## Goal

On `/media/[id]/watch`, when Settings **Burn SRT** (`burnSubtitles`) is on, show timeline-aware captions on both the 16:9 player and the 9:16 phone preview.

## Behavior

- Gate: `config.burnSubtitles === true`
- Both videos show the same active cue (clock = main player `currentTime`)
- Cues use **source time** so they stay in sync with Watch playback
- Words outside KEEP timeline segments are dropped (same keep set as burn-in)
- Missing transcript/timeline → no overlay (silent)

## Implementation

- Fetch existing timeline + transcript APIs (no new backend)
- Client: clip words to KEEP segments → group into line cues → overlay component
- UI: bottom-centered text, drop shadow, `pointer-events-none`

## Non-goals

- Native `<track>` / WebVTT from output-time SRT
- ASS karaoke styling
- New subtitle API
