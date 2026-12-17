import { extractTikTokId } from "./video-util";

// These renditions switch away from stereo to an invalid LFE+LFE2 channel
// layout in their last four AAC frames, which makes Chrome loop a short broken
// audio slice. Stop just before the first bad frame (as with the earlier
// entries, ~3 AAC frames early) and restart from 0. `duration` matches the
// loaded media file, so an old rule is ignored if the source is replaced.
const LOOP_OVERRIDES: Record<string, { duration: number; end: number }> = {
  "7716316176254586113": { duration: 22.167, end: 22.02 },
  "7718754631853149461": { duration: 20.757, end: 20.61 },
  // First malformed AAC frame at 19.776 s (seconds 19.776-19.861 are bad).
  "7719162095907949876": { duration: 19.867, end: 19.716 },
};

export function attachPresetLoop(video: HTMLVideoElement, url: string): (() => void) | undefined {
  const id = extractTikTokId(url);
  const limit = id ? LOOP_OVERRIDES[id] : undefined;
  if (!limit) return;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const update = () => {
    clearTimeout(timer);
    if (
      !video.loop || video.paused || video.seeking || video.playbackRate <= 0 ||
      !Number.isFinite(video.duration) || Math.abs(video.duration - limit.duration) > 0.05
    ) return;

    const remaining = limit.end - video.currentTime;
    if (remaining <= 0) {
      video.currentTime = 0;
      return;
    }
    timer = setTimeout(update, Math.max(10, remaining * 1000 / video.playbackRate));
  };

  const events = ["playing", "pause", "seeking", "seeked", "timeupdate", "ratechange", "durationchange", "emptied"];
  for (const type of events) video.addEventListener(type, update);
  update();

  return () => {
    clearTimeout(timer);
    for (const type of events) video.removeEventListener(type, update);
  };
}
