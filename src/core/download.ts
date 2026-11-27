// ============================================================================
// download.ts: FETCHES FILES AND COUNTS THEIR BYTES as they arrive, so the
// loading screen can show how much is in, how fast it's coming and how long is
// left.
//
// The total is known before anything starts: terrain.json lists every file's
// size (tools/terrain/bake_layers.py writes it), so the bar is right from the
// first byte (a phone's browser doesn't always say how big a file is).
// ============================================================================

export class Download {
  /** bytes expected in all, and in so far */
  total = 0;
  received = 0;
  files = 0;
  filesDone = 0;
  private readonly started = performance.now();
  /** bytes a second, smoothed */
  rate = 0;
  private lastT = performance.now();
  private lastBytes = 0;

  constructor(private readonly onProgress: (d: Download) => void) {}

  /** Seconds since the download began. */
  get seconds() { return (performance.now() - this.started) / 1000; }
  /** Seconds left at the current speed (Infinity until there's a speed). */
  get eta() { return this.rate > 0 ? Math.max(0, this.total - this.received) / this.rate : Infinity; }

  /** Expect a file of this many bytes (call before fetching, so the total is whole). */
  expect(bytes: number) { this.total += bytes; this.files++; }

  /** Fetch a file, counting its bytes on the way in. Gives it back whole, as a Blob. */
  async fetch(url: string): Promise<Blob> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} for ${url}`);
    if (!res.body) { // (an old browser: no counting as it comes, only once it's in)
      const b = await res.blob();
      this.add(b.size);
      this.filesDone++;
      return b;
    }
    const reader = res.body.getReader();
    const parts: Uint8Array[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      this.add(value.byteLength);
    }
    this.filesDone++;
    this.onProgress(this);
    return new Blob(parts as BlobPart[]);
  }

  /** Fetch a picture and decode it exactly as stored (no colour changes: some pictures are heights). */
  async bitmap(url: string): Promise<ImageBitmap> {
    const blob = await this.fetch(url);
    return createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  }

  private add(n: number) {
    this.received += n;
    const now = performance.now(), dt = (now - this.lastT) / 1000;
    if (dt > 0.25) {
      const r = (this.received - this.lastBytes) / dt;
      this.rate = this.rate ? this.rate * 0.6 + r * 0.4 : r;
      this.lastT = now; this.lastBytes = this.received;
      this.onProgress(this);
    }
  }
}
