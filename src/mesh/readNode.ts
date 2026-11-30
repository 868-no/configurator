import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { Channel, Config, Mesh, ModuleConfig } from '@meshtastic/protobufs'
import type { Coordinates } from './place'
import type { Transport } from './transport'

type Sections<V extends { case: string | undefined; value?: unknown }> = {
  [S in V as S extends { case: string } ? S['case'] : never]?: S['value']
}

/** Everything the node reported in one config read. */
export interface NodeSnapshot {
  myInfo: Mesh.MyNodeInfo
  /** The node's own User record: long name, short name, hardware, public key. */
  owner?: Mesh.User
  /** Where the node says it is, when it knows: a fixed position then has something to report. */
  position?: Coordinates
  metadata?: Mesh.DeviceMetadata
  config: Sections<Config.Config['payloadVariant']>
  moduleConfig: Sections<ModuleConfig.ModuleConfig['payloadVariant']>
  channels: Channel.Channel[]
  lockdown?: Mesh.LockdownStatus
}

/** The settings of the node's channels with this role, in slot order. */
export const channelsWith = (snapshot: Pick<NodeSnapshot, 'channels'>, role: Channel.Channel_Role): Channel.ChannelSettings[] =>
  snapshot.channels.filter((c) => c.role === role && c.settings).sort((a, b) => a.index - b.index).map((c) => c.settings!)

/** How long sending the first request may take, typing a pairing PIN included. */
const PAIRING_MS = 90_000

const toRadio = (payloadVariant: Mesh.ToRadio['payloadVariant']) =>
  toBinary(Mesh.ToRadioSchema, create(Mesh.ToRadioSchema, { payloadVariant }))

/**
 * Asks the node for its full state (want_config_id) and resolves when the node
 * echoes the nonce back. Takes over `transport.onPacket` and `onClose` until then.
 *
 * Fails if the node sends nothing for `quietMs`: a stalled read must not hang
 * the UI (the official flasher guards the same call with a timeout).
 */
export function readNode(transport: Transport, quietMs = 8000): Promise<NodeSnapshot> {
  return new Promise((resolve, reject) => {
    const nonce = (crypto.getRandomValues(new Uint32Array(1))[0] | 1) >>> 0
    let myInfo: Mesh.MyNodeInfo | undefined
    // The docs say not to rely on message order, so keep every user until my_info is known.
    const users = new Map<number, Mesh.User>()
    const positions = new Map<number, Coordinates>()
    const snapshot: Omit<NodeSnapshot, 'myInfo' | 'owner' | 'position'> = { config: {}, moduleConfig: {}, channels: [] }
    let received = 0

    let timer: ReturnType<typeof setTimeout>
    let finished = false
    const finish = (fn: () => void) => {
      finished = true
      clearTimeout(timer)
      transport.onPacket = () => {}
      fn()
    }
    const arm = (ms = quietMs) => {
      if (finished) return // the read is over: the transport belongs to someone else now
      clearTimeout(timer)
      timer = setTimeout(
        () =>
          finish(() =>
            reject(
              new Error(
                received === 0
                  ? 'The device did not answer. Check that it is a Meshtastic node, that it has finished booting, and that its serial API is enabled.'
                  : 'The node stopped responding before it finished sending its configuration.',
              ),
            ),
          ),
        ms,
      )
    }

    transport.onClose = (reason) => finish(() => reject(new Error(reason)))
    transport.onPacket = (bytes) => {
      let message: Mesh.FromRadio
      try {
        message = fromBinary(Mesh.FromRadioSchema, bytes)
      } catch {
        return // A corrupt frame; the quiet timer covers a read that never completes.
      }
      received++
      arm()
      const v = message.payloadVariant
      switch (v.case) {
        case 'myInfo':
          myInfo = v.value
          break
        case 'nodeInfo':
          if (v.value.user) users.set(v.value.num, v.value.user)
          if (v.value.position?.latitudeI || v.value.position?.longitudeI) {
            positions.set(v.value.num, { latitudeI: v.value.position.latitudeI ?? 0, longitudeI: v.value.position.longitudeI ?? 0 })
          }
          break
        case 'metadata':
          snapshot.metadata = v.value
          break
        case 'config': {
          const section = v.value.payloadVariant
          if (section.case) (snapshot.config as Record<string, unknown>)[section.case] = section.value
          break
        }
        case 'moduleConfig': {
          const section = v.value.payloadVariant
          if (section.case) (snapshot.moduleConfig as Record<string, unknown>)[section.case] = section.value
          break
        }
        case 'channel':
          snapshot.channels.push(v.value)
          break
        case 'lockdownStatus':
          snapshot.lockdown = v.value
          break
        case 'configCompleteId':
          if (v.value !== nonce) break // The end of someone else's earlier read.
          finish(() => {
            if (!myInfo) reject(new Error('The node finished its configuration read without identifying itself.'))
            else resolve({ ...snapshot, myInfo, owner: users.get(myInfo.myNodeNum), position: positions.get(myInfo.myNodeNum) })
          })
          break
      }
    }

    // The request itself can take long: over Bluetooth the first write is when the system asks for the PIN.
    // So the quiet timer starts once it is sent, with a far longer one standing guard until then.
    arm(PAIRING_MS)
    transport.send(toRadio({ case: 'wantConfigId', value: nonce })).then(
      () => arm(),
      (e: unknown) => finish(() => reject(e instanceof Error ? e : new Error(String(e)))),
    )
  })
}

/**
 * The firmware drops a serial client after 15 minutes of silence
 * (src/SerialConsole.cpp). Returns a function that stops the heartbeat.
 */
export function keepAlive(transport: Transport, everyMs = 5 * 60_000): () => void {
  const beat = toRadio({ case: 'heartbeat', value: create(Mesh.HeartbeatSchema) })
  const id = setInterval(() => void transport.send(beat).catch(() => {}), everyMs)
  return () => clearInterval(id)
}
