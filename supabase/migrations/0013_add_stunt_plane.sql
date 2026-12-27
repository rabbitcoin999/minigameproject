-- Migration 0013: add Stunt Plane Challenge (3D stunt flying — fly through rings, perform stunts, build combos). Higher is better.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('stunt-plane', 'Stunt Plane Challenge', 'Fly through rings, perform barrel rolls, loops and dives — rack up combo points in this 3D stunt flying challenge!', TRUE, FALSE, FALSE)
ON CONFLICT (game_key) DO NOTHING;

-- ------------------------------------------------------------
-- Leaderboard ranking modes: stunt-plane records both a score and a
-- course completion time, so players can rank by either metric.
-- p_rank_by: 'score' (default, higher score first) or 'time'
-- (fastest completion_time first — only meaningful for games that
-- record completion_time, e.g. stunt-plane).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_leaderboard(
  p_game_key VARCHAR,
  p_difficulty VARCHAR DEFAULT NULL,
  p_mode VARCHAR DEFAULT NULL,
  p_limit INTEGER DEFAULT 100,
  p_offset INTEGER DEFAULT 0,
  p_rank_by VARCHAR DEFAULT 'score'
)
RETURNS TABLE (
  rank BIGINT,
  player_handle VARCHAR,
  score INTEGER,
  completion_time INTEGER,
  difficulty VARCHAR,
  achieved_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH filtered AS (
    SELECT
      gs.player_id,
      gs.score,
      gs.completion_time,
      gs.difficulty,
      gs.created_at,
      gs.play_duration_ms,
      -- games where completion_time is the true metric: every valid attempt has it
      (g.game_key = 'memory' OR g.game_key = 'heist-rush') AS time_primary
    FROM game_scores gs
    JOIN games g ON g.id = gs.game_id
    WHERE g.game_key = p_game_key
      AND (p_difficulty IS NULL OR gs.difficulty = p_difficulty)
      AND (p_mode IS NULL OR gs.play_duration_ms = CASE
        WHEN p_mode = 'quick' THEN 30000
        WHEN p_mode = 'standard' THEN 60000
        ELSE NULL END)
      AND (g.lower_is_better OR gs.completion_time IS NOT NULL OR g.game_key <> 'memory')
  ),
  ranked AS (
    SELECT
      f.*,
      ROW_NUMBER() OVER (
        PARTITION BY f.player_id
        ORDER BY
          -- rank-by-time (opt-in): fastest completion first, higher score breaks ties
          CASE WHEN p_rank_by = 'time' THEN f.completion_time END ASC NULLS LAST,
          CASE WHEN p_rank_by = 'time' THEN f.score END DESC NULLS LAST,
          -- time-primary games (memory/heist-rush): fastest time first, fewer moves breaks ties
          CASE WHEN p_rank_by <> 'time' AND f.time_primary THEN f.completion_time END ASC NULLS LAST,
          CASE WHEN p_rank_by <> 'time' AND f.time_primary THEN f.score END ASC NULLS LAST,
          -- score-primary games: higher (or lower) score first
          CASE WHEN p_rank_by <> 'time' AND NOT f.time_primary AND g.lower_is_better THEN f.score END ASC NULLS LAST,
          CASE WHEN p_rank_by <> 'time' AND NOT f.time_primary AND NOT g.lower_is_better THEN f.score END DESC NULLS LAST,
          f.completion_time ASC NULLS LAST,
          f.created_at ASC
      ) AS player_rank_internal
    FROM filtered f
    JOIN games g ON g.game_key = p_game_key
  )
  SELECT
    ROW_NUMBER() OVER (
      ORDER BY
        CASE WHEN p_rank_by = 'time' THEN g2.completion_time END ASC NULLS LAST,
        CASE WHEN p_rank_by = 'time' THEN g2.score END DESC NULLS LAST,
        CASE WHEN p_rank_by <> 'time' AND g2.time_primary THEN g2.completion_time END ASC NULLS LAST,
        CASE WHEN p_rank_by <> 'time' AND g2.time_primary THEN g2.score END ASC NULLS LAST,
        CASE WHEN p_rank_by <> 'time' AND NOT g2.time_primary AND lg.lower_is_better THEN g2.score END ASC NULLS LAST,
        CASE WHEN p_rank_by <> 'time' AND NOT g2.time_primary AND NOT lg.lower_is_better THEN g2.score END DESC NULLS LAST,
        g2.completion_time ASC NULLS LAST,
        g2.created_at ASC
    ) AS rank,
    p.player_id AS player_handle,
    g2.score,
    g2.completion_time,
    g2.difficulty,
    g2.created_at AS achieved_at
  FROM ranked g2
  JOIN games lg ON lg.game_key = p_game_key
  JOIN players p ON p.id = g2.player_id
  WHERE g2.player_rank_internal = 1
  ORDER BY rank
  LIMIT p_limit
  OFFSET p_offset;
$$;

-- ------------------------------------------------------------
-- Get a player's rank in a specific leaderboard (with ranking mode)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_player_rank(
  p_game_key VARCHAR,
  p_player_handle VARCHAR,
  p_difficulty VARCHAR DEFAULT NULL,
  p_mode VARCHAR DEFAULT NULL,
  p_rank_by VARCHAR DEFAULT 'score'
)
RETURNS TABLE (
  rank BIGINT,
  score INTEGER,
  completion_time INTEGER,
  difficulty VARCHAR,
  achieved_at TIMESTAMPTZ,
  total_players BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH leaderboard AS (
    SELECT * FROM get_leaderboard(p_game_key, p_difficulty, p_mode, 1000000, 0, p_rank_by)
  )
  SELECT
    lb.rank,
    lb.score,
    lb.completion_time,
    lb.difficulty,
    lb.achieved_at,
    (SELECT COUNT(*) FROM leaderboard) AS total_players
  FROM leaderboard lb
  WHERE lb.player_handle = p_player_handle;
$$;
