import { useEffect, useRef, useState } from 'react'
import { connectBluetooth } from '../mesh/bluetooth'
import { connectDemo } from '../mesh/demo'
import { identityOf, sameNode, type Identity } from '../mesh/identity'
import type { Names } from '../mesh/names'
import { coordinatesOf, noPlace, placeOf, type Place } from '../mesh/place'
import { keepAlive, readNode, type NodeSnapshot } from '../mesh/readNode'
import { connectSerial } from '../mesh/serial'
import { ChooserCancelled, errorText, type Transport } from '../mesh/transport'
import { loadAnswers, saveAnswers } from '../patches/remember'
import { CannotWrite, keysToPutBack, planFor, resetStep, type KeyPair } from '../mesh/plan'
import { writeNode } from '../mesh/write'
import type { Settings } from '../patches/patches'
import { Backdrop } from './Backdrop'
import { NodeCard } from './NodeCard'
import { PatchPicker, type Progress } from './PatchPicker'
import { ThemeSwitch } from './ThemeSwitch'

type Link =
  | { phase: 'idle'; notice?: string; good?: boolean }
  | { phase: 'connecting'; step: string }
  | { phase: 'ready'; via: string; snapshot: NodeSnapshot; identity: Identity; writing?: Progress }

const hasSerial = 'serial' in navigator
const hasBluetooth = 'bluetooth' in navigator
const demo = new URLSearchParams(location.search).has('demo')

