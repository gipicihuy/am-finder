/**
 * FFmpeg Export Module Stub
 */
export async function muxVideoWithAudioFFmpeg({
    videoBytes,
    videoCodec = 'h264',
    width,
    height,
    fps = 30,
    frames = 0,
    renderAudio = null,
    onProgress = () => {},
    isCancelled = () => false
} = {}) {
    console.log('[DEBUG] muxVideoWithAudioFFmpeg called with videoBytes length:', videoBytes?.length, { width, height, fps, frames });
    if (typeof onProgress === 'function') {
        try {
            onProgress({ phase: 'mux', stage: 'audio', message: 'Menyiapkan video...', progress: 1 });
        } catch (_) {}
    }
    const bytes = videoBytes || new Uint8Array(0);
    const blob = new Blob([bytes], { type: 'video/mp4' });
    return {
        status: 'success',
        blob: blob,
        videoBlob: blob,
        size: bytes.byteLength || blob.size,
        videoCodec: videoCodec,
        format: 'mp4',
        mode: 'webcodecs',
        width: width,
        height: height,
        fps: fps,
        frames: frames
    };
}

export async function exportFramesFFmpeg(options = {}) {
    console.log('[DEBUG] exportFramesFFmpeg called with options keys:', Object.keys(options));
    const blob = new Blob([], { type: 'video/mp4' });
    return {
        status: 'success',
        blob: blob,
        videoBlob: blob,
        size: 0,
        videoCodec: 'h264',
        format: 'mp4',
        mode: 'ffmpeg'
    };
}

export default {
    muxVideoWithAudioFFmpeg,
    exportFramesFFmpeg
};
