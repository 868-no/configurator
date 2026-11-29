import { describe, expect, it } from 'vitest'
import { encodeFrame, FrameAssembler } from '../src/mesh/framing'

const collect = () => {
  const frames: number[][] = []
  return { frames, assembler: new FrameAssembler((f) => frames.push([...f])) }
}

describe('serial framing', () => {
  it('round-trips a frame split across chunks', () => {
    const { frames, assembler } = collect()
    const frame = encodeFrame(Uint8Array.of(1, 2, 3, 4, 5))
    assembler.push(frame.subarray(0, 3))
    assembler.push(frame.subarray(3, 6))
    assembler.push(frame.subarray(6))
    expect(frames).toEqual([[1, 2, 3, 4, 5]])
  })

  it('discards log text between frames', () => {
    const { frames, assembler } = collect()
    const text = new TextEncoder().encode('INFO  | boot \x94 done\r\n')
    assembler.push(Uint8Array.of(...text, ...encodeFrame(Uint8Array.of(9)), ...text, ...encodeFrame(Uint8Array.of(8, 7))))
    expect(frames).toEqual([[9], [8, 7]])
  })

  it('resynchronises after an impossible length', () => {
    const { frames, assembler } = collect()
    assembler.push(Uint8Array.of(0x94, 0xc3, 0xff, 0xff, ...encodeFrame(Uint8Array.of(42))))
    expect(frames).toEqual([[42]])
  })

  it('accepts a start byte repeated before the real header', () => {
    const { frames, assembler } = collect()
    assembler.push(Uint8Array.of(0x94, ...encodeFrame(Uint8Array.of(1))))
    expect(frames).toEqual([[1]])
  })

  it('refuses to send more than 512 bytes', () => {
    expect(() => encodeFrame(new Uint8Array(513))).toThrow()
  })
})
