-- Festa: quem está com o celular tocando abre uma sala, e qualquer pessoa com o link
-- (sem conta) escolhe as próximas músicas. Uma sala por pessoa.
CREATE TABLE party_rooms (
  id TEXT PRIMARY KEY,            -- código curto que vai no link
  user_id TEXT NOT NULL UNIQUE,   -- quem toca (os pedidos entram na fila dessa conta)
  name TEXT NOT NULL,
  open INTEGER NOT NULL DEFAULT 1, -- aceitando pedidos
  now_playing TEXT,               -- JSON: o que está tocando agora
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL        -- último sinal do celular que toca
);

-- O que os convidados escolheram. Uma música que ainda não está pronta vira um pedido
-- normal na fila de downloads (import_id) da conta de quem toca.
CREATE TABLE party_picks (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL,
  guest TEXT NOT NULL,            -- chave aleatória do aparelho do convidado
  guest_name TEXT NOT NULL,
  deezer_id TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT NOT NULL,
  cover TEXT,
  duration INTEGER NOT NULL,
  import_id TEXT,
  song_id TEXT,
  -- waiting (chegando) | queued (na fila do player) | playing | played | removed
  state TEXT NOT NULL DEFAULT 'waiting',
  created_at INTEGER NOT NULL
);
CREATE INDEX party_picks_room ON party_picks(room_id, created_at);
CREATE INDEX party_picks_import ON party_picks(import_id);
