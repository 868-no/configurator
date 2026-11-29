// Serial stream framing: 0x94 0xC3 <len hi> <len lo> <protobuf>.
// Same in both directions, no CRC. Anything outside a frame (boot text, debug
// logs) is discarded. See RESEARCH.md, "Web Serial > Framing".

const START1 = 0x94
const START2 = 0xc3
const MAX_PAYLOAD = 512

export function encodeFrame(payload: Uint8Array): Uint8Array {
  if (payload.length > MAX_PAYLOAD) throw new Error(`ToRadio is ${payload.length} bytes; the limit is ${MAX_PAYLOAD}`)
  const out = new Uint8Array(payload.length + 4)
  out[0] = START1
  out[1] = START2
  out[2] = payload.length >> 8
  out[3] = payload.length & 0xff
  out.set(payload, 4)
  return out
}

/** Byte-at-a-time frame parser that resynchronises on anything unexpected. */
export class FrameAssembler {
  private state: 'start1' | 'start2' | 'lenHi' | 'lenLo' | 'payload' = 'start1'
  private length = 0
  private buffer = new Uint8Array(0)
  private filled = 0

  constructor(private readonly onFrame: (payload: Uint8Array) => void) {}

  push(chunk: Uint8Array): void {
    for (const byte of chunk) {
      switch (this.state) {
        case 'start1':
          if (byte === START1) this.state = 'start2'
          break
        case 'start2':
          // A repeated 0x94 may itself be the real start byte.
          this.state = byte === START2 ? 'lenHi' : byte === START1 ? 'start2' : 'start1'
          break
        case 'lenHi':
          this.length = byte << 8
          this.state = 'lenLo'
          break
        case 'lenLo':
          this.length |= byte
          if (this.length > MAX_PAYLOAD) {
            this.state = byte === START1 ? 'start2' : 'start1'
          } else if (this.length === 0) {
            this.state = 'start1'
          } else {
            this.buffer = new Uint8Array(this.length)
            this.filled = 0
            this.state = 'payload'
          }
          break
        case 'payload':
          this.buffer[this.filled++] = byte
          if (this.filled === this.length) {
            this.state = 'start1'
            this.onFrame(this.buffer)
          }
          break
      }
    }
  }
}
