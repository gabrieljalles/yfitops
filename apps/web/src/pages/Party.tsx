import { useEffect, useRef, useState } from "react";
import qrcode from "qrcode-generator";
import type { PartyGuestView, PartyPick, TrackSearchHit } from "@yfitops/core";
import { Vinyl } from "../components/Cover";
import { Icon } from "../components/Icon";
import { api } from "../lib/api";
import { confirmDialog } from "../lib/dialog";
import { useStore } from "../lib/observable";
import { endParty, openParty, partyLink, partyStore, removePick, requeuePick, setPartyOpen } from "../lib/party";
import { formatTime } from "../lib/tracks";
import { attempt, toast } from "../lib/ui";

/** Situação de uma escolha, em poucas palavras (igual para quem toca e para os convidados). */
function pickStatus(p: PartyPick): { label: string; tone: "" | "on" | "err" | "muted" } {
  switch (p.state) {
    case "playing":
      return { label: "tocando agora", tone: "on" };
    case "queued":
      return { label: "na fila", tone: "" };
    case "played":
      return { label: "tocou", tone: "muted" };
    case "failed":
      return { label: "não deu", tone: "err" };
    case "removed":
      return { label: "tirada", tone: "muted" };
    default:
      return { label: p.progress !== undefined ? `chegando ${p.progress}%` : "chegando…", tone: "" };
  }
}

function PickRow({ p, onRemove, onRequeue }: { p: PartyPick; onRemove?: () => void; onRequeue?: () => void }) {
  const s = pickStatus(p);
  return (
    <li className={p.state === "playing" ? "active" : undefined}>
      <span className="track-main">
        {p.cover ? <img className="search-cover" src={p.cover} alt="" loading="lazy" /> : <span className="search-cover blank" />}
        <span className="track-text">
          <span className="track-title">{p.title}</span>
          <span className="track-sub">
            {p.artist} · {p.mine ? "você" : p.guestName}
          </span>
        </span>
      </span>
      <span className={`chip static party-state ${s.tone}`}>{s.label}</span>
      {onRemove && (
        <button className="icon-btn" title="Tirar da fila" onClick={onRemove}>
          <Icon name="close" size={18} />
        </button>
      )}
      {onRequeue && (
        <button className="chip" title="Tocar de novo, no fim da fila da festa" onClick={onRequeue}>
          <Icon name="queue" size={14} /> de novo
        </button>
      )}
    </li>
  );
}

