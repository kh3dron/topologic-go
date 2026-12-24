insert into game_types (id, name, board_family) values
  ('five', 'Five in a Row', 'square-grid')
on conflict (id) do nothing;
