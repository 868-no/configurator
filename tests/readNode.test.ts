import { create, toBinary } from '@bufbuild/protobuf'
import { Mesh } from '@meshtastic/protobufs'
import { describe, expect, it, vi } from 'vitest'
import { connectDemo, DEMO_NODE_NUM, DEMO_PRIVATE_KEY, DEMO_PUBLIC_KEY } from '../src/mesh/demo'
import { identityOf } from '../src/mesh/identity'
import { readNode } from '../src/mesh/readNode'
import type { Transport } from '../src/mesh/transport'

const fromRadio = (payloadVariant: Mesh.FromRadio['payloadVariant']) =>
  toBinary(Mesh.FromRadioSchema, create(Mesh.FromRadioSchema, { payloadVariant }))

const silent = (): Transport => ({
  kind: 'demo',
  label: 'test',
  onPacket: () => {},
  onClose: () => {},
  send: async () => {},
  close: async () => {},
})

describe('reading a node', () => {
  it('does not start counting silence until the request is sent, and leaves the transport alone once it is done', async () => {
    vi.useFakeTimers()
    try {
      // A first write over Bluetooth waits for the user to type the PIN.
      const slow = silent()
      let sent = () => {}
      slow.send = () => new Promise<void>((resolve) => (sent = resolve))
      let outcome = 'pending'
      readNode(slow, 8000).then(() => (outcome = 'read'), (e: Error) => (outcome = e.message))
      await vi.advanceTimersByTimeAsync(30_000)
      expect(outcome).toBe('pending')
      sent()
      await vi.advanceTimersByTimeAsync(8100)
      expect(outcome).toMatch(/did not answer/)

      // A read that finished must not time out later and take the handlers from whoever has the transport next.
      const fast = connectDemo(0)
      await vi.waitFor(async () => {
        const read = readNode(fast, 8000)
        await vi.advanceTimersByTimeAsync(50)
        await read
      })
      const mine = () => {}
      fast.onPacket = mine
      await vi.advanceTimersByTimeAsync(120_000)
      expect(fast.onPacket).toBe(mine)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reads the names and keypair of the connected node, not of another node', async () => {
    const snapshot = await readNode(connectDemo(0))
    const identity = identityOf(snapshot)
    expect(identity).toMatchObject({
      nodeNum: DEMO_NODE_NUM,
      nodeId: '!8a3f21c4',
      longName: 'Vettakollen Nord',
      shortName: 'VKN',
      hardware: 'HELTEC V3',
      firmware: '2.8.2.d5f1619',
      keys: 'pair',
      managed: false,
    })
    expect(identity.publicKey).toEqual(DEMO_PUBLIC_KEY)
    expect(identity.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(snapshot.config.lora?.hopLimit).toBe(3)
    expect(snapshot.moduleConfig.telemetry?.deviceUpdateInterval).toBe(1800)
    expect(snapshot.channels).toHaveLength(8)
    expect(snapshot.position).toEqual({ latitudeI: 599_800_000, longitudeI: 106_700_000 })
  })

  it('ignores a completion that carries a different nonce', async () => {
    vi.useFakeTimers()
    const transport = silent()
    const result = readNode(transport, 1000)
    const failed = expect(result).rejects.toThrow(/stopped responding/)
    transport.onPacket(fromRadio({ case: 'configCompleteId', value: 0 }))
    await vi.advanceTimersByTimeAsync(1001)
    await failed
    vi.useRealTimers()
  })

  it('fails with a clear message when the device stays silent', async () => {
    vi.useFakeTimers()
    const failed = expect(readNode(silent(), 1000)).rejects.toThrow(/did not answer/)
    await vi.advanceTimersByTimeAsync(1001)
    await failed
    vi.useRealTimers()
  })

  it('fails when the link drops during the read', async () => {
    const transport = silent()
    const result = readNode(transport)
    transport.onClose('The serial port closed.')
    await expect(result).rejects.toThrow('The serial port closed.')
  })

  it('reports keys a locked node withheld as unreadable', async () => {
    const transport = silent()
    transport.send = async (bytes) => {
      const nonce = (await import('@bufbuild/protobuf')).fromBinary(Mesh.ToRadioSchema, bytes).payloadVariant.value as number
      transport.onPacket(fromRadio({ case: 'myInfo', value: create(Mesh.MyNodeInfoSchema, { myNodeNum: 7 }) }))
      transport.onPacket(
        fromRadio({
          case: 'lockdownStatus',
          value: create(Mesh.LockdownStatusSchema, { state: Mesh.LockdownStatus_State.LOCKED }),
        }),
      )
      transport.onPacket(fromRadio({ case: 'configCompleteId', value: nonce }))
    }
    const identity = identityOf(await readNode(transport))
    expect(identity.keys).toBe('unreadable')
    expect(identity.privateKey).toBeUndefined()
  })
})
