# AGENTS.md — MiniGames Platform

Agent-facing notes for working in this repo. Read this before making changes.
(User-facing docs live in `README.md` and `PROJECT_DOCUMENTATION.md`.)

## Stack

- **Next.js 14 (App Router) + React 18 + TypeScript + Tailwind**, Supabase (Postgres) backend
- Package manager: **pnpm** (store at `C:\Users\高善豪\AppData\Local\pnpm\store\v11`, shared with the
  `studyplatform` project — do NOT upgrade Next to match other projects; each keeps its own version)
- Node on this machine is v26; `npm.ps1`/`npx.ps1` are **blocked by PowerShell execution policy** —
  use `pnpm <cmd>` or `node_modules\.bin\<tool>.cmd` instead.

## Verification commands

```powershell
node tests/run-tests.mjs                 # 141 logic tests, plain node, no deps needed
node_modules\.bin\tsc.cmd --noEmit       # NOTE: 2 pre-existing broken test files (see Known issues)
node_modules\.bin\next.cmd lint          # clean for chase-thief; warnings exist in heist-rush/leaderboard
node_modules\.bin\next.cmd build         # must pass; "Dynamic server usage" logs during static gen are normal
pnpm dev                                 # dev server on http://localhost:3000
```

## Directory map

- `src/app/games/<game-key>/page.tsx` — route page: metadata + renders the feature component
- `src/features/<game-key>/` — game code:
  - `logic.ts` — **pure functions, no React, no DOM** (tick/move/score). Injectable `rng` for tests.
  - `<game-key>-game.tsx` — `'use client'` UI component
- `src/config/games.ts` — `GAMES` registry (name, icon, colors, path, scoreLabel, lowerIsBetter,
  hasDifficulty). `GAME_KEYS` is derived from it.
- `src/types/game.ts` — `GameKey` union — **must add the new key here manually**
- `src/lib/validation/schema.ts` — zod `scoreSubmissionSchema` gameKey enum — add key here too
- `src/lib/validation/score-rules.ts` — `SCORE_RULES` per game: `maxScore`, `minDurationPerPoint`,
  `description`. Server applies **3× tolerance** on `minDurationPerPoint` when validating submissions.
- `src/features/auth/use-score-submit.ts` — `submitScore({ gameKey, score, durationMs, ... })`
- `src/lib/sound/sound-types.ts` — allowed `SoundId`: `'click' | 'start' | 'score' | 'combo' | 'gameOver'`
- `supabase/migrations/NNNN_add_<game>.sql` — one INSERT into `games` per game, always
  `ON CONFLICT (game_key) DO NOTHING` (idempotent). Numbering is per-project; next is **0015**.
- `tests/run-tests.mjs` — plain-node test runner (assert-based, no framework). Add a
  `// ---------- <game> ----------` section with imports from the game's logic.ts + a
  `validateScoreRules` plausibility test.

## Adding a new game — full checklist

1. `src/features/<game>/logic.ts` — pure game state machine + constants
2. `src/features/<game>/<game-key>-game.tsx` — UI (copy patterns from `whack-a-mole` or `chase-thief`)
3. `src/app/games/<game-key>/page.tsx` — metadata + default export
4. Register the key in **all four**: `src/types/game.ts` (union), `src/config/games.ts` (registry),
   `src/lib/validation/schema.ts` (zod enum), `src/lib/validation/score-rules.ts` (rules)
5. `supabase/migrations/NNNN_add_<game>.sql` + apply to the DB (see Supabase notes)
6. Tests in `tests/run-tests.mjs`
7. Run the verification commands above

## UI patterns that must be kept

- **Game sessions**: call `startRun('<game>')` from `useScoreSubmit()` on EVERY new run; scores without
  a session are rejected. `submitScore` requires `durationMs`, which must not exceed real time.
- **DB functions**: revoke EXECUTE from `PUBLIC, anon, authenticated`; grant to `service_role` only.
- **Score submission**: single submit per run via a `submittedRef` guard in a `useEffect` gated on
  `phase === 'over'`; submit `durationMs` = actual play duration.
- **Game loop**: `setInterval` calling pure `tick(state, dtMs)`; stop interval on game over.
- **Grid games** (see `src/features/chase-thief/chase-thief-game.tsx`):
  - Grid must set **both** `gridTemplateColumns` and `gridTemplateRows` to `repeat(n, 1fr)` —
    auto-sized rows change height when sprite content moves between rows and the map "shakes".
  - Sprites are absolutely-positioned overlay divs moved by `transform: translate(x*100%, y*100%)`
    with a linear CSS transition matching the move interval (smooth gliding). The positioning
    context must be a wrapper that hugs the grid exactly (no padding/gap), or sprites drift.
  - Emoji glyphs must exist in **Windows 10 Segoe UI Emoji** (no Unicode 13+: 🥷 shows as a white
    square — use 🦹 etc.).

## Supabase

- **This app's DB is project `jliawaulraxbifisrbme`** (URL in `.env`).
  ⚠️ The Supabase **MCP in this workspace is bound to a different project** (`tleivgijcttddzrhprfj`,
  the studyplatform). Don't run this project's SQL through MCP `execute_sql` — it hits the wrong DB.
  Apply migrations via the Supabase dashboard SQL Editor, or REST with the service-role key from
  `.env` (never print the key).
- Custom auth: players table + cookie sessions (not Supabase Auth). RLS-protected tables.

## Known issues (pre-existing, not yours to fix silently)

- `tsc --noEmit` fails on `src/features/brick-blast/logic.test.ts` (imports non-exported constants)
  and `src/features/tank-fight/logic.test.ts` (missing test-runner types + non-exported vec helpers).
  Excluded from the Next build; fix separately if asked.
- Lint warnings in `heist-rush/*` and `leaderboard/page.tsx` (react-hooks/exhaustive-deps).
- Stray non-code files in repo root: screenshots, `sky-brawl-files.zip`, `dev-server.log`,
  `presentation.html` — leave them alone.

## Recent state (Dec 2026)

- Game `chase-thief` (cop catches fleeing thief, 60s, +1 per catch) fully shipped:
  logic + UI + page + registry + score rules + zod + migration 0010 (applied & verified in DB).
- Migrations 0001–0010 all applied. `games` table row for chase-thief confirmed via REST.
