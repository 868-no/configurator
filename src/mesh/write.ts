import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { Admin, Mesh, Portnums } from '@meshtastic/protobufs'
import type { WriteStep } from './plan'
import { errorText, type Transport } from './transport'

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

/** The node's own number, if this packet is the node saying which it has. */
function numberIn(bytes: Uint8Array): number | undefined {
  try {
    const message = fromBinary(Mesh.FromRadioSchema, bytes)
    return message.payloadVariant.case === 'myInfo' ? message.payloadVariant.value.myNodeNum : undefined
  } catch {
    return undefined
  }
}

/**
 * Sends the steps in order, each after the node confirmed the one before.
 * Takes over `transport.onPacket` and `onClose` until it is done. Throws with
 * a message for the user when a step is refused, unanswered or cut off.
 *
 * Messages go to the number the node has at that moment. A node that is given
 * its first region makes its keypair then, and its number follows from the
 * key: it says so with a new my_info (firmware 2.8.1 and later), and a step
 * marked `renumbers` waits up to `settleMs` for that before the next is sent.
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
  settleMs = 2_000,
): Promise<void> {
  const before = { onPacket: transport.onPacket, onClose: transport.onClose }
  let to = nodeNum
  let renumbered = () => {}
  const follow = (bytes: Uint8Array) => {
    const now = numberIn(bytes)
    if (now === undefined || now === to) return
    to = now
    renumbered()
  }
  /** Sends one step to this number and waits for the node to confirm it. */
  const attempt = (step: WriteStep, number: number, last: boolean) =>
    new Promise<void>((resolve, reject) => {
      const id = (crypto.getRandomValues(new Uint32Array(1))[0] | 1) >>> 0
      const fail = (problem: string) => {
        clearTimeout(timer)
        reject(new Error(`${problem} ${RESTART}`))
      }
      const timer = setTimeout(() => (last ? resolve() : fail(`The node did not confirm "${step.label}".`)), answerMs)
      transport.onClose = (reason) => {
        clearTimeout(timer)
        if (last) resolve()
        else fail(`The connection was lost at "${step.label}": ${reason}`)
      }
      transport.onPacket = (bytes) => {
        follow(bytes)
        const error = answerTo(id, bytes)
        if (error === undefined) return
        clearTimeout(timer)
        if (error === Mesh.Routing_Error.NONE) resolve()
        else fail(`"${step.label}" was not accepted: ${errorNames[error] ?? `error ${Mesh.Routing_Error[error]}`}.`)
      }
      transport.send(packetFor(number, id, step.message)).catch((e: unknown) => fail(`"${step.label}" could not be sent: ${errorText(e)}.`))
    })
  /** Gives the node `settleMs` to say that its number has moved from this one. */
  const settle = (from: number) =>
    new Promise<void>((resolve) => {
      if (to !== from) return resolve()
      const timer = setTimeout(resolve, settleMs)
      renumbered = () => {
        clearTimeout(timer)
        resolve()
      }
    }).finally(() => (renumbered = () => {}))

  try {
    for (const [index, step] of steps.entries()) {
      onProgress(index, step.label)
      const last = index === steps.length - 1
      const sentTo = to
      if (!step.renumbers) {
        await attempt(step, sentTo, last)
        continue
      }
      // The step that gives a node its number may itself go unconfirmed: seen on real hardware, the node
      // took the settings, moved, and answered "no response". Once it has said where it is now, the same
      // settings go there again, and that is the confirmation that counts.
      const first = await attempt(step, sentTo, last).then(
        () => undefined,
        (e: unknown) => (e instanceof Error ? e : new Error(errorText(e))),
      )
      await settle(sentTo)
      if (to !== sentTo) await attempt(step, to, last)
      else if (first) throw first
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
