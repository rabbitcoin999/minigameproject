-- Migration 0010: add Chase Thief (grid chase — catch the fleeing thief). Score = catches, higher is better.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('chase-thief', 'Chase Thief', 'You are the cop — chase the fleeing thief through the obstacles and catch them as many times as you can in 60 seconds!', TRUE, FALSE, FALSE)
ON CONFLICT (game_key) DO NOTHING;
