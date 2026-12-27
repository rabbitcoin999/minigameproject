-- ============================================================
-- Migration 0012: Daily goals
-- (Already applied to the DB as "0010_add_daily_goals.sql" before the
--  numbering conflict with 0010_add_chase_thief.sql was noticed — the
--  CREATE TABLE IF NOT EXISTS / IF NOT EXISTS statements are idempotent.)
-- ============================================================

CREATE TABLE IF NOT EXISTS daily_goals (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id     UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  goal_date     DATE NOT NULL DEFAULT CURRENT_DATE,
  game_id       UUID NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  metric_type   VARCHAR(20) NOT NULL DEFAULT 'score',
  target_score  INTEGER NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at  TIMESTAMPTZ,
  CONSTRAINT daily_goals_metric_check CHECK (metric_type IN ('score', 'completion_time')),
  CONSTRAINT daily_goals_target_check CHECK (target_score > 0),
  CONSTRAINT daily_goals_unique UNIQUE (player_id, goal_date, game_id)
);

CREATE INDEX IF NOT EXISTS idx_daily_goals_player_date
  ON daily_goals (player_id, goal_date);

ALTER TABLE daily_goals ENABLE ROW LEVEL SECURITY;
