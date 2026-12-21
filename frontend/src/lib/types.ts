export interface SystemHealth {
  status: string;
  service: string;
  version: string;
  mode: string;
  timestamp: string;
}

export interface SystemCapabilities {
  platform: string;
  machine: string;
  python_version: string;
  mode: string;
  ffmpeg_available: boolean;
  ffmpeg_path: string | null;
  ffprobe_available: boolean;
  lan_ip: string | null;
  disk_free_gb: number;
  storage_dir: string;
  offline_ready: boolean;
  apple_music_note: string;
}

export interface Song {
  id: string;
  sha256: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number;
  sample_rate: number;
  channels: number;
  mime_type: string;
  original_filename: string;
  file_size_bytes: number;
  status: string;
  error_message: string | null;
  audio_url: string;
  original_url: string;
  waveform_url: string;
  has_lyrics: boolean;
  created_at: string;
  updated_at: string;
}

export interface UploadItemResult {
  filename: string;
  duplicate: boolean;
  song: Song;
}

export interface BatchUploadResponse {
  uploaded: UploadItemResult[];
  errors: { filename: string; error: string }[];
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  song_count: number;
  songs: Song[];
  created_at: string;
  updated_at: string;
}

export interface LyricWord {
  id?: string;
  word_index: number;
  word: string;
  start_ms: number;
  end_ms: number;
  confidence?: number | null;
}

export interface LyricLine {
  id?: string;
  line_index: number;
  text: string;
  start_ms: number;
  end_ms: number;
  words: LyricWord[];
}

export interface LyricsDocument {
  id: string;
  song_id: string;
  source: string;
  language: string;
  is_active: boolean;
  created_at: string;
  lines: LyricLine[];
}

export interface PairingSession {
  id: string;
  token: string;
  join_url: string;
  qr_url: string;
  lan_ip: string | null;
  active_song_id: string | null;
  is_active: boolean;
  created_at: string;
  expires_at: string;
}

export interface PlaybackStateMessage {
  type: "PLAYBACK_STATE";
  session_id: string;
  song_id: string | null;
  playing: boolean;
  pos_ms: number;
  server_ts_ms: number;
  rate: number;
  volume?: number;
  seek?: boolean;
  seq: number;
}
