-- Migration 0011: add Emergency Landing (3D final approach — one landing per run, scored by centerline accuracy + flare bonus). Higher is better.
INSERT INTO games (game_key, name, description, is_active, lower_is_better, has_difficulty) VALUES
  ('emergency-landing', 'Emergency Landing', 'Fly the final approach through gusting crosswinds and touch down on the runway centerline — one landing is all you get!', TRUE, FALSE, FALSE)
ON CONFLICT (game_key) DO NOTHING;
