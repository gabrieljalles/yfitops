import type { PartyHostView, PartyNow, PartyPickState } from "@yfitops/core";
import { api } from "./api";
import { addSong, songTrackId } from "./catalog";
import { libraryStore } from "./library";
import { onNativeWake, nativeBackground } from "./native";
import { createStore } from "./observable";
import { insertPartyTrack, playerStore, removeUpcoming } from "./player";
import { toast } from "./ui";

/**
 * Festa, no celular que toca. Enquanto a festa está aberta, a cada poucos segundos:
 * conta ao servidor o que está tocando e o que aconteceu com as escolhas, e recebe
 * as escolhas novas. A que ficou pronta entra na biblioteca (com a tag #festa) e na
 * fila, depois das outras escolhidas: quem escolheu primeiro toca primeiro.
 */
export const partyStore = createStore<PartyHostView & { loaded: boolean }>({ room: null, picks: [], loaded: false });

const TICK = 3_000;
/** Escolha → faixa da biblioteca (para saber o que está tocando e tirar da fila). Guardado no aparelho. */
const KEY = "yfitops.party-tracks";
let tracks: Record<string, string> = load();
/** O que mudou desde o último sinal (vai no próximo). */
let pending: Record<string, PartyPickState> = {};
let timer: ReturnType<typeof setInterval> | undefined;
let running: Promise<void> | null = null;
let lastIndex = -2;
let wired = false;

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(tracks));
  } catch {
    /* sem armazenamento: só esta sessão */
  }
}

/** Endereço que os convidados abrem (o do site, mesmo dentro do app Android). */
export function partyLink(code: string): string {
  const base = /^https?:$/.test(location.protocol) && !/^(localhost|127\.)/.test(location.hostname) ? location.origin : (import.meta.env.VITE_API_URL ?? location.origin);
  return `${base.replace(/\/$/, "")}/#/festa/${code}`;
}

function nowPlaying(): PartyNow | null {
  const p = playerStore.get();
  const id = p.queue[p.index];
  const t = id ? libraryStore.get().tracks[id] : undefined;
  if (!t) return null;
  const pickId = Object.keys(tracks).find((k) => tracks[k] === id);
  const cover = pickId ? partyStore.get().picks.find((x) => x.id === pickId)?.cover : undefined;
  return { title: t.title, artist: t.artist, ...(cover && { cover }), playing: p.playing };
}

/** Marca como tocando a escolha que está tocando, e como tocadas as que já passaram. */
function trackStates() {
  const p = playerStore.get();
  const current = p.queue[p.index];
  const upcoming = new Set(p.queue.slice(p.index + 1));
  for (const pick of partyStore.get().picks) {
    const trackId = tracks[pick.id];
    if (!trackId) continue;
    const state = pending[pick.id] ?? pick.state;
    if (trackId === current && state !== "playing" && state !== "played") pending[pick.id] = "playing";
    else if (state === "playing" && trackId !== current) pending[pick.id] = "played";
    // Saiu da fila sem estar tocando (já passou, ou alguém tirou da fila do player).
    else if (state === "queued" && !upcoming.has(trackId)) pending[pick.id] = "played";
  }
}

async function tick() {
  if (running) return running;
  running = (async () => {
    try {
      trackStates();
      const sent = pending;
      pending = {};
      let view: PartyHostView;
      try {
        view = await api.json<PartyHostView>("/party/sync", { method: "POST", json: { now: nowPlaying(), states: sent } });
      } catch (e) {
        pending = { ...sent, ...pending };
        throw e;
      }
      partyStore.set({ ...view, loaded: true });
      if (!view.room) return stopLoop();
      await arrive(view);
    } catch {
      /* sem internet agora: tenta no próximo */
    } finally {
      running = null;
    }
  })();
  return running;
}

