import { useEffect, useRef, useState } from 'react'
import { connectBluetooth } from '../mesh/bluetooth'
import { connectDemo } from '../mesh/demo'
import { identityOf, type Identity } from '../mesh/identity'
import type { Names } from '../mesh/names'
import { keepAlive, readNode, type NodeSnapshot } from '../mesh/readNode'
import { connectSerial } from '../mesh/serial'
import { ChooserCancelled, errorText, type Transport } from '../mesh/transport'
import { loadAnswers, saveAnswers } from '../patches/remember'
import { CannotWrite, planFor } from '../mesh/plan'
import { writeNode } from '../mesh/write'
import type { Settings } from '../patches/patches'
import { Backdrop } from './Backdrop'
import { NodeCard } from './NodeCard'
import { PatchPicker, type Progress } from './PatchPicker'
import { ThemeSwitch } from './ThemeSwitch'

type Link =
  | { phase: 'idle'; notice?: string; good?: boolean }
  | { phase: 'connecting'; step: string }
  | { phase: 'ready'; via: string; snapshot: NodeSnapshot; identity: Identity; writing?: Progress; problem?: string }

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
      setNames({ longName: identity.longName, shortName: identity.shortName })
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
    try {
      const steps = planFor(ready.snapshot, settings, names)
      setLink({ ...ready, problem: undefined, writing: { done: 0, total: steps.length, label: steps[0].label } })
      await writeNode(transport, ready.identity.nodeNum, steps, (done, label) =>
        setLink({ ...ready, problem: undefined, writing: { done, total: steps.length, label } }),
      )
      await drop()
      setLink({
        phase: 'idle',
        good: true,
        notice: `Settings written to ${names.shortName || ready.identity.nodeId}. The node is restarting, which takes about half a minute. Connect it again to check the result, or connect the next node.`,
      })
    } catch (e) {
      // The link may be gone (then there is nothing to show the node with) or still up.
      if (transportRef.current === transport && e instanceof CannotWrite) setLink({ ...ready, problem: errorText(e) })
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
            <NodeCard identity={link.identity} names={names} onNames={setNames} via={link.via} onDisconnect={disconnect} />
            <PatchPicker
              identity={link.identity}
              snapshot={link.snapshot}
              names={names}
              selected={selected}
              onSelect={select}
              onWrite={write}
              writing={link.writing}
              problem={link.problem}
            />
          </>
        )}
      </main>
    </>
  )
}
