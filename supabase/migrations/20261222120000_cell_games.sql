-- Register the games added since hyperbolic chess. games.variant has a foreign
-- key to game_types, so create-game fails for any game missing from this table.
insert into game_types (id, name, board_family) values
  ('hypergo', 'Hyperbolic Go', 'hyperbolic-46'),
  ('pentachess', 'Pentagonal Chess', 'hyperbolic-54'),
  ('hextorus', 'Hex Torus Chess', 'hex-torus'),
  ('hextorusgo', 'Hex Torus Go', 'hex-torus'),
  ('hexgo', 'Hexagonal Go', 'hex-glinski'),
  ('hatgo', 'Monotile Go', 'hat')
on conflict (id) do nothing;