/** As escolhas prontas entram na fila; as desfeitas saem. */
async function arrive(view: PartyHostView) {
  const partyIds = () => new Set(Object.values(tracks));
  for (const pick of view.picks) {
    if (pick.state === "removed" || pick.state === "failed") {
      const trackId = tracks[pick.id];
      if (trackId) {
        removeUpcoming(trackId);
        delete tracks[pick.id];
        save();
      }
      continue;
    }
    if (pick.state !== "waiting" || !pick.song || tracks[pick.id]) continue;
    const { id } = await addSong(pick.song, { tags: ["festa"], alsoFrom: [`deezer:${pick.deezerId}`] });
    tracks[pick.id] = id;
    save();
    insertPartyTrack(id, partyIds());
    pending[pick.id] = "queued";
    toast(`${pick.guestName} escolheu: ${pick.title}`);
  }
  // Escolhas que já não estão na lista (festa antiga): esquece.
  const known = new Set(view.picks.map((p) => p.id));
  let changed = false;
  for (const k of Object.keys(tracks)) if (!known.has(k)) (delete tracks[k], (changed = true));
  if (changed) save();
}

function startLoop() {
  if (timer) return;
  timer = setInterval(() => void tick(), TICK);
  // Com a tela desligada (música tocando), o app Android acorda a página a cada 5 s.
  nativeBackground(true, "party");
  if (!wired) {
    wired = true;
    onNativeWake(() => timer && void tick());
    // Mudou de música: avisa na hora (quem está na festa vê o que está tocando).
    playerStore.subscribe(() => {
      const p = playerStore.get();
      if (!timer || p.index === lastIndex) return;
      lastIndex = p.index;
      void tick();
    });
  }
  void tick();
}

function stopLoop() {
  clearInterval(timer);
  timer = undefined;
  nativeBackground(false, "party");
}

/** Ao abrir o app: continua a festa que estava aberta. */
export async function resumeParty() {
  try {
    const view = await api.json<PartyHostView>("/party");
    partyStore.set({ ...view, loaded: true });
    if (view.room) startLoop();
  } catch {
    partyStore.set({ ...partyStore.get(), loaded: true });
  }
}

export async function openParty(name: string) {
  const view = await api.json<PartyHostView>("/party", { method: "POST", json: { name } });
  partyStore.set({ ...view, loaded: true });
  startLoop();
}

export async function setPartyOpen(open: boolean) {
  partyStore.set({ ...(await api.json<PartyHostView>("/party", { method: "PATCH", json: { open } })), loaded: true });
}

/** Quem toca tira uma escolha da fila. */
export function removePick(id: string) {
  pending[id] = "removed";
  const trackId = tracks[id];
  if (trackId) removeUpcoming(trackId);
  partyStore.set({ ...partyStore.get(), picks: partyStore.get().picks.map((p) => (p.id === id ? { ...p, state: "removed" } : p)) });
  void tick();
}

/** Quem toca põe de novo, no fim da fila da festa, uma música que já tocou. */
export function requeuePick(id: string) {
  const pick = partyStore.get().picks.find((p) => p.id === id);
  const trackId = tracks[id] ?? (pick?.song ? songTrackId(pick.song.id) : undefined);
  if (!pick || !trackId || !libraryStore.get().tracks[trackId]) return toast("Essa música não está mais na biblioteca", "error");
  tracks[id] = trackId;
  save();
  insertPartyTrack(trackId, new Set(Object.entries(tracks).filter(([k]) => k !== id).map(([, t]) => t)));
  pending[id] = "queued";
  partyStore.set({ ...partyStore.get(), picks: partyStore.get().picks.map((p) => (p.id === id ? { ...p, state: "queued", createdAt: Date.now() } : p)) });
  toast(`De novo na fila: ${pick.title}`);
  void tick();
}

export async function endParty() {
  stopLoop();
  await api.json("/party", { method: "DELETE" });
  tracks = {};
  pending = {};
  save();
  partyStore.set({ room: null, picks: [], loaded: true });
}

/** Saiu da conta. */
export function stopParty() {
  stopLoop();
  partyStore.set({ room: null, picks: [], loaded: false });
}
