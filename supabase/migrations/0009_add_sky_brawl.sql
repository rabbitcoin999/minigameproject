-- Migration 0009: add Sky Brawl (2D aerial dogfight). Score = points, higher is better.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('sky-brawl', 'Sky Brawl', '2D aerial dogfight — shoot, slash and parry your way through endless waves of sky raiders!', TRUE, FALSE, FALSE)
ON CONFLICT (game_key) DO NOTHING;
