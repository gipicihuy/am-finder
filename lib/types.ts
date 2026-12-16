export type PresetType = "5mb" | "xml" | "sound" | "font" | "bahan";

export type PresetLink = {
  type: PresetType;
  url: string;
  title?: string;
  size?: string;
  ratio?: string;
  thumb?: string;
  thumbs?: string[];
  verified?: boolean;
  source?: string;
  detail?: string;
  byAuthor?: boolean;
  pinned?: boolean;
};

export type VideoStats = {
  views?: number | null;
  likes?: number | null;
  comments?: number | null;
  shares?: number | null;
};

export type FindResult = {
  ok: boolean;
  found?: boolean;
  input?: string;
  author?: string | null;
  videoUrl?: string;
  message?: string;
  context?: { level: "core" | "support" | "none"; matched: string[] };
  checked?: {
    description?: boolean;
    bio?: boolean;
    bioLinkPage?: boolean;
    linkInBio?: number;
    comments?: number;
    commentsDisabled?: boolean;
    replies?: number;
    context?: "core" | "support" | "none";
    invalidLinks?: number;
  };
  shareLinks?: {
    url: string;
    kind: "chat" | "channel" | "group" | "telegram";
    title?: string;
    avatar?: string;
    username?: string;
  }[];
  presetLinks?: PresetLink[];
  otherLinks?: { url: string; source?: string; detail?: string }[];
  video?: {
    id?: string;
    url?: string;
    title?: string;
    description?: string;
    stats?: VideoStats;
    cover?: string;
    playUrl?: string;
    playUrlNoWm?: string;
    width?: number;
    height?: number;
    // Sound/musik dari embed TikTok. Tidak diisi untuk YouTube.
    music?: {
      id?: string | null;
      title?: string;
      author?: string;
      original?: boolean;
      cover?: string | null;
      playUrl?: string | null;
    } | null;
  };
  authorDetail?: {
    uniqueId?: string;
    nickname?: string;
    bio?: string;
    bioLink?: string | null;
    avatar?: string;
  };
  // ID video yang sudah di-resolve server (selalu ada saat --all). Dipakai buat
  // menyusun alamat /preset/<sumber>/<id>, termasuk dari link pendek yang aslinya
  // belum mengandung ID.
  videoId?: string;
  error?: string;
};

export type ExplorePresetItem = {
  id: string;
  url: string;
  title: string;
  caption?: string;
  author: string;
  avatar?: string;
  thumb: string;
  playUrl?: string;
  platform: "TikTok" | "YouTube";
  presetType: string;
  presetCount: number;
  views?: number | null;
  likes?: number | null;
};
