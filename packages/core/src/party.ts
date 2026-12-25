import type { SongInfo } from "./catalog";

/** Como uma escolha da festa está: chegando (baixando), na fila do player, tocando, tocou, ou não deu. */
export type PartyPickState = "waiting" | "queued" | "playing" | "played" | "removed" | "failed";

/** O que está tocando na festa (mandado pelo celular que toca). */
export interface PartyNow {
  title: string;
  artist: string;
  /** Capa (só das escolhidas na festa, que vêm do Deezer). */
  cover?: string;
  playing: boolean;
}

/** Uma música escolhida por um convidado. */
export interface PartyPick {
  id: string;
  title: string;
  artist: string;
  cover: string | null;
  guestName: string;
  state: PartyPickState;
  /** Baixando: quanto já foi (0 a 100). */
  progress?: number;
  /** Do próprio aparelho (o convidado pode tirar). */
  mine?: boolean;
  createdAt: number;
}

/** A festa vista por um convidado (GET /festa/:code). */
export interface PartyGuestView {
  name: string;
  open: boolean;
  /** O celular que toca deu sinal há pouco. */
  live: boolean;
  now: PartyNow | null;
  picks: PartyPick[];
}

/** A festa vista por quem toca (GET/POST /party): com a música do catálogo das que ficaram prontas. */
export interface PartyHostView {
  room: { code: string; name: string; open: boolean; createdAt: number } | null;
  picks: (PartyPick & { deezerId: string; song?: SongInfo })[];
}

/** Escolhas que um convidado pode ter esperando de uma vez, e a festa inteira. */
export const PARTY_GUEST_LIMIT = 3;
export const PARTY_ROOM_LIMIT = 40;
