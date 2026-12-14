export interface VideoSample {
  data: Uint8Array;
  duration: number; // in video timescale ticks
  isKey: boolean;
}

export interface AudioSample {
  data: Uint8Array;
  duration: number; // in audio sampleRate ticks
}

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, false);
  return b;
}

function u16(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v & 0xffff, false);
  return b;
}

function ascii(s: string): Uint8Array {
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

function concat(...parts: Uint8Array[]): Uint8Array {
  let len = 0;
  for (const p of parts) len += p.length;
  const out = new Uint8Array(len);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function box(type: string, ...parts: Uint8Array[]): Uint8Array {
  const body = concat(...parts);
  return concat(u32(8 + body.length), ascii(type), body);
}

function fullBox(type: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array {
  const vf = new Uint8Array([version & 0xff, (flags >> 16) & 0xff, (flags >> 8) & 0xff, flags & 0xff]);
  return box(type, vf, ...parts);
}

function buildStts(durations: number[]): Uint8Array {
  const runs: Array<{ count: number; delta: number }> = [];
  for (const d of durations) {
    const last = runs[runs.length - 1];
    if (last && last.delta === d) last.count += 1;
    else runs.push({ count: 1, delta: d });
  }
  const entries = runs.map((r) => concat(u32(r.count), u32(r.delta)));
  return fullBox("stts", 0, 0, u32(runs.length), ...entries);
}

function buildStsz(sizes: number[]): Uint8Array {
  const entries = sizes.map((s) => u32(s));
  return fullBox("stsz", 0, 0, u32(0), u32(sizes.length), ...entries);
}

function buildStsc(count: number): Uint8Array {
  if (count === 0) return fullBox("stsc", 0, 0, u32(0));
  return fullBox("stsc", 0, 0, u32(1), u32(1), u32(1), u32(1));
}

function buildStco(offsets: number[]): Uint8Array {
  return fullBox("stco", 0, 0, u32(offsets.length), ...offsets.map((o) => u32(o)));
}

function buildStss(keyIndices: number[]): Uint8Array {
  return fullBox("stss", 0, 0, u32(keyIndices.length), ...keyIndices.map((k) => u32(k)));
}

function matrixIdentity(): Uint8Array {
  return concat(
    u32(0x00010000), u32(0), u32(0),
    u32(0), u32(0x00010000), u32(0),
    u32(0), u32(0), u32(0x40000000),
  );
}

export class MinimalMp4Muxer {
  private width: number;
  private height: number;
  private videoTimescale = 90000;
  private audioSampleRate: number;
  private audioChannels: number;
  private avcC: Uint8Array | null = null;
  private audioAsc: Uint8Array | null = null;
  private videoSamples: VideoSample[] = [];
  private audioSamples: AudioSample[] = [];

  constructor(opts: { width: number; height: number; audioSampleRate?: number; audioChannels?: number }) {
    this.width = opts.width;
    this.height = opts.height;
    this.audioSampleRate = opts.audioSampleRate ?? 48000;
    this.audioChannels = opts.audioChannels ?? 2;
  }

  public setAvcDecoderConfig(avcC: Uint8Array) {
    this.avcC = avcC;
  }

  public setAudioSpecificConfig(asc: Uint8Array) {
    this.audioAsc = asc;
  }

  public addVideoSample(data: Uint8Array, durationSec: number, isKey: boolean) {
    this.videoSamples.push({
      data,
      duration: Math.max(1, Math.round(durationSec * this.videoTimescale)),
      isKey,
    });
  }

  public addAudioSample(data: Uint8Array, durationSec: number) {
    this.audioSamples.push({
      data,
      duration: Math.max(1, Math.round(durationSec * this.audioSampleRate)),
    });
  }

  public finalize(): Blob {
    const ftyp = box("ftyp", ascii("isom"), u32(512), ascii("isomiso2avc1mp41"));

    // Calculate mdat size & sample offsets
    const mdatHeaderSize = 8;
    let cursor = ftyp.length + mdatHeaderSize;
    const videoOffsets: number[] = [];
    const audioOffsets: number[] = [];
    const mdatParts: Uint8Array[] = [];

    for (const s of this.videoSamples) {
      videoOffsets.push(cursor);
      cursor += s.data.length;
      mdatParts.push(s.data);
    }
    for (const a of this.audioSamples) {
      audioOffsets.push(cursor);
      cursor += a.data.length;
      mdatParts.push(a.data);
    }

    const mdat = box("mdat", ...mdatParts);

    const videoDur = this.videoSamples.reduce((acc, s) => acc + s.duration, 0);
    const audioDur = this.audioSamples.reduce((acc, s) => acc + s.duration, 0);
    const movieTimescale = 1000;
    const movieDurMs = Math.max(
      Math.round((videoDur / this.videoTimescale) * 1000),
      this.audioSamples.length > 0 ? Math.round((audioDur / this.audioSampleRate) * 1000) : 0,
    );

    const mvhd = fullBox(
      "mvhd",
      0,
      0,
      u32(0),
      u32(0),
      u32(movieTimescale),
      u32(movieDurMs),
      u32(0x00010000),
      u16(0x0100),
      new Uint8Array(10),
      matrixIdentity(),
      new Uint8Array(24),
      u32(this.audioSamples.length > 0 ? 3 : 2),
    );

    const videoTrack = this.buildVideoTrack(videoDur, movieDurMs, videoOffsets);
    const tracks = [videoTrack];
    if (this.audioSamples.length > 0) {
      tracks.push(this.buildAudioTrack(audioDur, movieDurMs, audioOffsets));
    }

    const moov = box("moov", mvhd, ...tracks);
    const full = concat(ftyp, mdat, moov);
    const ab = new ArrayBuffer(full.byteLength);
    new Uint8Array(ab).set(full);
    return new Blob([ab], { type: "video/mp4" });
  }

  private buildVideoTrack(videoDur: number, movieDurMs: number, offsets: number[]): Uint8Array {
    const tkhd = fullBox(
      "tkhd",
      0,
      7,
      u32(0),
      u32(0),
      u32(1),
      u32(0),
      u32(movieDurMs),
      new Uint8Array(8),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      matrixIdentity(),
      u32(this.width << 16),
      u32(this.height << 16),
    );

    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(this.videoTimescale), u32(videoDur), u16(0x55c4), u16(0));
    const hdlr = fullBox("hdlr", 0, 0, u32(0), ascii("vide"), new Uint8Array(12), ascii("VideoHandler\0"));
    const vmhd = fullBox("vmhd", 0, 1, u16(0), u16(0), u16(0), u16(0));
    const dref = fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1));
    const dinf = box("dinf", dref);

    const avcCBox = this.avcC ? box("avcC", this.avcC) : box("avcC", new Uint8Array([1, 0x42, 0xe0, 0x1f, 0xff, 0xe1, 0, 0, 1, 0, 0]));
    const avc1 = box(
      "avc1",
      new Uint8Array(6),
      u16(1),
      new Uint8Array(16),
      u16(this.width),
      u16(this.height),
      u32(0x00480000),
      u32(0x00480000),
      u32(0),
      u16(1),
      new Uint8Array(32),
      u16(0x0018),
      u16(0xffff),
      avcCBox,
    );
    const stsd = fullBox("stsd", 0, 0, u32(1), avc1);
    const stts = buildStts(this.videoSamples.map((s) => s.duration));
    const keyIndices = this.videoSamples
      .map((s, idx) => (s.isKey ? idx + 1 : -1))
      .filter((idx) => idx > 0);
    const stss = buildStss(keyIndices);
    const stsc = buildStsc(this.videoSamples.length);
    const stsz = buildStsz(this.videoSamples.map((s) => s.data.length));
    const stco = buildStco(offsets);

    const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
    const minf = box("minf", vmhd, dinf, stbl);
    const mdia = box("mdia", mdhd, hdlr, minf);
    return box("trak", tkhd, mdia);
  }

  private buildAudioTrack(audioDur: number, movieDurMs: number, offsets: number[]): Uint8Array {
    const tkhd = fullBox(
      "tkhd",
      0,
      7,
      u32(0),
      u32(0),
      u32(2),
      u32(0),
      u32(movieDurMs),
      new Uint8Array(8),
      u16(0),
      u16(0),
      u16(0x0100),
      u16(0),
      matrixIdentity(),
      u32(0),
      u32(0),
    );

    const mdhd = fullBox("mdhd", 0, 0, u32(0), u32(0), u32(this.audioSampleRate), u32(audioDur), u16(0x55c4), u16(0));
    const hdlr = fullBox("hdlr", 0, 0, u32(0), ascii("soun"), new Uint8Array(12), ascii("SoundHandler\0"));
    const smhd = fullBox("smhd", 0, 0, u16(0), u16(0));
    const dref = fullBox("dref", 0, 0, u32(1), fullBox("url ", 0, 1));
    const dinf = box("dinf", dref);

    const asc = this.audioAsc ?? new Uint8Array([0x11, 0x90]); // AAC-LC 48kHz stereo
    const esdsPayload = concat(
      new Uint8Array([0x03, 23 + asc.length, 0x00, 0x02, 0x00]),
      new Uint8Array([0x04, 15 + asc.length, 0x40, 0x15, 0x00, 0x00, 0x00, 0x00, 0x01, 0xf4, 0x00, 0x00, 0x01, 0xf4, 0x00]),
      new Uint8Array([0x05, asc.length]),
      asc,
      new Uint8Array([0x06, 0x01, 0x02]),
    );
    const esds = fullBox("esds", 0, 0, esdsPayload);
    const mp4a = box(
      "mp4a",
      new Uint8Array(6),
      u16(1),
      new Uint8Array(8),
      u16(this.audioChannels),
      u16(16),
      u16(0),
      u16(0),
      u32(this.audioSampleRate << 16),
      esds,
    );
    const stsd = fullBox("stsd", 0, 0, u32(1), mp4a);
    const stts = buildStts(this.audioSamples.map((s) => s.duration));
    const stsc = buildStsc(this.audioSamples.length);
    const stsz = buildStsz(this.audioSamples.map((s) => s.data.length));
    const stco = buildStco(offsets);

    const stbl = box("stbl", stsd, stts, stsc, stsz, stco);
    const minf = box("minf", smhd, dinf, stbl);
    const mdia = box("mdia", mdhd, hdlr, minf);
    return box("trak", tkhd, mdia);
  }
}
