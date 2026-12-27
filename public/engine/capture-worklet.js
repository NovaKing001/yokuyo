// Sends microphone audio to the page in blocks of about 5 ms, stamped with the audio clock.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super()
    this.size = Math.max(128, Math.round((sampleRate * 0.0053) / 128) * 128)
    this.block = new Float32Array(this.size)
    this.fill = 0
    this.at = 0
    this.open = true
    this.port.onmessage = () => { this.open = false }
  }
  process(inputs) {
    const channels = inputs[0]
    if (!this.fill) this.at = currentFrame
    const n = 128
    if (channels && channels.length) {
      const k = 1 / channels.length
      for (let c = 0; c < channels.length; c++) for (let i = 0; i < n; i++) this.block[this.fill + i] = (c ? this.block[this.fill + i] : 0) + channels[c][i] * k
    } else this.block.fill(0, this.fill, this.fill + n)
    this.fill += n
    if (this.fill >= this.size) {
      this.port.postMessage({ frame: this.at, samples: this.block }, [this.block.buffer])
      this.block = new Float32Array(this.size)
      this.fill = 0
    }
    return this.open
  }
}
registerProcessor('yokuyo-capture', Capture)
