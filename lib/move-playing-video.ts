/** Move the live media node without resetting its playback state on browsers that support atomic moves. */
export function movePlayingVideo(video: HTMLVideoElement, parent: Node, before: Node | null = null): void {
  const host = parent as Node & {
    moveBefore?: (node: Node, child: Node | null) => void;
  };
  if (typeof host.moveBefore === "function" && video.isConnected && parent.isConnected) {
    try {
      host.moveBefore(video, before);
      return;
    } catch {
      // Fall back when the browser cannot perform an atomic move between these nodes.
    }
  }
  const time = video.currentTime;
  parent.insertBefore(video, before);
  // Most browsers preserve currentTime on reinsertion. Only seek if the move actually reset it.
  if (time > 0 && video.currentTime === 0 && !video.seeking) video.currentTime = time;
}
