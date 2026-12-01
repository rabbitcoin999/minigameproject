-- Migration 0008: add Heist Rush (story-based bank heist with 5 stages). Score = completion_time (ms), lower is better, no difficulty.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('heist-rush', 'Heist Rush', 'Story-based bank heist — complete 5 mini-game stages as fast as you can!', TRUE, TRUE, FALSE)
ON CONFLICT (game_key) DO NOTHING;