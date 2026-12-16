import { extractTikTokId } from "./video-util";

// These renditions switch away from stereo in their last four AAC frames.
const LOOP_OVERRIDES: Record<string, { duration: number; end: number }> = {
  "7716316176254586113": { duration: 22.167, end: 22.02 },
  "7718754631853149461": { duration: 20.757, end: 20.61 },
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