export function App() {
  const [link, setLink] = useState<Link>({ phase: 'idle' })
  // Ids of the chosen patches: the answers so far. They outlive the connection and the visit,
  // so several nodes can be set up the same way one after another.
  const [selected, setSelected] = useState<ReadonlySet<string>>(loadAnswers)
  const select = (next: ReadonlySet<string>) => {
    setSelected(next)
    saveAnswers(next)
  }
  // The names to write along with the chosen patches. Equal to the node's own until the user changes them.
  const [names, setNames] = useState<Names>({ longName: '', shortName: '' })
  // Where a fixed node is mounted, if the user enters it. Belongs to the node connected now, like the names.
  const [place, setPlace] = useState<Place>(noPlace)
  // Asked for in the summary: reset the node to factory settings before setting it up. Off for every node connected.
  const [resetFirst, setResetFirst] = useState(false)
  // What a factory reset takes from a node, to put back when the same node is connected again:
  // its names, its position and its keypair. Held in memory only, never stored.
  // The node is recognised by its hardware id where it reports one: its number changes with its keypair.
  const carried = useRef<{ node: Pick<Identity, 'nodeNum' | 'deviceId'>; names: Names; place: Place; keys?: KeyPair }>(undefined)
  // The keypair to write back: set when a node comes back from a reset with another one.
  const [keys, setKeys] = useState<KeyPair>()
  const transportRef = useRef<Transport>(undefined)
  const stopKeepAlive = useRef<() => void>(undefined)

  const drop = async () => {
    stopKeepAlive.current?.()
    const transport = transportRef.current
    transportRef.current = undefined
    await transport?.close()
  }

  useEffect(() => () => void drop(), [])

  const connect = async (open: () => Promise<Transport> | Transport) => {
    setLink({ phase: 'connecting', step: 'Waiting for you to pick a device' })
    try {
      const transport = await open()
      transportRef.current = transport
      setLink({ phase: 'connecting', step: 'Reading the node' })
      const snapshot = await readNode(transport)
      transport.onClose = (reason) => {
        void drop()
        setLink({ phase: 'idle', notice: reason })
      }
      stopKeepAlive.current = keepAlive(transport)
      const identity = identityOf(snapshot)
      // Names always come from the node just read, never from the one before.
      // The same node back from a factory reset gets what it had; any other node starts from what it reports.
      const kept = carried.current && sameNode(carried.current.node, identity) ? carried.current : undefined
      setNames(kept?.names ?? { longName: identity.longName, shortName: identity.shortName })
      setPlace(kept?.place ?? noPlace)
      setKeys(keysToPutBack(snapshot, kept?.keys))
      setResetFirst(false)
      setLink({ phase: 'ready', via: transport.label, snapshot, identity })
    } catch (e) {
      await drop()
      setLink({ phase: 'idle', notice: e instanceof ChooserCancelled ? undefined : errorText(e) })
    }
  }

  const write = async (settings: Settings) => {
    const transport = transportRef.current
    if (link.phase !== 'ready' || !transport) return
    const ready = link
    // The user may have disconnected, or connected again, while a message was awaited: then this write is over.
    const current = () => transportRef.current === transport
    try {
      if (resetFirst) {
        const { nodeNum, deviceId, publicKey, privateKey } = ready.identity
        const position = coordinatesOf(place) ?? ready.snapshot.position
        carried.current = {
          node: { nodeNum, deviceId },
          names,
          place: position ? placeOf(position) : noPlace,
          // A keypair still waiting to be put back from an earlier reset is the one to keep, not the node's present one.
          keys: keys ?? (publicKey && privateKey ? { publicKey, privateKey } : undefined),
        }
        const reset = resetStep()
        setLink({ ...ready, writing: { done: 0, total: 1, label: reset.label } })
        await writeNode(transport, nodeNum, [reset])
        if (!current()) return
        await drop()
        setLink({
          phase: 'idle',
          good: true,
          notice: `${names.shortName || ready.identity.nodeId} is being reset to factory settings and is restarting, which takes about half a minute. Connect it again to write your settings: its name, position and keys are put back then.`,
        })
        return
      }
      const steps = planFor(ready.snapshot, settings, names, coordinatesOf(place), keys)
      setLink({ ...ready, writing: { done: 0, total: steps.length, label: steps[0].label } })
      await writeNode(transport, ready.identity.nodeNum, steps, (done, label) => {
        if (current()) setLink({ ...ready, writing: { done, total: steps.length, label } })
      })
      // What was held for this node is on it now. What is held for another node stays.
      if (carried.current && sameNode(carried.current.node, ready.identity)) carried.current = undefined
      if (!current()) return
      await drop()
      setLink({
        phase: 'idle',
        good: true,
        notice: `Settings written to ${names.shortName || ready.identity.nodeId}. The node is restarting, which takes about half a minute. Connect it again to check the result, or connect the next node.`,
      })
    } catch (e) {
      if (!current()) return
      // The summary checks the plan before offering to write, so this is not expected: show the summary again.
      if (e instanceof CannotWrite) setLink(ready)
      else {
        await drop()
        setLink({ phase: 'idle', notice: errorText(e) })
      }
    }
  }

  const disconnect = async () => {
    await drop()
    setLink({ phase: 'idle' })
  }

  return (
    <>
      <Backdrop />
      <main>
        <header>
          <div className="head-row">
            <h1 className="brand" aria-label="868.no Configurator">
              <span className="brand-num">868</span>
              <span className="brand-tld">.no</span> Configurator
            </h1>
            <ThemeSwitch />
          </div>
          <p>Set up a Meshtastic node by answering a few questions. Its keys stay as they are, and so does its name unless you change it.</p>
        </header>

        {link.phase !== 'ready' && (
          <section aria-labelledby="connect-heading">
            <h2 id="connect-heading">Connect a node</h2>
            {!hasSerial && !hasBluetooth ? (
              <p className="notice">
                This browser cannot talk to a node. Use Chrome, Edge or Opera on a computer, or Chrome on Android, and open
                the page over https.
              </p>
            ) : (
              <>
                <div className="actions">
                  <button disabled={!hasSerial || link.phase === 'connecting'} onClick={() => connect(connectSerial)}>
                    Connect over USB
                  </button>
                  <button disabled={!hasBluetooth || link.phase === 'connecting'} onClick={() => connect(connectBluetooth)}>
                    Connect over Bluetooth
                  </button>
                  {demo && (
                    <button className="quiet" disabled={link.phase === 'connecting'} onClick={() => connect(connectDemo)}>
                      Use a simulated node
                    </button>
                  )}
                </div>
                {!hasSerial && <p className="hint">USB needs Chrome, Edge, Opera or Firefox on a computer.</p>}
                {!hasBluetooth && <p className="hint">Bluetooth needs Chrome, Edge or Opera. Firefox and Safari do not support it.</p>}
                {hasBluetooth && (
                  <p className="hint">A node accepts one Bluetooth connection at a time. Disconnect the phone app first.</p>
                )}
              </>
            )}
            <p className="status" role="status">
              {link.phase === 'connecting' && `${link.step}…`}
            </p>
            {link.phase === 'idle' && link.notice && (
              <p className={link.good ? 'notice good' : 'notice'} role={link.good ? 'status' : 'alert'}>
                {link.notice}
              </p>
            )}
          </section>
        )}

        {link.phase === 'ready' && (
          <>
            <NodeCard identity={link.identity} names={names} onNames={setNames} via={link.via} onDisconnect={disconnect} busy={link.writing !== undefined} />
            <PatchPicker
              identity={link.identity}
              snapshot={link.snapshot}
              names={names}
              place={place}
              onPlace={setPlace}
              keys={keys}
              resetFirst={resetFirst}
              onResetFirst={setResetFirst}
              selected={selected}
              onSelect={select}
              onWrite={write}
              writing={link.writing}
            />
          </>
        )}
      </main>
    </>
  )
}
