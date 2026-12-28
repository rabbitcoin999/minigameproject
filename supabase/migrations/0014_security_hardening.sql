-- ============================================================
-- Migration 0014: Security hardening
--   1. submit_game_score(): atomic, single-use score submission
--   2. Shared (multi-instance) rate limiting
--   3. Lock down function and view permissions
-- Idempotent and backward compatible: apply BEFORE deploying the
-- matching application code.
-- ============================================================

BEGIN;

-- ------------------------------------------------------------
-- 1. Atomic score submission
-- The API validates game rules and passes p_min_elapsed_ms: the minimum
-- time that must have passed, by the DATABASE clock, since the session
-- was issued. Any error rolls back the whole call.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION submit_game_score(
  p_player_id       UUID,
  p_game_id         UUID,
  p_session_token   TEXT,
  p_score           INTEGER,
  p_completion_time INTEGER,
  p_difficulty      TEXT,
  p_duration_ms     BIGINT,
  p_min_elapsed_ms  BIGINT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_session  game_sessions%ROWTYPE;
  v_game     games%ROWTYPE;
  v_timed    BOOLEAN;
  v_value    INTEGER;
  v_previous INTEGER;
  v_score_id UUID;
BEGIN
  -- Row lock: a concurrent call with the same token waits here, then sees completed = TRUE.
  SELECT * INTO v_session
  FROM game_sessions
  WHERE session_token = p_session_token
  FOR UPDATE;

  IF NOT FOUND
     OR v_session.player_id IS DISTINCT FROM p_player_id
     OR v_session.game_id IS DISTINCT FROM p_game_id THEN
    RETURN jsonb_build_object('status', 'invalid_session');
  END IF;
  IF v_session.completed THEN
    RETURN jsonb_build_object('status', 'session_used');
  END IF;
  IF v_session.expires_at <= clock_timestamp() THEN
    RETURN jsonb_build_object('status', 'session_expired');
  END IF;

  SELECT * INTO v_game FROM games WHERE id = p_game_id AND is_active;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status', 'game_unavailable');
  END IF;

  IF p_score IS NULL OR p_score < 0 OR p_score > 10000000
     OR p_duration_ms IS NULL OR p_duration_ms < 0 OR p_duration_ms > 86400000
     OR (p_completion_time IS NOT NULL AND (p_completion_time < 0 OR p_completion_time > 86400000))
     OR p_min_elapsed_ms IS NULL THEN
    RETURN jsonb_build_object('status', 'invalid_score');
  END IF;

  IF EXTRACT(EPOCH FROM (clock_timestamp() - v_session.started_at)) * 1000 < p_min_elapsed_ms THEN
    RETURN jsonb_build_object('status', 'too_fast');
  END IF;

  UPDATE game_sessions SET completed = TRUE WHERE id = v_session.id;

  -- Upserting the stats row also locks it, serialising one player's submissions
  -- so the personal-best comparison below cannot race.
  PERFORM increment_player_stats(p_player_id, 1, p_duration_ms);

  -- Personal best is derived from game_scores (same metric as the leaderboard).
  v_timed := v_game.game_key IN ('memory', 'heist-rush');
  v_value := CASE WHEN v_timed THEN p_completion_time ELSE p_score END;

  SELECT CASE
           WHEN v_timed THEN MIN(completion_time)
           WHEN v_game.lower_is_better THEN MIN(score)
           ELSE MAX(score)
         END
  INTO v_previous
  FROM game_scores
  WHERE player_id = p_player_id
    AND game_id = p_game_id
    AND (p_difficulty IS NULL OR difficulty = p_difficulty);

  INSERT INTO game_scores
    (player_id, game_id, score, completion_time, difficulty, play_duration_ms, session_id)
  VALUES
    (p_player_id, p_game_id, p_score, p_completion_time, p_difficulty, p_duration_ms, p_session_token)
  RETURNING id INTO v_score_id;

  RETURN jsonb_build_object(
    'status', 'ok',
    'score_id', v_score_id,
    'previous_best', v_previous,
    'is_new_personal_best', COALESCE(
      v_previous IS NULL
      OR CASE WHEN v_timed OR v_game.lower_is_better THEN v_value < v_previous
              ELSE v_value > v_previous END,
      FALSE)
  );
END;
$$;

-- Defence in depth: one score per session. Skipped (with a warning) if
-- historical data already contains replayed sessions.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM game_scores WHERE session_id IS NOT NULL
    GROUP BY session_id HAVING COUNT(*) > 1
  ) THEN
    RAISE WARNING 'Duplicate game_scores.session_id rows exist; unique index NOT created.';
  ELSE
    CREATE UNIQUE INDEX IF NOT EXISTS game_scores_session_id_unique
      ON game_scores (session_id) WHERE session_id IS NOT NULL;
  END IF;
END;
$$;

-- ------------------------------------------------------------
-- 2. Shared rate limiting (fixed window)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_limits_reset ON rate_limits (reset_at);
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE rate_limits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION consume_rate_limit(
  p_key       TEXT,
  p_max       INTEGER,
  p_window_ms INTEGER
)
RETURNS TABLE (allowed BOOLEAN, remaining INTEGER, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  v_count INTEGER;
  v_reset TIMESTAMPTZ;
BEGIN
  -- Occasional cleanup of expired windows.
  IF random() < 0.01 THEN
    DELETE FROM rate_limits
    WHERE key IN (
      SELECT key FROM rate_limits
      WHERE reset_at < clock_timestamp() - INTERVAL '1 minute'
      LIMIT 500 FOR UPDATE SKIP LOCKED
    );
  END IF;

  INSERT INTO rate_limits AS r (key, count, reset_at)
  VALUES (p_key, 1, clock_timestamp() + p_window_ms * INTERVAL '1 millisecond')
  ON CONFLICT (key) DO UPDATE SET
    count = CASE WHEN r.reset_at <= clock_timestamp() THEN 1
                 ELSE LEAST(r.count + 1, p_max + 1) END,
    reset_at = CASE WHEN r.reset_at <= clock_timestamp() THEN EXCLUDED.reset_at
                    ELSE r.reset_at END
  RETURNING r.count, r.reset_at INTO v_count, v_reset;

  RETURN QUERY SELECT v_count <= p_max, GREATEST(p_max - v_count, 0), v_reset;
END;
$$;

-- ------------------------------------------------------------
-- 3. Permissions
-- ------------------------------------------------------------
-- Every application function (all overloads): server-side role only, and a
-- search_path that puts pg_temp last so temp objects cannot shadow tables.
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('get_leaderboard', 'get_player_rank', 'increment_player_stats',
                        'submit_game_score', 'consume_rate_limit')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.signature);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.signature);
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', f.signature);
  END LOOP;
END;
$$;

-- safe_players is a simple (therefore writable) view owned by the table owner,
-- so it bypassed RLS on players for anyone holding the publishable key.
ALTER VIEW safe_players SET (security_invoker = true);
REVOKE ALL ON TABLE safe_players FROM PUBLIC, anon, authenticated;

COMMIT;
