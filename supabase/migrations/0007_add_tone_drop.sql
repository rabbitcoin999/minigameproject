-- Migration 0007: add Tone Drop (6-lane rhythm game). Score = normalized average (0-100), higher is better, has difficulty.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('tone-drop', 'Tone Drop', '6-lane rhythm game — tap notes in time with the beat!', TRUE, FALSE, TRUE)
ON CONFLICT (game_key) DO NOTHING;