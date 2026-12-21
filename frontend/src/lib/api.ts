import type {
  BatchUploadResponse,
  LyricsDocument,
  PairingSession,
  Playlist,
  Song,
  SystemCapabilities,
  SystemHealth,
} from "@/lib/types";

export function getApiBaseUrl(): string {
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    return `${protocol}//${hostname}:8000`;
  }
  return "http://127.0.0.1:8000";
}

export function getWsBaseUrl(): string {
  if (typeof window !== "undefined") {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    return `${proto}//${window.location.hostname}:8000`;
  }
  return "ws://127.0.0.1:8000";
}

export function resolveApiUrl(path: string): string {
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${getApiBaseUrl()}${path}`;
}

async function fetchJson<T>(path: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData;
  const res = await fetch(`${getApiBaseUrl()}${path}`, {
    ...init,
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(init?.headers ?? {}),
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`API ${res.status}: ${text || res.statusText}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const api = {
  health: () => fetchJson<SystemHealth>("/api/system/health"),
  capabilities: () => fetchJson<SystemCapabilities>("/api/system/capabilities"),

  listSongs: () => fetchJson<Song[]>("/api/songs"),
  getSong: (id: string) => fetchJson<Song>(`/api/songs/${id}`),
  updateSong: (id: string, body: Partial<Pick<Song, "title" | "artist" | "album">>) =>
    fetchJson<Song>(`/api/songs/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteSong: (id: string) => fetchJson<void>(`/api/songs/${id}`, { method: "DELETE" }),
  uploadSongs: (files: File[]) => {
    const form = new FormData();
    files.forEach((f) => form.append("files", f));
    return fetchJson<BatchUploadResponse>("/api/songs/upload", { method: "POST", body: form });
  },
  getWaveform: (id: string) => fetchJson<{ peaks: number[] }>(`/api/songs/${id}/waveform`),

  getLyrics: (songId: string) => fetchJson<LyricsDocument>(`/api/songs/${songId}/lyrics`),
  saveLyrics: (songId: string, body: { language: string; source?: string; lines: LyricsDocument["lines"] }) =>
    fetchJson<LyricsDocument>(`/api/songs/${songId}/lyrics`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  importLyrics: (
    songId: string,
    body: { content: string; format?: "auto" | "lrc" | "json"; language?: string },
  ) =>
    fetchJson<LyricsDocument>(`/api/songs/${songId}/lyrics/import`, {
      method: "POST",
      body: JSON.stringify({ format: "auto", language: "en", ...body }),
    }),

  listPlaylists: () => fetchJson<Playlist[]>("/api/playlists"),
  createPlaylist: (name: string, description = "") =>
    fetchJson<Playlist>("/api/playlists", {
      method: "POST",
      body: JSON.stringify({ name, description }),
    }),
  updatePlaylist: (id: string, body: { name?: string; description?: string }) =>
    fetchJson<Playlist>(`/api/playlists/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  setPlaylistItems: (id: string, song_ids: string[]) =>
    fetchJson<Playlist>(`/api/playlists/${id}/items`, {
      method: "PUT",
      body: JSON.stringify({ song_ids }),
    }),
  deletePlaylist: (id: string) => fetchJson<void>(`/api/playlists/${id}`, { method: "DELETE" }),

  createSession: (active_song_id?: string | null) =>
    fetchJson<PairingSession>("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ active_song_id: active_song_id ?? null }),
    }),
  listSessions: () => fetchJson<PairingSession[]>("/api/sessions"),
  revokeSession: (id: string) => fetchJson<void>(`/api/sessions/${id}/revoke`, { method: "POST" }),
};
