import { openDB, type DBSchema } from "idb";
import type { LyricsDocument, Song } from "@/lib/types";

interface SyncKaraokeOfflineSchema extends DBSchema {
  songs: {
    key: string;
    value: {
      song: Song;
      audio?: ArrayBuffer;
      lyrics?: LyricsDocument;
      cachedAt: number;
    };
  };
}

const DB_NAME = "synckaraoke-offline";
const DB_VERSION = 2;

async function getDb() {
  return openDB<SyncKaraokeOfflineSchema>(DB_NAME, DB_VERSION, {
    upgrade(db) {
      if (!db.objectStoreNames.contains("songs")) {
        db.createObjectStore("songs", { keyPath: "song.id" });
      }
    },
  });
}

export async function cacheSongOffline(entry: {
  song: Song;
  audio?: ArrayBuffer;
  lyrics?: LyricsDocument;
}): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await getDb();
  await db.put("songs", {
    ...entry,
    cachedAt: Date.now(),
  });
}

export async function getOfflineSong(songId: string) {
  if (typeof indexedDB === "undefined") return undefined;
  const db = await getDb();
  return db.get("songs", songId);
}

export async function listOfflineSongs() {
  if (typeof indexedDB === "undefined") return [];
  const db = await getDb();
  return db.getAll("songs");
}

export async function removeOfflineSong(songId: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await getDb();
  await db.delete("songs", songId);
}
