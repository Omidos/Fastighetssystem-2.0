import encoderUrl from '../../node_modules/@breezystack/lamejs/dist/lamejs.js?url';

self.onmessage = async ({ data }: MessageEvent<{channels: Float32Array[]; rate: number}>) => {
  try {
    const { Mp3Encoder } = await import(/* @vite-ignore */ new URL(encoderUrl, self.location.href).href) as typeof import('@breezystack/lamejs');
    const { channels, rate } = data;
    const encoder = new Mp3Encoder(1, rate, 48);
    const parts: ArrayBuffer[] = [];
    const block = new Int16Array(1152);
    const append = (bytes: Uint8Array) => {
      if (bytes.length) parts.push(Uint8Array.from(bytes).buffer);
    };
    for (let offset = 0; offset < channels[0].length; offset += block.length) {
      const count = Math.min(block.length, channels[0].length - offset);
      for (let i = 0; i < count; i++) {
        let average = 0;
        for (const channel of channels) average += channel[offset + i];
        block[i] = Math.max(-1, Math.min(1, average / channels.length)) * 32767;
      }
      append(encoder.encodeBuffer(block.subarray(0, count)));
    }
    append(encoder.flush());
    if (!parts.length) throw new Error('Empty MP3');
    self.postMessage({ audio: new Blob(parts, { type: 'audio/mpeg' }) });
  } catch {
    self.postMessage({ error: true });
  }
};
