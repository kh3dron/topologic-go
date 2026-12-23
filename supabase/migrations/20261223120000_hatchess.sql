insert into game_types (id, name, board_family) values
  ('hatchess', 'Monotile Chess', 'hat')
on conflict (id) do nothing;
