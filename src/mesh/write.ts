import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { Admin, Mesh, Portnums } from '@meshtastic/protobufs'
import type { WriteStep } from './plan'
import type { Transport } from './transport'

// Sends admin messages to the connected node itself and waits for the node to
// confirm each one. With want_response set, the firmware answers every admin
// message with a routing packet that names the request: no error, or the
// reason it refused (AdminModule.cpp, the end of handleReceivedProtobuf).
//
// A write that stops halfway is not undone by the node: what it was sent is
// already in effect in its memory, and it saves that itself if it is sent
// anything more than a minute later (expireStaleEditTransaction). Only a
// restart drops it. So every failure tells the user to restart the node.

const RESTART = 'Restart the node (switch it off and on) before connecting it again, so that nothing half-set is kept.'

const errorNames: Partial<Record<Mesh.Routing_Error, string>> = {
  [Mesh.Routing_Error.BAD_REQUEST]: 'the node rejected the values',
  [Mesh.Routing_Error.NOT_AUTHORIZED]: 'the node says this connection may not change its settings',
}

/** The routing error in a packet answering request `id`, or undefined if the packet is something else. */
function answerTo(id: number, bytes: Uint8Array): Mesh.Routing_Error | undefined {
  try {
    const message = fromBinary(Mesh.FromRadioSchema, bytes)
    if (message.payloadVariant.case !== 'packet') return undefined
    const packet = message.payloadVariant.value.payloadVariant
    if (packet.case !== 'decoded' || packet.value.requestId !== id || packet.value.portnum !== Portnums.PortNum.ROUTING_APP) return undefined
    const routing = fromBinary(Mesh.RoutingSchema, packet.value.payload).variant
    return routing.case === 'errorReason' ? routing.value : Mesh.Routing_Error.NONE
  } catch {
    return undefined // a corrupt frame is not an answer
  }
}

/**
 * Sends the steps in order, each after the node confirmed the one before.
 * Takes over `transport.onPacket` and `onClose` until it is done. Throws with
 * a message for the user when a step is refused, unanswered or cut off.
 *
 * The last step is the commit, after which the node restarts: its link going
 * away then, or its answer never arriving, is the expected end.
 */
export async function writeNode(
  transport: Transport,
  nodeNum: number,
  steps: WriteStep[],
  onProgress: (done: number, label: string) => void = () => {},
  answerMs = 10_000,
): Promise<void> {
  const before = { onPacket: transport.onPacket, onClose: transport.onClose }
  try {
    for (const [index, step] of steps.entries()) {
      onProgress(index, step.label)
      const last = index === steps.length - 1
      const id = (crypto.getRandomValues(new Uint32Array(1))[0] | 1) >>> 0
      const outcome = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(
          () => (last ? resolve() : reject(new Error(`The node did not confirm "${step.label}". ${RESTART}`))),
          answerMs,
        )
        transport.onClose = (reason) => {
          clearTimeout(timer)
          if (last) resolve()
          else reject(new Error(`The connection was lost at "${step.label}": ${reason} ${RESTART}`))
        }
        transport.onPacket = (bytes) => {
          const error = answerTo(id, bytes)
          if (error === undefined) return
          clearTimeout(timer)
          if (error === Mesh.Routing_Error.NONE) resolve()
          else reject(new Error(`"${step.label}" was not accepted: ${errorNames[error] ?? `error ${Mesh.Routing_Error[error]}`}. ${RESTART}`))
        }
      })
      // A failed send is reported once, as the outcome of this step.
      outcome.catch(() => {})
      await transport.send(packetFor(nodeNum, id, step.message))
      await outcome
    }
    onProgress(steps.length, 'Done')
  } finally {
    transport.onPacket = before.onPacket
    transport.onClose = before.onClose
  }
}

function packetFor(nodeNum: number, id: number, message: Admin.AdminMessage): Uint8Array {
  const packet = create(Mesh.MeshPacketSchema, {
    to: nodeNum,
    id,
    wantAck: true,
    payloadVariant: {
      case: 'decoded',
      value: { portnum: Portnums.PortNum.ADMIN_APP, payload: toBinary(Admin.AdminMessageSchema, message), wantResponse: true },
    },
  })
  return toBinary(Mesh.ToRadioSchema, create(Mesh.ToRadioSchema, { payloadVariant: { case: 'packet', value: packet } }))
}