/** As escolhas em ordem: tocando, na fila e chegando; depois as que já tocaram (as últimas). */
function PickLists({
  picks,
  guest,
  canRemove,
  onRemove,
  onRequeue,
}: {
  picks: PartyPick[];
  /** Convidado: das que não deram certo, só vê as próprias. */
  guest?: boolean;
  canRemove: (p: PartyPick) => boolean;
  onRemove: (p: PartyPick) => void;
  /** Quem toca: põe uma que já tocou no fim da fila de novo. */
  onRequeue?: (p: PartyPick) => void;
}) {
  const upcoming = picks.filter((p) => ["playing", "queued", "waiting"].includes(p.state) || (p.state === "failed" && (!guest || p.mine)));
  const order = { playing: 0, queued: 1, waiting: 2, failed: 3 } as Record<string, number>;
  upcoming.sort((a, b) => order[a.state] - order[b.state] || a.createdAt - b.createdAt);
  const played = picks.filter((p) => p.state === "played").slice(-8).reverse();
  return (
    <>
      <section>
        <h2>Fila da festa</h2>
        {upcoming.length ? (
          <ul className="tracks hits party-picks">
            {upcoming.map((p) => (
              <PickRow key={p.id} p={p} onRemove={canRemove(p) ? () => onRemove(p) : undefined} />
            ))}
          </ul>
        ) : (
          <p className="muted empty">Ninguém escolheu nada ainda.</p>
        )}
      </section>
      {played.length > 0 && (
        <section>
          <h2>Já tocaram</h2>
          <ul className="tracks hits party-picks">
            {played.map((p) => (
              <PickRow key={p.id} p={p} onRequeue={onRequeue && (() => onRequeue(p))} />
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

/** QR code do link (preto no branco, que qualquer câmera lê). */
function Qr({ text }: { text: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return <img className="party-qr" src={qr.createDataURL(8, 2)} alt="QR code da festa" />;
}

/** Festa, para quem toca (#/festa): abre a sala, mostra o QR code e acompanha a fila. */
export function PartyHostPage() {
  const { room, picks, loaded } = useStore(partyStore);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loaded) return <div className="page muted">Carregando…</div>;

  if (!room)
    return (
      <div className="page party">
        <h1>Festa</h1>
        <p className="muted">
          Abra uma festa e mostre o QR code. Quem estiver junto escolhe as próximas músicas pelo próprio celular, sem baixar nada e sem
          precisar de conta. As músicas tocam aqui, neste aparelho.
        </p>
        <label className="party-name">
          <span className="small muted">Nome da festa (opcional)</span>
          <input type="text" value={name} placeholder="ex.: Aniversário da Ana" maxLength={40} onChange={(e) => setName(e.target.value)} />
        </label>
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await attempt(() => openParty(name.trim() || "Festa"));
            setBusy(false);
          }}
        >
          {busy ? "abrindo…" : "Abrir a festa"}
        </button>
      </div>
    );

  const link = partyLink(room.code);
  return (
    <div className="page party">
      <div className="section-head">
        <h1>{room.name}</h1>
        <button
          className={`chip${room.open ? " on" : ""}`}
          onClick={() => void attempt(() => setPartyOpen(!room.open), room.open ? "Pedidos fechados" : "Pedidos abertos")}
        >
          {room.open ? (
            <>
              <Icon name="check" size={14} /> aceitando pedidos
            </>
          ) : (
            "pedidos fechados"
          )}
        </button>
      </div>
      <div className="party-invite">
        <Qr text={link} />
        <div className="party-invite-text">
          <p>Aponte a câmera para o código, ou mande o link:</p>
          <p className="party-code">{room.code}</p>
          <div className="party-actions">
            <button
              className="chip"
              onClick={() =>
                void navigator.clipboard?.writeText(link).then(
                  () => toast("Link copiado"),
                  () => toast(link),
                )
              }
            >
              copiar link
            </button>
            {"share" in navigator && (
              <button className="chip" onClick={() => void navigator.share({ title: room.name, text: "Escolha as próximas músicas:", url: link }).catch(() => {})}>
                <Icon name="share" size={14} /> enviar
              </button>
            )}
          </div>
        </div>
      </div>
      <p className="small muted">
        As escolhas entram depois da música que está tocando, na ordem em que chegaram, e ficam na sua biblioteca com a tag #festa.
        Deixe o app aberto (ou tocando) neste aparelho.
      </p>
      <PickLists picks={picks} canRemove={(p) => p.state === "waiting" || p.state === "queued"} onRemove={(p) => removePick(p.id)} onRequeue={(p) => requeuePick(p.id)} />
      <button
        className="link danger"
        onClick={async () => {
          if (await confirmDialog({ title: "Encerrar a festa?", message: "O link para de funcionar. As músicas que já chegaram ficam na sua biblioteca.", confirm: "encerrar", danger: true }))
            await attempt(endParty, "Festa encerrada");
        }}
      >
        Encerrar a festa
      </button>
    </div>
  );
}

const GUEST_KEY = "yfitops.party-guest";
const NAME_KEY = "yfitops.party-name";

function stored(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* navegador sem armazenamento: vale só agora */
  }
}

/** Chave deste aparelho (para o convidado ver e tirar as próprias escolhas). Sem conta. */
let guest = stored(GUEST_KEY);
if (!/^[A-Za-z0-9_-]{16,64}$/.test(guest)) {
  guest = [...crypto.getRandomValues(new Uint8Array(18))].map((b) => "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[b & 63]).join("");
  store(GUEST_KEY, guest);
}
const guestInit = () => ({ headers: { "X-Guest": guest } });

/** Festa, para os convidados (#/festa/CÓDIGO): sem conta. Escolhe as próximas músicas. */
export function PartyGuestPage({ code }: { code: string }) {
  const [view, setView] = useState<PartyGuestView | null>(null);
  const [gone, setGone] = useState("");
  const [name, setName] = useState(stored(NAME_KEY));
  /** Já disse o nome (quem toca vê quem escolheu cada música). */
  const [joined, setJoined] = useState(!!stored(NAME_KEY).trim());
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<TrackSearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);

  const refresh = async () => {
    try {
      setView(await api.json<PartyGuestView>(`/festa/${code}`, guestInit()));
      setGone("");
    } catch (e) {
      if ((e as { status?: number }).status === 404) setGone((e as Error).message);
    }
  };

  useEffect(() => {
    document.title = "Festa · yfitops";
    void refresh();
    const t = setInterval(() => document.visibilityState === "visible" && void refresh(), 4_000);
    const onVisible = () => document.visibilityState === "visible" && void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [code]);

  const search = async () => {
    const text = q.trim();
    if (text.length < 2 || searching) return;
    setSearching(true);
    setError("");
    try {
      setHits((await api.json<{ tracks: TrackSearchHit[] }>(`/festa/${code}/search?q=${encodeURIComponent(text)}`, guestInit())).tracks);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSearching(false);
    }
  };

  const pick = async (h: TrackSearchHit) => {
    if (!name.trim()) return setJoined(false);
    setSending(h.id);
    setError("");
    try {
      const r = await api.json<{ already?: boolean }>(`/festa/${code}/picks`, { method: "POST", json: { deezerId: h.id, name: name.trim() }, headers: { "X-Guest": guest } });
      toast(r.already ? "Alguém já escolheu essa: ela está na fila" : `Escolhida: ${h.title}`);
      setHits(null);
      setQ("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSending(null);
    }
  };

  const unpick = async (p: PartyPick) => {
    try {
      await api.json(`/festa/${code}/picks/${p.id}`, { method: "DELETE", headers: { "X-Guest": guest } });
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (gone)
    return (
      <div className="page party party-guest">
        <h1>Festa</h1>
        <p className="muted">{gone}.</p>
      </div>
    );
  if (!view) return <div className="page muted">Carregando…</div>;

  // Primeiro, o nome: aparece junto de cada música escolhida.
  if (!joined) {
    const enter = () => {
      if (!name.trim()) return;
      store(NAME_KEY, name.trim());
      setJoined(true);
    };
    return (
      <div className="page party party-guest">
        <p className="small muted party-brand">
          <Icon name="compass" size={14} /> festa no yfitops
        </p>
        <h1>{view.name}</h1>
        <label className="party-name">
          <span>Qual é o seu nome?</span>
          <input
            ref={nameRef}
            type="text"
            value={name}
            maxLength={30}
            autoFocus
            enterKeyHint="go"
            placeholder="Como te chamam"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && enter()}
          />
          <span className="small muted">Aparece junto das músicas que você escolher.</span>
        </label>
        <button className="primary" disabled={!name.trim()} onClick={enter}>
          entrar
        </button>
      </div>
    );
  }

  const picked = new Set(view.picks.filter((p) => ["waiting", "queued", "playing"].includes(p.state)).map((p) => `${p.title}\n${p.artist}`));
  return (
    <div className="page party party-guest">
      <p className="small muted party-brand">
        <Icon name="compass" size={14} /> festa no yfitops
      </p>
      <h1>{view.name}</h1>

      <div className="party-now">
        <span className="party-now-cover">{view.now?.cover ? <img src={view.now.cover} alt="" /> : <Vinyl seed={view.now?.title ?? "festa"} spinning={!!view.now?.playing && view.live} />}</span>
        <span className="track-text">
          <span className="small muted">{!view.live ? "o som está parado" : view.now?.playing ? "tocando agora" : view.now ? "pausado" : "nada tocando ainda"}</span>
          {view.now && (
            <>
              <span className="track-title">{view.now.title}</span>
              <span className="track-sub">{view.now.artist}</span>
            </>
          )}
        </span>
      </div>

      {view.open ? (
        <section>
          <h2>Escolha a próxima</h2>
          <p className="small muted">
            Escolhendo como <strong>{name.trim()}</strong> ·{" "}
            <button className="link" onClick={() => setJoined(false)}>
              trocar
            </button>
          </p>
          <div className="link-import">
            <label className="link-field">
              <span className="link-brand" aria-hidden="true">
                <Icon name="search" size={20} />
              </span>
              <input
                type="text"
                enterKeyHint="search"
                autoComplete="off"
                aria-label="Nome da música ou do artista"
                value={q}
                placeholder="Música ou artista"
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void search()}
              />
            </label>
            <button className="primary" disabled={searching || q.trim().length < 2} onClick={() => void search()}>
              {searching ? "buscando…" : "buscar"}
            </button>
            {error && <span className="small err">{error}</span>}
          </div>
          {hits && (
            <section className="search-results">
              <div className="section-head">
                <p className="muted small">{hits.length ? "Toque em escolher na certa." : `Nada encontrado para "${q.trim()}".`}</p>
                <button className="link" onClick={() => setHits(null)}>
                  fechar
                </button>
              </div>
              <ul className="tracks hits">
                {hits.map((h) => {
                  const already = picked.has(`${h.title}\n${h.artist}`);
                  return (
                    <li key={h.id}>
                      <span className="track-main search-hit">
                        {h.cover ? <img className="search-cover" src={h.cover} alt="" loading="lazy" /> : <span className="search-cover blank" />}
                        <span className="track-text">
                          <span className="track-title">{h.title}</span>
                          <span className="track-sub">{[h.artist, h.album].filter(Boolean).join(" · ")}</span>
                        </span>
                        {h.duration > 0 && <span className="track-time">{formatTime(h.duration)}</span>}
                      </span>
                      <button className={`chip${already ? " on" : ""}`} disabled={already || sending !== null} onClick={() => void pick(h)}>
                        {already ? "na fila" : sending === h.id ? "…" : "escolher"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </section>
      ) : (
        <p className="notice-inline muted">Os pedidos estão fechados agora.</p>
      )}

      <PickLists picks={view.picks} guest canRemove={(p) => !!p.mine && (p.state === "waiting" || p.state === "queued")} onRemove={(p) => void unpick(p)} />
    </div>
  );
}
