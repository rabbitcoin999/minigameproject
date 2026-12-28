# MiniGames Platform - Complete Project Documentation

A comprehensive guide to the architecture, games, and implementation of the MiniGames Platform.

---

## Table of Contents

1. [Project Overview](#project-overview)
2. [Tech Stack](#tech-stack)
3. [Project Structure](#project-structure)
4. [Core Systems](#core-systems)
   - [Authentication](#authentication)
   - [Database & Supabase](#database--supabase)
   - [Score Validation & Anti-Cheat](#score-validation--anti-cheat)
   - [Leaderboards](#leaderboards)
   - [Sound System](#sound-system)
5. [Games Catalog](#games-catalog)
   - [Snake](#snake)
   - [2048](#2048)
   - [Memory Game](#memory-game)
   - [Reaction Test](#reaction-test)
   - [Whack-a-Mole](#whack-a-mole)
   - [Neon Runner](#neon-runner)
   - [Brick Blast](#brick-blast)
   - [Apex Racing](#apex-racing)
   - [Tank Fight](#tank-fight)
   - [Tone Drop](#tone-drop)
6. [API Reference](#api-reference)
7. [Database Schema](#database-schema)
8. [Adding New Games](#adding-new-games)
9. [Deployment](#deployment)
10. [Testing](#testing)

---

## Project Overview

The MiniGames Platform is a full-stack web application where players register with a **Player ID + password** (no email required), play 15 classic and original mini-games, save scores automatically, and compete on global leaderboards.

### Key Features

- **15 Fully Playable Games** — Snake, 2048, Memory, Reaction, Whack-a-Mole, Neon Runner, Brick Blast, Apex Racing, Tank Fight, Tone Drop, Heist Rush, Sky Brawl, Chase Thief, Emergency Landing, Stunt Plane Challenge
- **Custom Authentication** — Player ID + password (bcrypt), HTTP-only JWT cookies, rate limiting
- **Global Leaderboards** — Per game, with difficulty splits where applicable
- **Player Profiles & Statistics** — Personal bests, play counts, recent history, aggregate stats
- **Security-First** — Server-side score validation, anti-cheat session tokens, RLS on database
- **Responsive Dark UI** — Desktop, tablet, mobile support with fullscreen modes
- **Sound System** — Web Audio API with procedural synthesis for game sounds

---

## Tech Stack

| Layer | Technology | Version |
|-------|------------|---------|
| **Frontend Framework** | Next.js (App Router) | 14.2.15 |
| **Language** | TypeScript | 5.6.2 |
| **Styling** | Tailwind CSS | 3.4.13 |
| **Database** | PostgreSQL (via Supabase) | 2.45.4 |
| **Auth** | Custom (jose JWT + bcryptjs) | jose 5.9.3, bcryptjs 2.4.3 |
| **Validation** | Zod | 3.23.8 |
| **3D Graphics** | Three.js | 0.187.0 |
| **Testing** | Custom runner (Node --experimental-strip-types) | — |
| **Deployment** | Vercel | — |

---

## Project Structure

```
mini-games-platform/
├── public/                          # Static assets
├── scripts/                         # Build/setup scripts
├── supabase/
│   └── migrations/                  # SQL migrations (7 files)
├── src/
│   ├── app/                         # Next.js App Router pages
│   │   ├── (public)/                # Public routes (no auth required)
│   │   │   ├── page.tsx             # Home page
│   │   │   ├── games/page.tsx       # Games catalog
│   │   │   ├── leaderboard/page.tsx # Leaderboards
│   │   │   ├── login/page.tsx       # Login
│   │   │   └── register/page.tsx    # Registration
│   │   ├── (protected)/             # Auth-required routes
│   │   │   ├── profile/page.tsx     # Player profile
│   │   │   └── statistics/page.tsx  # Player statistics
│   │   ├── games/                   # Individual game pages
│   │   │   ├── snake/page.tsx
│   │   │   ├── 2048/page.tsx
│   │   │   ├── memory/page.tsx
│   │   │   ├── reaction/page.tsx
│   │   │   ├── whack-a-mole/page.tsx
│   │   │   ├── runner/page.tsx
│   │   │   ├── brick-blast/page.tsx
│   │   │   ├── racing/page.tsx
│   │   │   ├── tank-fight/page.tsx
│   │   │   └── tone-drop/page.tsx
│   │   ├── api/                     # REST API endpoints
│   │   │   ├── auth/
│   │   │   │   ├── login/route.ts
│   │   │   │   ├── logout/route.ts
│   │   │   │   ├── me/route.ts
│   │   │   │   └── register/route.ts
│   │   │   ├── scores/
│   │   │   │   ├── route.ts              # Submit score
│   │   │   │   ├── history/route.ts      # Score history
│   │   │   │   └── personal-best/route.ts # Personal bests
│   │   │   ├── leaderboard/[game]/
│   │   │   │   ├── route.ts              # Public leaderboard
│   │   │   │   └── me/route.ts           # Player's rank
│   │   │   ├── players/me/
│   │   │   │   ├── route.ts              # Profile
│   │   │   │   └── statistics/route.ts   # Aggregate stats
│   │   │   └── games/[game]/session/route.ts # Anti-cheat session
│   │   ├── layout.tsx               # Root layout
│   │   ├── template.tsx             # Route template
│   │   └── globals.css              # Global styles
│   │
│   ├── components/                  # Shared UI components
│   │   ├── layout/
│   │   │   └── footer.tsx
│   │   ├── navigation/
│   │   │   └── navbar.tsx
│   │   ├── profile/
│   │   │   └── auth-guard.tsx
│   │   ├── ui/
│   │   │   ├── button.tsx
│   │   │   ├── card.tsx
│   │   │   └── volume-slider.tsx
│   │   └── games/
│   │       └── game-card.tsx
│   │
│   ├── features/                    # Game logic + UI (one folder per game)
│   │   ├── auth/
│   │   │   ├── use-auth.tsx         # Auth hook
│   │   │   └── use-score-submit.tsx # Score submission hook
│   │   ├── snake/
│   │   │   ├── logic.ts             # Pure game logic
│   │   │   └── snake-game.tsx       # React component
│   │   ├── 2048/
│   │   │   ├── logic.ts
│   │   │   └── game2048.tsx
│   │   ├── memory/
│   │   │   ├── logic.ts
│   │   │   └── memory-game.tsx
│   │   ├── reaction/
│   │   │   ├── logic.ts
│   │   │   └── reaction-game.tsx
│   │   ├── whack-a-mole/
│   │   │   ├── logic.ts
│   │   │   └── whack-a-mole-game.tsx
│   │   ├── runner/
│   │   │   ├── logic.ts
│   │   │   ├── runner-game.tsx
│   │   │   └── runner-viewport.tsx
│   │   ├── brick-blast/
│   │   │   ├── constants.ts
│   │   │   ├── physics.ts
│   │   │   ├── logic.ts
│   │   │   ├── logic.test.ts
│   │   │   ├── types.ts
│   │   │   └── brick-blast.tsx
│   │   ├── racing/
│   │   │   ├── format.ts
│   │   │   └── racing-game.tsx
│   │   ├── tank-fight/
│   │   │   ├── constants.ts
│   │   │   ├── logic.ts
│   │   │   ├── logic.test.ts
│   │   │   ├── types.ts
│   │   │   └── tank-fight-game.tsx
│   │   └── tone-drop/
│   │       ├── constants.ts
│   │       ├── logic.ts
│   │       ├── types.ts
│   │       ├── index.ts
│   │       └── tone-drop-game.tsx
│   │
│   ├── lib/                         # Core libraries
│   │   ├── api/
│   │   │   └── response.ts          # Consistent API responses
│   │   ├── auth/
│   │   │   ├── password.ts          # bcrypt helpers
│   │   │   ├── session.ts           # JWT session management
│   │   │   └── rate-limit.ts        # Shared (database-backed) rate limiting
│   │   ├── database/
│   │   │   ├── supabase.ts          # Supabase clients (admin + anon)
│   │   │   ├── queries.ts           # Database queries
│   │   │   └── scores.ts            # Score submission & PB logic
│   │   ├── sound/
│   │   │   ├── sound-context.tsx    # React context for sounds
│   │   │   ├── sound-manager.ts     # Web Audio API manager
│   │   │   ├── sound-types.ts       # Sound type definitions
│   │   │   ├── hover-sound.ts       # UI hover sounds
│   │   │   └── index.ts             # Exports
│   │   └── validation/
│   │       ├── schema.ts            # Zod schemas
│   │       └── score-rules.ts       # Score validation rules
│   │
│   ├── config/
│   │   └── games.ts                 # Central game registry
│   │
│   ├── types/
│   │   ├── api.ts                   # API response types
│   │   ├── player.ts                # Player types
│   │   └── game.ts                  # Game types
│   │
│   └── middleware.ts                # Next.js middleware (if any)
│
├── tests/
│   └── run-tests.mjs                # Test runner
│
├── .env.example                     # Environment template
├── .env                             # Local environment (gitignored)
├── .eslintrc.json
├── .gitignore
├── next.config.mjs
├── package.json
├── package-lock.json
├── postcss.config.mjs
├── tailwind.config.ts
├── tsconfig.json
├── PLAN.md                          # Original requirements
├── README.md                        # Quick start guide
└── PROJECT_DOCUMENTATION.md         # This file
```

---

## Core Systems

### Authentication

**Location:** `src/lib/auth/`, `src/features/auth/`, `src/app/api/auth/`

#### How It Works

1. **Registration** (`POST /api/auth/register`)
   - Validates Player ID format (3-20 alphanumeric + underscore)
   - Hashes password with bcrypt (cost factor 10)
   - Inserts player into `players` table
   - Creates session JWT → sets `mgp_session` HttpOnly cookie

2. **Login** (`POST /api/auth/login`)
   - Fetches player by case-insensitive Player ID
   - Verifies bcrypt hash
   - Creates session JWT → sets cookie

3. **Session JWT** (`src/lib/auth/session.ts`)
   ```typescript
   // Payload
   {
     playerId: string,      // UUID
     playerHandle: string,  // Player ID
     iat: number,
     exp: number            // 7 days
   }
   ```
   - Signed with `SESSION_SECRET` (HS256 via jose)
   - Cookie: `HttpOnly`, `SameSite=Lax`, `Secure` (production), 7-day expiry

4. **Session Verification** (`GET /api/auth/me`)
   - Reads `mgp_session` cookie
   - Verifies JWT signature & expiry
   - Returns `{ player: { id, playerId, createdAt } }`

5. **Client Hook** (`src/features/auth/use-auth.tsx`)
   - Calls `/api/auth/me` on mount
   - Provides `player` object or `null`
   - Auto-refreshes on focus

#### Rate Limiting

`src/lib/auth/rate-limit.ts` calls the `consume_rate_limit()` database function: an atomic
fixed-window counter in the `rate_limits` table, shared by every server instance. Keys are
SHA-256 hashed so raw IPs are not stored. Expired rows are cleaned up opportunistically.

| Endpoint | Key | Limit |
|----------|-----|-------|
| `POST /api/auth/login` | IP | 10 / 15 min |
| `POST /api/auth/register` | IP | 5 / hour |
| `PATCH /api/players/me` | player | 10 / hour |
| `POST /api/games/[game]/session` | player | 120 / min |
| `POST /api/scores` | player, and IP | 60 / min, 240 / min |

- Over the limit: `429 RATE_LIMITED` with `Retry-After`.
- Store unreachable (3 s timeout): **fail closed** with `503 RATE_LIMIT_UNAVAILABLE`.
- No extra service or environment variable is needed. Redis (for example Upstash) is a possible
  replacement if database load ever becomes a concern.
- The client IP comes from `x-forwarded-for`, which Vercel sets itself. Behind another proxy,
  make sure it overwrites this header, otherwise clients can spoof it.

---

### Database & Supabase

**Location:** `src/lib/database/`, `supabase/migrations/`

#### Supabase Clients

```typescript
// src/lib/database/supabase.ts
getSupabaseAdmin() → SupabaseClient   // service-role key, server only, bypasses RLS
```

All database access goes through API routes using this client. There is no browser-side client.

#### Row Level Security (RLS)
- Enabled on ALL tables: `players`, `games`, `game_scores`, `player_stats`, `game_sessions`, `daily_goals`, `rate_limits`
- **NO public policies** — anon key cannot read/write directly
- All data access goes through API routes using service key
- `safe_players` view excludes `password_hash`; since 0014 it is `security_invoker` and revoked from public roles

#### Migrations

| File | Description |
|------|-------------|
| `0001_initial_schema.sql` | Core tables, indexes, 5 initial games, RLS |
| `0002_leaderboard_functions.sql` | `get_leaderboard`, `get_player_rank`, `increment_player_stats` |
| `0003_add_runner.sql` | Add Neon Runner |
| `0004_add_brick_blast.sql` | Add Brick Blast |
| `0005_add_racing.sql` | Add Apex Racing |
| `0006_add_tank_fight.sql` | Add Tank Fight |
| `0007_add_tone_drop.sql` | Add Tone Drop |
| `0008_add_heist_rush.sql` | Add Heist Rush |
| `0009_add_sky_brawl.sql` | Add Sky Brawl |
| `0010_add_chase_thief.sql` | Add Chase Thief |
| `0010_add_daily_goals.sql` | Daily goals table |
| `0011_add_emergency_landing.sql` | Add Emergency Landing |
| `0012_add_daily_goals.sql` | Idempotent repeat of the daily goals table |
| `0013_add_stunt_plane.sql` | Add Stunt Plane, rank-by-time leaderboard |
| `0014_security_hardening.sql` | Atomic score submission, shared rate limiting, permission lockdown |

**Applying migrations:** run them in the Supabase SQL Editor in file order. Apply `0014`
**before** deploying the matching code (it is additive; the previous code keeps working).
Re-running it is safe. Note: two files share the number `0010`, which the Supabase CLI
(`supabase db push`) treats as a version conflict, so use the SQL Editor.

---

### Score Validation & Anti-Cheat

**Location:** `src/lib/validation/`, `src/app/api/scores/route.ts`

#### Server-Side Validation Flow

```
run starts   → POST /api/games/[game]/session   (single-use token, 12 h lifetime)
run ends     → POST /api/scores
                 → verify session cookie, rate limits, Zod schema (token + duration required)
                 → validateScoreRules()     per-game bounds
                 → computeMinElapsedMs()    least real time this result needs
                 → rpc submit_game_score()  ONE database transaction:
                       lock session row → check owner, game, unused, not expired
                       → check elapsed time (database clock) → mark session used
                       → update player_stats → compare personal best → insert score
                 → daily goal check (outside the transaction, non-fatal)
```

Personal bests are derived from `game_scores`; time-ranked games (memory, heist-rush) compare
`completion_time`. Any database error rolls back the whole transaction.

**What this cannot do:** games run in the browser, so the server cannot replay them. A modified
client that waits long enough can still submit a plausible fake score.

#### Score Rules (`src/lib/validation/score-rules.ts`)

Each game defines a `ScoreRule`:

```typescript
interface ScoreRule {
  maxScore: number;                    // Hard ceiling
  minDurationPerPoint?: number;        // ms per point (sanity)
  requiresCompletionTime?: boolean;    // Must provide completion_time
  requiresDifficulty?: boolean;        // Must provide difficulty
  minCompletionTime?: number;          // Impossible-fast detection (ms)
  maxCompletionTime?: number;          // Impossibly-slow cap (ms)
  description: string;
}
```

The values for every game are in `SCORE_RULES` in that file.

#### Anti-Cheat: Game Sessions

A session token is **mandatory** for every score. It is bound to one player and one game, expires
after 12 hours, and can be consumed once. Client code uses `useScoreSubmit()`:
call `startRun(gameKey)` whenever a run starts, then `submitScore(...)` when it ends.
`computeMinElapsedMs()` allows 10 s of network delay.

---

### Leaderboards

**Location:** `supabase/migrations/0002_leaderboard_functions.sql`, `src/app/api/leaderboard/`

#### RPC Function: `get_leaderboard`

```sql
get_leaderboard(
  p_game_key VARCHAR,
  p_difficulty VARCHAR DEFAULT NULL,
  p_mode VARCHAR DEFAULT NULL,      -- 'quick' | 'standard'
  p_limit INTEGER DEFAULT 100,
  p_offset INTEGER DEFAULT 0
)
```

#### Ranking Logic

The leaderboard handles **four ranking modes**:

| Game(s) | Primary Metric | Secondary | Direction | Difficulty Split |
|---------|---------------|-----------|-----------|------------------|
| Snake, 2048, Whack-a-Mole, Brick Blast, Tank Fight | Score | created_at | Higher = Better | No |
| Neon Runner | Distance (Score) | created_at | Higher = Better | No |
| Memory | Completion Time | Score (moves) | Lower = Better | **Yes** (easy/medium/hard) |
| Reaction | Score (avg ms) | — | Lower = Better | No |
| Apex Racing | Completion Time (lap) | — | Lower = Better | No |
| **Tone Drop** | Score (0-100 avg) | — | **Higher = Better** | **Yes** (easy/medium/hard) |

#### Key Implementation Details

- Returns **one row per player** (their single best attempt)
- Uses `ROW_NUMBER()` with `PARTITION BY player_id` to deduplicate
- Tie-breakers: `created_at ASC` (earlier = better)
- Mode filtering: `play_duration_ms` (30000 = quick, 60000 = standard)
- `time_primary` flag: `g.game_key = 'memory'` in SQL

#### Player Rank RPC: `get_player_rank`

Returns the authenticated player's position on a specific leaderboard.

---

### Sound System

**Location:** `src/lib/sound/`

#### Architecture

```
SoundProvider (React Context)
  └── SoundManager (singleton)
        ├── AudioContext (Web Audio API)
        ├── Master Gain Node
        ├── SFX Gain Node
        ├── Music Gain Node
        └── Sound Buffers (procedural synthesis)
```

#### Features

- **Procedural Synthesis** — No audio files; sounds generated at runtime
- **Per-Sound Volume Control** — Master, SFX, Music sliders
- **Spatial/3D Support** — Panner nodes for positional audio
- **Low Latency** — Pre-decoded buffers, resumed on user interaction

#### Sound Types (`src/lib/sound/sound-types.ts`)

```typescript
type SoundId =
  // UI
  | 'hover' | 'click' | 'success' | 'error'
  // Game-specific
  | 'snakeEat' | 'snakeDeath'
  | 'tileMerge' | 'tileMove' | 'gameOver2048'
  | 'cardFlip' | 'cardMatch' | 'cardMismatch' | 'memoryComplete'
  | 'reactionReady' | 'reactionGo' | 'reactionClick' | 'reactionFalseStart'
  | 'moleHit' | 'moleMiss' | 'molePop' | 'whackGameOver'
  | 'runnerJump' | 'runnerDash' | 'runnerHit' | 'runnerScore'
  | 'brickHit' | 'paddleHit' | 'wallHit' | 'brickGameOver' | 'brickLevelUp'
  | 'engineIdle' | 'engineRev' | 'engineBoost' | 'racingDrift' | 'racingCollide' | 'racingLap'
  | 'tankShoot' | 'tankExplosion' | 'tankHit' | 'tankEnemyShoot' | 'tankPowerup' | 'tankWave'
  // Tone Drop
  | 'note1' | 'note2' | 'note3' | 'note4' | 'note5' | 'note6'
  | 'toneDropStart' | 'toneDropPause' | 'toneDropGameOver'
```

#### Usage in Components

```tsx
import { useSound } from '@/lib/sound/sound-context';

function MyGame() {
  const { play, setMasterVolume, masterVolume } = useSound();
  
  const handleHit = () => play('snakeEat');
  
  return <VolumeSlider volume={masterVolume} onChange={setMasterVolume} />;
}
```

---

## Games Catalog

All games follow the same architecture:
- **Pure Logic** (`logic.ts`) — Zero React dependencies, fully testable
- **React Component** (`*-game.tsx`) — Handles input, rendering, score submission
- **Page** (`src/app/games/<game>/page.tsx`) — Thin wrapper, metadata
- **Registered in** `src/config/games.ts` — Central registry

---

### Snake

**Path:** `/games/snake`  
**Config Key:** `snake`  
**Score:** Food × 10 (higher = better)  
**Difficulty:** No  
**Duration:** Infinite (until death)

#### How It Works

**Logic (`src/features/snake/logic.ts`):**
- Grid: 20×20 cells
- Snake starts at center, length 3
- Food spawns randomly on empty cells
- Arrow keys / WASD / touch swipe to change direction
- Game over: wall collision or self-collision
- Score = food eaten × 10

**Component (`src/features/snake/snake-game.tsx`):**
- Canvas rendering (600×600, responsive)
- 60 FPS game loop via `requestAnimationFrame`
- Touch controls: swipe detection
- Score submission on game over
- Personal best display
- Fullscreen support

#### Score Validation
- `maxScore: 10000`
- `minDurationPerPoint: 100` (100ms per food minimum)
- `requiresCompletionTime: false`

---

### 2048

**Path:** `/games/2048`  
**Config Key:** `2048`  
**Score:** Sum of merged tiles (higher = better)  
**Difficulty:** No  
**Duration:** Infinite (until no moves)

#### How It Works

**Logic (`src/features/2048/logic.ts`):**
- Grid: 4×4
- Two initial tiles (2 or 4)
- Arrow keys / WASD / touch swipe to slide
- Tiles merge when same value collide (2+2=4, 4+4=8...)
- New tile spawns after each move (90% 2, 10% 4)
- Win: reach 2048 tile (game continues)
- Game over: no valid moves
- Score = sum of all merge values

**Component (`src/features/2048/game2048.tsx`):**
- CSS Grid rendering (animations via Tailwind)
- Touch swipe with threshold detection
- "New Best" animation
- Continue after 2048
- Fullscreen support

#### Score Validation
- `maxScore: 1000000`
- `minDurationPerPoint: 50`

---

### Memory Game

**Path:** `/games/memory`  
**Config Key:** `memory`  
**Score:** Move count (lower = better)  
**Completion Time:** Yes (ms, lower = better)  
**Difficulty:** **Yes** (easy/medium/hard)  
**Duration:** Until all pairs matched

#### How It Works

**Logic (`src/features/memory/logic.ts`):**
- Difficulties:
  - Easy: 4×3 = 12 cards (6 pairs)
  - Medium: 6×4 = 24 cards (12 pairs)
  - Hard: 8×5 = 40 cards (20 pairs)
- Cards shuffled (Fisher-Yates)
- Click/tap to flip two cards
- Match: cards stay revealed
- Mismatch: cards flip back after 800ms
- Tracks: moves, completion time
- Score = move count (lower better)

**Component (`src/features/memory/memory-game.tsx`):**
- Responsive CSS Grid
- Flip animation (CSS 3D transform)
- Timer display
- Move counter
- Difficulty selector on idle screen
- Fullscreen support

#### Leaderboard Ranking
- **Primary:** `completion_time ASC` (fastest first)
- **Tie-breaker:** `score ASC` (fewer moves)
- **Separate boards per difficulty**

#### Score Validation
- `maxScore: 100` (max moves)
- `requiresCompletionTime: true`
- `requiresDifficulty: true`
- `minCompletionTime: 2000` (2 seconds)
- `maxCompletionTime: 3600000` (1 hour)

---

### Reaction Test

**Path:** `/games/reaction`  
**Config Key:** `reaction`  
**Score:** Average reaction time in ms (lower = better)  
**Difficulty:** No  
**Duration:** 5 rounds

#### How It Works

**Logic (`src/features/reaction/logic.ts`):**
- 5 rounds per game
- Each round:
  1. Red screen → "Wait for green..."
  2. Random delay (2-5 seconds)
  3. Green screen → "CLICK!"
  4. Measure click time
  5. Too early (< 100ms after green) = false start
- Final score = average of valid rounds (ms)
- False starts excluded from average but counted

**Component (`src/features/reaction/reaction-game.tsx`):**
- Full-screen color transitions
- Large click target (entire screen)
- Visual feedback: "Too early!", "XXX ms"
- Round-by-round results
- Prevents button swallowing clicks (uses `<div role="button">`)

#### Leaderboard Ranking
- **Primary:** `score ASC` (average ms, lower better)
- No completion_time used

#### Score Validation
- `maxScore: 5000` (5 seconds max average)
- `minCompletionTime: 50` (50ms minimum humanly possible)
- `maxCompletionTime: 5000`

---

### Whack-a-Mole

**Path:** `/games/whack-a-mole`  
**Config Key:** `whack-a-mole`  
**Score:** Hits × 10 (higher = better)  
**Difficulty:** No  
**Duration:** 30 seconds fixed

#### How It Works

**Logic (`src/features/whack-a-mole/logic.ts`):**
- 3×3 grid = 9 holes
- Moles pop up for 800-1200ms (random)
- Spawn interval: 600-1000ms (random)
- Click/tap mole to whack (+10 points)
- Miss: mole laughs, goes down
- 30-second timer
- Final score = hits × 10

**Component (`src/features/whack-a-mole/whack-a-mole-game.tsx`):**
- CSS Grid holes with animated moles
- Mole states: hidden → rising → visible → sinking → hidden
- Touch + click support
- Countdown timer
- Combo streak display
- Game over overlay with final score
- Ref guard prevents double-submission on time-up

#### Score Validation
- `maxScore: 1000`
- `minDurationPerPoint: 30` (30ms per point minimum)

---

### Neon Runner

**Path:** `/games/runner`  
**Config Key:** `runner`  
**Score:** Distance in meters (higher = better)  
**Difficulty:** No  
**Duration:** Infinite (until crash)

#### How It Works

**Logic (`src/features/runner/logic.ts`):**
- Endless runner, 3 lanes
- Player auto-runs forward
- Obstacles: barriers (jump), low walls (slide), blocks (dash through)
- Controls: ↑/Space = jump, ↓ = slide, → = dash
- Speed increases over time
- Distance = score (meters)
- 3 lives, respawn after hit

**Component (`src/features/runner/runner-game.tsx`):**
- Three.js 3D rendering (neon aesthetic)
- Procedural obstacle generation
- Particle effects
- `RunnerViewport` component for canvas management
- Mobile: touch zones (left=slide, center=jump, right=dash)
- Fullscreen with pseudo-fullscreen fallback

#### Score Validation
- `maxScore: 100000`
- `minDurationPerPoint: 10`

---

### Brick Blast

**Path:** `/games/brick-blast`  
**Config Key:** `brick-blast`  
**Score:** Bricks destroyed × points (higher = better)  
**Difficulty:** No  
**Duration:** Until win (all destructible bricks cleared) or lose (ball lost)

#### How It Works

**Logic (`src/features/brick-blast/logic.ts`, `physics.ts`):**
- Breakout/Arkanoid clone
- Paddle at bottom, ball bounces
- Brick grid varies by level (4-7 rows × 10 cols)
- **Special brick types** (not collectible power-ups):
  - `normal` — 1 hit, 10 pts (green)
  - `hard` — 2 hits, 25 pts (amber)
  - `unbreakable` — indestructible, 0 pts (slate)
  - `explosive` — 1 hit, 50 pts, destroys adjacent bricks in radius (red)
  - `multiplier` — 1 hit, 5 pts × 2 = 10 pts (violet)
- Physics: AABB circle-rect collision, angle reflection based on paddle hit position
- Combo system: rapid hits increase multiplier up to 5×
- Levels progress with more rows, faster ball, smaller paddle
- **No collectible power-ups** — the "multiplier" and "explosive" are brick types, not drops

**Component (`src/features/brick-blast/brick-blast.tsx`):**
- Canvas rendering
- Mouse/touch paddle control
- Particle explosions on brick break
- Power-up visual effects
- Lives display
- Level progression
- Fullscreen support

**Tests:** `logic.test.ts` (physics, collision, power-ups)

#### Score Validation
- `maxScore: 50000`

---

### Apex Racing

**Path:** `/games/racing`  
**Config Key:** `racing`  
**Score:** Best lap time in ms (lower = better)  
**Completion Time:** Yes (lap time)  
**Difficulty:** No  
**Duration:** 3 laps

#### How It Works

**Logic (`src/features/racing/logic.ts`):**
- Three.js 3D racing
- Circuit track with curves, straights
- 4 cars: Player + 3 AI opponents
- Physics: Arcade-style (drift, boost)
- Controls: Arrow keys / WASD
  - ↑/W = accelerate
  - ↓/S = brake/reverse
  - ←/A = steer left
  - →/D = steer right
  - Space = boost (limited)
- AI: Waypoint following with variance
- Lap timing with sector splits
- Best lap recorded

**Component (`src/features/racing/racing-game.tsx`):**
- Three.js scene: track, cars, skybox, particles
- `format.ts` for time formatting (mm:ss.mmm)
- Mini-map / position indicator
- Lap counter
- Boost meter
- Fullscreen with pseudo-fullscreen

**Leaderboard Ranking**
- **Primary:** `completion_time ASC` (best lap, lower better)
- No difficulty splits

#### Score Validation
- `maxScore: 300000` (5 minutes max lap)
- `requiresCompletionTime: true`
- `minCompletionTime: 15000` (15 seconds minimum)
- `maxCompletionTime: 300000`

---

### Tank Fight

**Path:** `/games/tank-fight`  
**Config Key:** `tank-fight`  
**Score:** Enemies destroyed × points (higher = better)  
**Difficulty:** No  
**Duration:** Survival waves (until all lives lost)

#### How It Works

**Logic (`src/features/tank-fight/logic.ts`):**
- Top-down arcade shooter
- Player tank: WASD move, mouse aim, click/Space shoot
- Enemy tanks spawn in waves (up to 20 waves)
- **No distinct enemy types** — enemies scale uniformly per wave:
  - Wave 1: 3 enemies, speed 80, fire rate 2000ms, health 1
  - Per wave: +1 enemy (capped at 15), +5 speed (capped at 200), -50ms fire rate (min 500), +1 health every 3 waves (max 4)
- **No power-ups** — pure skill-based survival
- Score: 100 pts per kill + 500 wave bonus + 100 survival bonus per wave
- 3 lives, respawn in center on death
- Tank-tank collision pushes apart

**Component (`src/features/tank-fight/tank-fight-game.tsx`):**
- Canvas 2D rendering
- Smooth tank rotation/turret aiming
- Particle explosions
- Wave indicator
- Power-up pickup effects
- Mobile: virtual joystick + fire button
- Fullscreen support

**Tests:** `logic.test.ts` (movement, shooting, waves, collisions)

#### Score Validation
- `maxScore: 100000`

---

### Tone Drop

**Path:** `/games/tone-drop`  
**Config Key:** `tone-drop`  
**Score:** Normalized average accuracy 0-100 (higher = better)  
**Difficulty:** **Yes** (easy/medium/hard = BPM)  
**Mode:** **Yes** (standard 60s / quick 30s)  
**Duration:** Configurable

#### How It Works — Detailed

**Concept:** 6-lane rhythm game (like Guitar Hero / Taiko / Osu!mania). Notes fall from top to a hit line. Player presses corresponding key when note reaches line.

#### Constants (`src/features/tone-drop/constants.ts`)

```typescript
LANE_COUNT = 6                    // 6 lanes (keys X C V B N M)
HIT_WINDOW_MS = 500               // ±500ms hit window
MAX_NOTE_SCORE = 100              // Per-note max score
DEFAULT_DURATION_MS = 60_000      // Standard mode: 60 seconds
QUICK_DURATION_MS = 30_000        // Quick mode: 30 seconds
LEAD_IN_BEATS = 12                // Visual lead-in (12 beats before first note)
HIT_LINE_PCT = 88                 // Hit line at 88% from top
NOTE_START_PCT = 5                // Notes start at 5% from top

DIFFICULTY_BPM = {
  easy: 60,      // 1 beat/second, slow notes
  medium: 90,    // 1.5 beats/second
  hard: 120,     // 2 beats/second, fast notes
}

NOTE_FREQUENCIES = [              // Solfege: Do Re Mi Fa Sol La
  261.63, 293.66, 329.63, 349.23, 392.00, 440.00
]

LANE_KEYS = ['x', 'c', 'v', 'b', 'n', 'm']
LANE_SOLFEGE = ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La']
```

#### Note Schedule Generation (`logic.ts`)

```typescript
generateNoteSchedule({ bpm, durationMs }):
  interval = 60000 / bpm                          // Beat interval in ms
  leadInMs = LEAD_IN_BEATS * interval             // ~8s at 90 BPM
  count = floor((durationMs - leadInMs) / interval)
  
  For k = 0 to count-1:
    lane = random(0-5)
    targetTimeMs = leadInMs + k * interval        // Exactly on beat
    notes.push({ lane, targetTimeMs })
```

**Key Properties:**
- Notes spawn exactly on beat intervals
- First note appears after lead-in (visual approach time)
- Total notes = floor((duration - leadIn) / interval)
- Every note lands strictly before game end

#### Scoring System

```typescript
// Per-note score: 100 * (1 - |error| / 500), clamped [0, 100]
calculateNoteScore(errorMs):
  absError = |errorMs|
  if absError >= 500: return 0
  return round(100 * (1 - absError / 500))

// Final score: Average of all note scores (including misses = 0)
calculateFinalScore(noteScores, totalNotes):
  if totalNotes === 0: return 0
  sum = sum(noteScores)        // Only hit notes have scores > 0
  return round(sum / totalNotes)  // Missed notes count as 0
```

**Example:**
- 100 notes total
- 80 hit, 20 missed
- Hit scores average: 85
- Final = round((80×85 + 20×0) / 100) = **68**

#### Hit Judgment

```typescript
judgeNote(playerTimeMs, noteTargetTimeMs):
  errorMs = playerTimeMs - noteTargetTimeMs
  absError = |errorMs|
  
  if absError > 500: return { hit: false, score: 0, errorMs }
  
  // At boundary (500ms) = hit but 0 points
  return {
    hit: true,
    score: calculateNoteScore(errorMs),
    errorMs
  }
```

#### Input Handling

- **Keyboard:** X C V B N M (lane 0-5)
- **Touch:** Tap lane area (6 equal-width columns)
- **Visual Feedback:** Lane flash green (hit) / red (miss)
- **Audio:** Plays corresponding solfege note on hit

#### Game Loop (React Component)

```typescript
// Animation frame loop
animate():
  now = performance.now()
  elapsed = pausedTime + (now - startTime)
  clampedElapsed = min(elapsed, durationMs)
  
  // Update notes: mark misses
  updatedNotes = markMisses(notesRef.current, clampedElapsed)
  
  // Calculate live score/accuracy
  hitNotes = updatedNotes.filter(n => n.hit)
  missedNotes = updatedNotes.filter(n => n.missed)
  currentScore = calculateFinalScore(hitScores, totalNotes)
  accuracy = round(hits / (hits + misses) * 100)
  
  // Check game over
  if clampedElapsed >= durationMs: endGame()
  
  requestAnimationFrame(animate)
```

#### Miss Detection

```typescript
markMisses(notes, now):
  return notes.map(note => {
    if (note.hit || note.missed) return note
    missed = note.targetTimeMs + HIT_WINDOW_MS < now
    if (note.missed === missed) return note
    return { ...note, missed }
  })
```

- A note is **missed** when `now > targetTime + 500ms` (hit window passed)
- Missed notes break combo
- Visual: note turns red, continues falling briefly

#### Difficulty & Modes

| Difficulty | BPM | Beat Interval | Notes/Min (Standard) | Notes/Min (Quick) |
|------------|-----|---------------|----------------------|-------------------|
| Easy | 60 | 1000ms | ~52 | ~22 |
| Medium | 90 | 667ms | ~78 | ~35 |
| Hard | 120 | 500ms | ~108 | ~50 |

**Mode Duration:**
- Standard: 60 seconds
- Quick: 30 seconds

#### Leaderboard

- **Primary:** `score DESC` (higher = better)
- **Difficulty splits:** Yes (separate boards per easy/medium/hard)
- **Mode splits:** Yes (filtered by `play_duration_ms`)

#### Score Validation (`score-rules.ts`)

```typescript
'tone-drop': {
  maxScore: 100,
  requiresDifficulty: true,
  minCompletionTime: 1000,
  maxCompletionTime: 60000,
  description: 'Normalized average accuracy 0-100',
}
```

#### Component Features (`tone-drop-game.tsx`)

- **Idle Screen:** Difficulty + Mode selectors, personal best, key hints
- **Playing Screen:**
  - 6-lane vertical layout (flex columns)
  - Real-time HUD: Score, Accuracy, Combo, Max Combo, Missed, Time
  - Progress bar
  - Lane flash on hit/miss
  - Falling note animation (percentage-based positioning)
- **Fullscreen:** True fullscreen + pseudo-fullscreen fallback
- **Pause/Resume:** Space or pause button
- **Game Over Overlay:** Final stats, new PB celebration, Play Again / Menu
- **Sound Integration:** Plays solfege note per lane on hit

#### Personal Best Logic

```typescript
// Higher score = better (lowerIsBetter = false)
isNewPb = finalScore > (currentPb ?? 0)
```

---

### Heist Rush

**Path:** `/games/heist-rush` — Five-stage bank heist (math lock, wire connect, memory code, gold rush, getaway).
Ranked by total time including penalties (lower is better).

### Sky Brawl

**Path:** `/games/sky-brawl` — 2D aerial dogfight against endless waves. WASD/arrows to fly, Space to shoot. Higher score is better.

### Chase Thief

**Path:** `/games/chase-thief` — 60-second grid chase; each catch scores one point.

### Emergency Landing

**Path:** `/games/emergency-landing` — One 3D final approach; centerline accuracy (70) plus flare bonus (30).

### Stunt Plane Challenge

**Path:** `/games/stunt-plane` — Timed 90 s 3D course of rings and stunts; ranked by score or by finish time.

---

## API Reference

### Authentication

| Method | Endpoint | Auth | Body | Response |
|--------|----------|------|------|----------|
| POST | `/api/auth/register` | ❌ | `{ playerId, password, confirmPassword }` | `{ player, session }` |
| POST | `/api/auth/login` | ❌ | `{ playerId, password }` | `{ player, session }` |
| POST | `/api/auth/logout` | ✅ | — | `{ success: true }` |
| GET | `/api/auth/me` | ✅ | — | `{ player }` |

### Scores

| Method | Endpoint | Auth | Query/Body | Response |
|--------|----------|------|------------|----------|
| POST | `/api/scores` | ✅ | `{ gameKey, score, durationMs, sessionToken, completionTime?, difficulty? }` | `201 { data: { scoreId, isNewPersonalBest, previousBest, submittedScore } }` |
| GET | `/api/scores/history` | ✅ | `?game=, &limit=, &offset=` | `{ scores[], total }` |
| GET | `/api/scores/personal-best` | ✅ | `?game=, &difficulty=` | `{ bests[] }` or `{ best }` |

`durationMs` and `sessionToken` are required.

| Status | Code | Meaning |
|--------|------|---------|
| 400 | `VALIDATION_ERROR` | Missing or malformed field |
| 401 | `UNAUTHORIZED` | Not logged in |
| 409 | `SESSION_ALREADY_USED` | Token was already consumed |
| 422 | `INVALID_GAME_SESSION` | Unknown token, or another player's / game's |
| 422 | `SESSION_EXPIRED` | Older than 12 hours |
| 422 | `SCORE_REJECTED` | Implausible score, duration or timing |
| 429 / 503 | `RATE_LIMITED` / `RATE_LIMIT_UNAVAILABLE` | See Rate Limiting |

### Leaderboards

| Method | Endpoint | Auth | Query | Response |
|--------|----------|------|-------|----------|
| GET | `/api/leaderboard/[game]` | ❌ | `?difficulty=, &page=, &pageSize=, &mode=` | `{ entries[], total }` |
| GET | `/api/leaderboard/[game]/me` | ✅ | `?difficulty=, &mode=` | `{ rank, score, ... }` |

### Players

| Method | Endpoint | Auth | Body | Response |
|--------|----------|------|------|----------|
| GET | `/api/players/me` | ✅ | — | `{ player }` |
| PATCH | `/api/players/me` | ✅ | `{ playerId? }` | `{ player }` |
| GET | `/api/players/me/statistics` | ✅ | — | `{ stats }` |

### Game Sessions (Anti-Cheat)

| Method | Endpoint | Auth | Body | Response |
|--------|----------|------|------|----------|
| POST | `/api/games/[game]/session` | ✅ | — | `{ sessionToken, expiresAt }` |

---

## Database Schema

### Tables

#### `players`
```sql
id              UUID PK
player_id       VARCHAR(20) UNIQUE (case-insensitive via lower index)
password_hash   TEXT
created_at      TIMESTAMPTZ
updated_at      TIMESTAMPTZ
player_id_lower VARCHAR(20) GENERATED ALWAYS AS (LOWER(player_id)) STORED
```

#### `games`
```sql
id              UUID PK
game_key        VARCHAR(50) UNIQUE  -- 'snake', '2048', 'tone-drop', etc.
name            VARCHAR(100)
description     TEXT
is_active       BOOLEAN DEFAULT TRUE
lower_is_better BOOLEAN DEFAULT FALSE  -- true for memory, reaction, racing
has_difficulty  BOOLEAN DEFAULT FALSE  -- true for memory, tone-drop
created_at      TIMESTAMPTZ
```

#### `game_scores`
```sql
id              UUID PK
player_id       UUID FK → players(id) CASCADE
game_id         UUID FK → games(id) CASCADE
score           INTEGER NOT NULL
completion_time INTEGER                -- ms, for timed games
difficulty      VARCHAR(10)            -- 'easy'|'medium'|'hard'
play_duration_ms BIGINT                -- 30000 or 60000 for mode
session_id      VARCHAR(64)            -- anti-cheat session token
created_at      TIMESTAMPTZ
```

**Indexes:**
- `(game_id, score DESC, created_at ASC)` — score-primary leaderboards
- `(game_id, difficulty, score DESC, created_at ASC)` — difficulty splits
- `(game_id, completion_time ASC, score DESC) WHERE completion_time IS NOT NULL` — time-primary
- `(game_id, difficulty, completion_time ASC, score DESC) WHERE completion_time IS NOT NULL`

#### `player_stats`
```sql
id                  UUID PK
player_id           UUID UNIQUE FK → players(id) CASCADE
total_games_played  INTEGER DEFAULT 0
total_play_time     BIGINT DEFAULT 0    -- milliseconds
updated_at          TIMESTAMPTZ
```

#### `game_sessions`
```sql
id              UUID PK
player_id       UUID FK → players(id) CASCADE
game_id         UUID FK → games(id) CASCADE
session_token   VARCHAR(64) UNIQUE
started_at      TIMESTAMPTZ
expires_at      TIMESTAMPTZ
completed       BOOLEAN DEFAULT FALSE
created_at      TIMESTAMPTZ
```

### Views

#### `safe_players`
```sql
SELECT id, player_id, created_at, updated_at FROM players;
-- Excludes password_hash
```

### Functions

| Function | Purpose |
|----------|---------|
| `get_leaderboard(..., p_rank_by)` | Paginated leaderboard |
| `get_player_rank(..., p_rank_by)` | Single player's rank |
| `submit_game_score(...)` | Atomic, single-use score submission |
| `consume_rate_limit(p_key, p_max, p_window_ms)` | Shared rate limiter |
| `increment_player_stats(p_player_id, p_games_delta, p_play_time_delta)` | Stats update |
| `update_updated_at_column()` | Trigger function for updated_at |

**Security model:** every function above except the trigger is `SECURITY DEFINER` with
`search_path = public, pg_temp`, and `EXECUTE` is granted to `service_role` only. Supabase grants
new functions to `anon` and `authenticated` by default, so **every new function must revoke
`EXECUTE` from `PUBLIC, anon, authenticated`**.

----------|---------|
| `get_leaderboard(p_game_key, p_difficulty, p_mode, p_limit, p_offset)` | Paginated leaderboard |
| `get_player_rank(p_game_key, p_player_handle, p_difficulty, p_mode)` | Single player's rank |
| `increment_player_stats(p_player_id, p_games_delta, p_play_time_delta)` | Atomic stats update |
| `update_updated_at_column()` | Trigger function for updated_at |

---

## Adding New Games

The platform is designed for **extensibility**. Adding a game requires touching **5 files + 1 SQL row**.

### Complete Checklist

#### Step 0: Plan Scoring & Ranking

| Question | Your Game |
|----------|-----------|
| What is "score"? | |
| Has completion_time? | |
| Has difficulty levels? | |
| Lower is better? | |
| Plausible bounds? | |

#### Step 1: Pure Logic (`src/features/<game>/logic.ts`)

```typescript
// Export pure functions, no React
export function createInitialState(): GameState
export function tick(state: GameState, dt: number): GameState
export function move(state: GameState, direction: Direction): GameState
export function hasValidMoves(state: GameState): boolean
// ... constants, types
```

#### Step 2: UI Component (`src/features/<game>/<game>-game.tsx`)

```tsx
'use client'
import { useAuth } from '@/features/auth/use-auth'
import { useScoreSubmit } from '@/features/auth/use-score-submit'
// ... game logic imports

export function <Game>Game() {
  const { player } = useAuth()
  const { startRun, submitScore } = useScoreSubmit()
  // call startRun('<game>') on every new run; submitScore() needs durationMs
  // ... state, input handling, rendering
}
```

#### Step 3: Page (`src/app/games/<game>/page.tsx`)

```tsx
import type { Metadata } from 'next'
import { <Game>Game } from '@/features/<game>/<game>-game'

export const metadata: Metadata = {
  title: '<Game>',
  description: '...'
}

export default function <Game>Page() {
  return <<Game>Game />
}
```

#### Step 4: Register in `src/config/games.ts`

```typescript
{
  key: '<game>',
  name: '<Display Name>',
  description: '...',
  icon: '🎮',
  color: '#hex',
  gradient: 'from-... to-...',
  path: '/games/<game>',
  scoreLabel: 'Score',      // or 'Time', 'Distance', etc.
  scoreUnit: 'pts',         // or 'ms', 's', 'm'
  lowerIsBetter: false,     // true if lower score wins
  hasDifficulty: false,     // true if difficulty levels
  hasMode?: boolean,        // optional: quick/standard modes
  modes?: readonly string[], // ['quick', 'standard']
}
```

#### Step 5: Score Rules (`src/lib/validation/score-rules.ts`)

```typescript
'<game>': {
  maxScore: 10000,
  minDurationPerPoint: 100,
  requiresCompletionTime: false,
  requiresDifficulty: false,
  minCompletionTime: 1000,
  maxCompletionTime: 3600000,
  description: '...',
},
```

#### Step 6: SQL Migration (`supabase/migrations/000X_add_<game>.sql`)

```sql
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('<game>', '<Game Name>', 'Description...', TRUE, FALSE, FALSE)
ON CONFLICT (game_key) DO NOTHING;
```

#### Step 7: Test End-to-End

```bash
npm run dev
# 1. Register/login
# 2. Play → verify score saves, "new personal best"
# 3. Leaderboard → verify ranking order
# 4. npm test → logic tests pass
# 5. npm run build → compiles clean
```

---

## Deployment

### Vercel (Recommended)

1. Push to GitHub
2. Import in Vercel
3. Add environment variables:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SESSION_SECRET` (generate: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`)
   - `NEXT_PUBLIC_APP_URL` (production URL)
4. Run migrations on production Supabase (including `0014`, **before** this code is deployed)
5. Deploy

### Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Secret service key (server-only) |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Same as above (client-safe) |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Publishable key (RLS enforced) |
| `SESSION_SECRET` | Yes | JWT signing secret (32+ bytes base64) |
| `NEXT_PUBLIC_APP_URL` | Yes | App URL for CORS/redirects |

---

## Testing

```bash
npm test                 # logic tests (tests/run-tests.mjs)
npm run test:security    # next build + end-to-end security tests
```

`test:security` starts a throwaway Postgres with Supabase-like roles, applies every migration,
and runs two app instances against it. It never touches your real project. It needs PostgreSQL
server binaries (`PG_BIN`, default `/usr/lib/postgresql/16/bin`), `psql`, and
[PostgREST](https://github.com/PostgREST/postgrest/releases) (`POSTGREST_BIN`). Linux or WSL.

---

## Summary

The MiniGames Platform is a **production-ready**, **extensible** mini-games platform with:

- ✅ 15 games (classic + original)
- ✅ Secure authentication & sessions
- ✅ Server-side score validation & anti-cheat
- ✅ Flexible leaderboard system (4 ranking modes)
- ✅ Procedural sound system (zero assets)
- ✅ Responsive dark UI with fullscreen
- ✅ Clean architecture (logic/UI separation)
- ✅ Central game registry (single source of truth)
- ✅ Comprehensive documentation

**Adding a new game takes ~30 minutes** following the checklist. The platform handles auth, profiles, leaderboards, score storage, validation, and sound automatically.

---

*Generated from codebase analysis on 2026-11-29*