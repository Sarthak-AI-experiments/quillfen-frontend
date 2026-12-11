/* Mic capture worklet for the AI screener: float32 frames -> s16le PCM.
   Served as a same-origin static file — blob: worklet URLs are refused by
   CSPs that don't allow blob: in script-src (which broke voice in prod). */
class PCMSender extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0][0];
    if (ch) {
      const out = new Int16Array(ch.length);
      for (let i = 0; i < ch.length; i++) {
        const s = Math.max(-1, Math.min(1, ch[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(out.buffer, [out.buffer]);
    }
    return true;
  }
}
registerProcessor("pcm-sender", PCMSender);
