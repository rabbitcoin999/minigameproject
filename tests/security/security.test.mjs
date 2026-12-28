// End-to-end security tests against a real database. See harness.mjs.
import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { startStack, sql, jwt } from './harness.mjs'

let stack
let ip = 0
const nextIp = () => `10.0.${Math.floor(++ip / 250)}.${ip % 250}`

before(async () => { stack = await startStack() }, { timeout: 120_000 })
after(() => stack?.stop())

async function call(path, { method = 'GET', body, cookie, base = 0, from } = {}) {
  const res = await fetch(stack.bases[base] + path, {
    method,
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': from ?? nextIp(),
      ...(cookie ? { cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, headers: res.headers, ...json }
}

let players = 0
async function newPlayer() {
  const playerId = `tester_${++players}`
  const password = 'correct-horse-1'
  const res = await call('/api/auth/register', {
    method: 'POST',
    body: { playerId, password, confirmPassword: password },
  })
  assert.equal(res.status, 201, res.error)
  const cookie = res.headers.get('set-cookie').split(';')[0]
  return { playerId, password, cookie, id: res.data.player.id }
}

// Start a session and pretend it began `ageMs` ago (test-only shortcut).
async function session(player, game, ageMs = 0) {
  const res = await call(`/api/games/${game}/session`, { method: 'POST', cookie: player.cookie })
  assert.equal(res.status, 201, res.error)
  const token = res.data.sessionToken
  if (ageMs) sql(`UPDATE game_sessions SET started_at = now() - interval '${ageMs} milliseconds' WHERE session_token = '${token}'`)
  return token
}

const submit = (player, body, opts = {}) =>
  call('/api/scores', { method: 'POST', cookie: player?.cookie, body, ...opts })

const snake = (sessionToken, extra = {}) =>
  ({ gameKey: 'snake', score: 50, durationMs: 8000, sessionToken, ...extra })

const counts = (player) => sql(`
  SELECT (SELECT count(*) FROM game_scores WHERE player_id = '${player.id}') || ',' ||
         (SELECT total_games_played FROM player_stats WHERE player_id = '${player.id}')`)

describe('game session security', () => {
  let alice, bob
  before(async () => { alice = await newPlayer(); bob = await newPlayer() })

  test('missing session token is rejected', async () => {
    const res = await submit(alice, snake(undefined))
    assert.equal(res.status, 400)
    assert.equal(res.code, 'VALIDATION_ERROR')
  })
  test('invalid session token is rejected', async () => {
    const res = await submit(alice, snake('f'.repeat(48)))
    assert.equal(res.code, 'INVALID_GAME_SESSION')
  })
  test('expired session is rejected', async () => {
    const token = await session(alice, 'snake', 8000)
    sql(`UPDATE game_sessions SET expires_at = now() - interval '1 second' WHERE session_token = '${token}'`)
    assert.equal((await submit(alice, snake(token))).code, 'SESSION_EXPIRED')
  })
  test("another player's session is rejected and stays usable by its owner", async () => {
    const token = await session(alice, 'snake', 8000)
    assert.equal((await submit(bob, snake(token))).code, 'INVALID_GAME_SESSION')
    assert.equal((await submit(alice, snake(token))).status, 201)
  })
  test('session for another game is rejected', async () => {
    const token = await session(alice, '2048', 8000)
    assert.equal((await submit(alice, snake(token))).code, 'INVALID_GAME_SESSION')
  })
  test('repeated submission is rejected', async () => {
    const token = await session(alice, 'snake', 8000)
    assert.equal((await submit(alice, snake(token))).status, 201)
    const before = counts(alice)
    const res = await submit(alice, snake(token))
    assert.equal(res.status, 409)
    assert.equal(res.code, 'SESSION_ALREADY_USED')
    assert.equal(counts(alice), before)
  })
  test('10 concurrent submissions of one token across 2 instances: exactly 1 wins', async () => {
    const player = await newPlayer()
    const token = await session(player, 'snake', 8000)
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => submit(player, snake(token), { base: i % 2 })))
    assert.equal(results.filter((r) => r.status === 201).length, 1)
    assert.equal(results.filter((r) => r.status === 409).length, 9)
    assert.equal(counts(player), '1,1')
  })
  test('concurrent different sessions: stats and personal best stay consistent', async () => {
    const player = await newPlayer()
    const tokens = []
    for (let i = 0; i < 8; i++) tokens.push(await session(player, 'snake', 8000))
    const results = await Promise.all(tokens.map((t, i) => submit(player, snake(t), { base: i % 2 })))
    assert.equal(results.filter((r) => r.status === 201).length, 8)
    assert.equal(results.filter((r) => r.data.isNewPersonalBest).length, 1)
    assert.equal(counts(player), '8,8')
  })
})

describe('score validation', () => {
  let player
  before(async () => { player = await newPlayer() })
  const attempt = async (extra, age = 60_000) =>
    submit(player, snake(await session(player, 'snake', age), extra))

  test('negative score', async () => assert.equal((await attempt({ score: -1 })).status, 400))
  test('unrealistic score', async () => assert.equal((await attempt({ score: 999_999 })).code, 'SCORE_REJECTED'))
  test('negative duration', async () => assert.equal((await attempt({ durationMs: -5 })).status, 400))
  test('missing duration', async () => assert.equal((await attempt({ durationMs: undefined })).status, 400))
  test('claimed duration longer than the session has existed', async () => {
    assert.equal((await attempt({ durationMs: 3_600_000 }, 0)).code, 'SCORE_REJECTED')
  })
  test('high score with a forged duration right after session start', async () => {
    assert.equal((await attempt({ score: 9000, durationMs: 900_000 }, 0)).code, 'SCORE_REJECTED')
  })
  test('fixed-length game submitted before it could have ended', async () => {
    const token = await session(player, 'chase-thief')
    const res = await submit(player, { gameKey: 'chase-thief', score: 10, durationMs: 60_000, sessionToken: token })
    assert.equal(res.code, 'SCORE_REJECTED')
  })
  test('unauthorized submission', async () => {
    assert.equal((await submit(null, snake('a'.repeat(48)))).status, 401)
    assert.equal((await submit({ cookie: 'mgp_session=forged' }, snake('a'.repeat(48)))).status, 401)
  })
})

describe('database security', () => {
  const rest = (role, path, init = {}) => fetch(stack.rest + path, {
    ...init,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt(role)}`, ...init.headers },
  })
  const zero = '00000000-0000-0000-0000-000000000000'
  const rpcs = {
    increment_player_stats: { p_player_id: zero, p_games_delta: 1, p_play_time_delta: 1 },
    submit_game_score: { p_player_id: zero, p_game_id: zero, p_session_token: 'x', p_score: 1,
      p_completion_time: null, p_difficulty: null, p_duration_ms: 1, p_min_elapsed_ms: 0 },
    consume_rate_limit: { p_key: 'x', p_max: 1, p_window_ms: 1000 },
    get_leaderboard: { p_game_key: 'snake', p_difficulty: null, p_mode: null, p_limit: 1, p_offset: 0, p_rank_by: 'score' },
    get_player_rank: { p_game_key: 'snake', p_player_handle: 'x', p_difficulty: null, p_mode: null, p_rank_by: 'score' },
  }
  for (const role of ['anon', 'authenticated']) {
    for (const [name, args] of Object.entries(rpcs)) {
      test(`${role} cannot execute ${name}`, async () => {
        const res = await rest(role, `/rpc/${name}`, { method: 'POST', body: JSON.stringify(args) })
        assert.ok([401, 403].includes(res.status), `got ${res.status}`)
      })
    }
    test(`${role} cannot read or modify players, stats or scores`, async () => {
      const player = await newPlayer()
      const del = await rest(role, `/safe_players?id=eq.${player.id}`, { method: 'DELETE' })
      assert.ok([401, 403].includes(del.status), `safe_players delete: ${del.status}`)
      await rest(role, `/player_stats?player_id=eq.${player.id}`,
        { method: 'PATCH', body: JSON.stringify({ total_games_played: 999 }) })
      const ins = await rest(role, '/game_scores',
        { method: 'POST', body: JSON.stringify({ player_id: player.id, game_id: zero, score: 1 }) })
      assert.ok(ins.status >= 400)
      assert.equal(counts(player), '0,0')
    })
  }
  test('a failure mid-transaction rolls everything back', async () => {
    const player = await newPlayer()
    const token = await session(player, 'snake', 8000)
    sql(`CREATE FUNCTION boom() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'boom'; END $$;
         CREATE TRIGGER boom BEFORE INSERT ON game_scores FOR EACH ROW EXECUTE FUNCTION boom()`)
    try {
      assert.equal((await submit(player, snake(token))).status, 500)
      assert.equal(counts(player), '0,0')
      assert.equal(sql(`SELECT completed FROM game_sessions WHERE session_token = '${token}'`), 'f')
    } finally {
      sql('DROP TRIGGER boom ON game_scores; DROP FUNCTION boom()')
    }
    assert.equal((await submit(player, snake(token))).status, 201)
  })
})

describe('rate limiting', () => {
  const badLogin = (base, from) =>
    call('/api/auth/login', { method: 'POST', base, from, body: { playerId: 'nobody', password: 'wrongpass1' } })

  test('limit is shared between server instances', async () => {
    for (let i = 0; i < 10; i++) assert.equal((await badLogin(i % 2, '203.0.113.9')).status, 401)
    for (const base of [0, 1]) {
      const res = await badLogin(base, '203.0.113.9')
      assert.equal(res.status, 429)
      assert.ok(Number(res.headers.get('retry-after')) > 0)
    }
    assert.equal((await badLogin(0, '203.0.113.10')).status, 401)
  })
  test('concurrent burst cannot exceed the limit', async () => {
    const res = await Promise.all(Array.from({ length: 30 }, (_, i) => badLogin(i % 2, '203.0.113.20')))
    assert.equal(res.filter((r) => r.status === 401).length, 10)
  })
  test('fails closed with 503 when the store is unavailable', async () => {
    const player = await newPlayer()
    sql('ALTER FUNCTION consume_rate_limit(text, integer, integer) RENAME TO consume_rate_limit_off')
    sql("NOTIFY pgrst, 'reload schema'")
    try {
      assert.equal((await badLogin(0)).status, 503)
      assert.equal((await submit(player, snake('a'.repeat(48)))).code, 'RATE_LIMIT_UNAVAILABLE')
      const res = await call('/api/games/snake/session', { method: 'POST', cookie: player.cookie })
      assert.equal(res.status, 503)
    } finally {
      sql('ALTER FUNCTION consume_rate_limit_off(text, integer, integer) RENAME TO consume_rate_limit')
      sql("NOTIFY pgrst, 'reload schema'")
      await new Promise((r) => setTimeout(r, 1500))
    }
  })
})

describe('regression', () => {
  // One legitimate run per registered game: [score, durationMs, extra fields]
  const runs = {
    snake: [120, 30_000], '2048': [1500, 60_000],
    memory: [10, 25_000, { completionTime: 25_000, difficulty: 'easy' }],
    reaction: [260, 15_000], 'whack-a-mole': [40, 30_000], runner: [400, 25_000],
    'brick-blast': [500, 60_000], racing: [70_000, 215_000], 'tank-fight': [800, 45_000],
    'tone-drop': [75, 60_000, { difficulty: 'medium' }],
    'heist-rush': [3000, 70_000, { completionTime: 70_000 }],
    'sky-brawl': [1500, 50_000], 'chase-thief': [15, 60_000],
    'emergency-landing': [85, 25_000], 'stunt-plane': [5000, 80_000, { completionTime: 80_000 }],
  }
  let player
  before(async () => { player = await newPlayer() })

  test('every registered game accepts a legitimate score and ranks it', async () => {
    assert.equal(sql('SELECT count(*) FROM games'), String(Object.keys(runs).length))
    for (const [gameKey, [score, durationMs, extra = {}]] of Object.entries(runs)) {
      const sessionToken = await session(player, gameKey, durationMs + 1000)
      const res = await submit(player, { gameKey, score, durationMs, sessionToken, ...extra })
      assert.equal(res.status, 201, `${gameKey}: ${res.error}`)
      assert.equal(res.data.isNewPersonalBest, true, gameKey)
      const q = extra.difficulty ? `?difficulty=${extra.difficulty}` : ''
      const board = await call(`/api/leaderboard/${gameKey}${q}`)
      assert.ok(board.data.entries.some((e) => e.playerId === player.playerId), `${gameKey} leaderboard`)
      const me = await call(`/api/leaderboard/${gameKey}/me${q}`, { cookie: player.cookie })
      assert.ok(me.data.rank >= 1, `${gameKey} rank`)
    }
  })
  test('time-based personal best compares time, not penalty score', async () => {
    const sessionToken = await session(player, 'heist-rush', 101_000)
    const res = await submit(player, { gameKey: 'heist-rush', score: 0, completionTime: 90_000, durationMs: 90_000, sessionToken })
    assert.equal(res.data.isNewPersonalBest, false)
    assert.equal(res.data.previousBest, 70_000)
  })
  test('login, me, PB, history, statistics and daily goals', async () => {
    const login = await call('/api/auth/login', { method: 'POST', body: { playerId: player.playerId, password: player.password } })
    assert.equal(login.status, 200)
    assert.match(login.headers.get('set-cookie'), /HttpOnly/i)
    assert.match(sql(`SELECT password_hash FROM players WHERE id = '${player.id}'`), /^\$2[aby]\$/)
    for (const path of ['/api/auth/me', '/api/scores/personal-best', '/api/scores/history',
      '/api/players/me', '/api/players/me/statistics', '/api/goals/daily']) {
      assert.equal((await call(path, { cookie: player.cookie })).status, 200, path)
    }
    assert.equal(counts(player), '16,16')
  })
  test('a time goal completes only when the time is at or under the target', async () => {
    const p = await newPlayer()
    sql(`INSERT INTO daily_goals (player_id, game_id, metric_type, target_score, goal_date)
         SELECT '${p.id}', id, 'completion_time', 30000, (now() at time zone 'utc')::date FROM games WHERE game_key = 'memory'`)
    const done = () => sql(`SELECT completed_at IS NOT NULL FROM daily_goals WHERE player_id = '${p.id}'`)
    const play = async (time) => {
      const sessionToken = await session(p, 'memory', time + 1000)
      await submit(p, { gameKey: 'memory', score: 10, completionTime: time, durationMs: time, difficulty: 'easy', sessionToken })
    }
    await play(40_000)
    assert.equal(done(), 'f')
    await play(20_000)
    assert.equal(done(), 't')
  })
})
