import { Config } from '@meshtastic/protobufs'
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { Identity } from '../mesh/identity'
import type { Names } from '../mesh/names'
import { coordinatesOf, formatCoordinates, validatePlace, type Place } from '../mesh/place'
import { CannotWrite, changesFor, planFor, type KeyPair } from '../mesh/plan'
import type { NodeSnapshot } from '../mesh/readNode'
import { review } from '../patches/describe'
import { applied, baseFor, choose, compose, fitted, isLegacy, options, steps, type Hardware, type Patch, type Settings, type Step } from '../patches/patches'
import { Graphic } from './Graphic'

/** How far a write has come. */
export interface Progress {
  done: number
  total: number
  label: string
}

interface Props {
  identity: Identity
  /** What the node reported when it was connected. */
  snapshot: NodeSnapshot
  names: Names
  /** Where a fixed node is mounted, as typed. Empty keeps the position the node has. */
  place: Place
  onPlace: (place: Place) => void
  /** The keypair the node had before a factory reset, when it came back with another one. */
  keys?: KeyPair
  /** Reset the node to factory settings instead of writing: the settings are written when it is connected again. */
  resetFirst: boolean
  onResetFirst: (on: boolean) => void
  /** Ids of the chosen patches. */
  selected: ReadonlySet<string>
  onSelect: (selected: Set<string>) => void
  onWrite: (settings: Settings) => void
  /** Set while settings are being written. */
  writing?: Progress
}

/**
 * The questions, one at a time, with the summary as the last step. It opens on
 * the first unanswered question, so with answers remembered from the previous
 * node it opens on the summary.
 */
export function PatchPicker(props: Props) {
  const { onSelect, writing } = props
  // A node that cannot do what a question is about is not asked it: the answers count as fitted to its hardware.
  const hardware = hardwareOf(props.snapshot)
  const selected = fitted(props.selected, hardware)
  const all = steps(selected, hardware)
  // Where the user asked to be. Ignored once that step is gone or out of reach.
  const [wanted, setWanted] = useState<string>()
  const sliderId = useId()
  const current = all.find((s) => s.id === wanted && s.open) ?? all.find((s) => s.open && !s.answer)!
  const index = all.indexOf(current)

  const pick = (patch: Patch) => {
    // The answers as given are what is kept and remembered, not their fitted form.
    const next = choose(props.selected, patch)
    onSelect(next)
    const after = steps(fitted(next, hardware), hardware)
    setWanted(after[after.findIndex((s) => s.id === patch.group) + 1].id)
  }
  // Answers without moving on: for an answer that still has something to adjust.
  const stay = (patch: Patch) => {
    onSelect(choose(props.selected, patch))
    setWanted(patch.group)
  }
  // A node that stays put is asked where it is mounted on the step that says so (Group.coordinates).
  const fixed = compose(selected).position?.fixedPosition === true
  const asksPlace = current.group?.coordinates === true && fixed
  // The question changes under the user's hands: move focus to it, so it is read out and the keyboard starts there.
  const heading = useRef<HTMLHeadingElement>(null)
  const shown = useRef(current.id)
  useEffect(() => {
    if (shown.current === current.id) return
    shown.current = current.id
    heading.current?.focus()
  }, [current.id])
  const offered = current.group ? options(current.group, selected) : []
  // The steps of the question's slider, if it has one: together they are one answer.
  const scale = current.group?.slider ? offered.filter((p) => p.slide) : []
  const onScale = scale.find((p) => selected.has(p.id))

  return (
    <section aria-labelledby="step-heading">
      {isLegacy(props.identity.firmware) && (
        <p className="notice info" role="status">
          This node runs firmware older than 2.8. Update it if you can: newer firmware has the Narrow Fast preset built
          in. Until then the same radio settings are set by hand, and the primary channel is named NarrowFast.
        </p>
      )}
      <ProgressChain steps={all} current={current} locked={writing !== undefined} onGo={setWanted} />
      {current.group ? (
        <>
          <h2 id="step-heading" className="ask" tabIndex={-1} ref={heading}>
            {current.group.question}
          </h2>
          {current.group.help && <p className="help">{current.group.help}</p>}
          <ul className="options">
            {current.group.slider && scale.length > 0 && (
              <li className={onScale ? 'chosen' : undefined}>
                <button
                  aria-pressed={onScale !== undefined}
                  onClick={() => (onScale ? pick(onScale) : stay(scale.find((p) => p.id === current.group?.slider?.start) ?? scale[0]))}
                >
                  <Graphic name={current.group.slider.graphic} />
                  <span className="text">
                    <strong>{current.group.slider.name}</strong>
                    <span>{current.group.slider.description}</span>
                  </span>
                </button>
                {onScale && (
                  <div className="slide">
                    <label htmlFor={sliderId}>{current.group.slider.label}</label>
                    <output htmlFor={sliderId}>{onScale.slide}</output>
                    <input
                      id={sliderId}
                      type="range"
                      min={0}
                      max={scale.length - 1}
                      step={1}
                      value={scale.indexOf(onScale)}
                      aria-valuetext={onScale.slide}
                      onChange={(e) => stay(scale[Number(e.target.value)])}
                    />
                  </div>
                )}
              </li>
            )}
            {offered.filter((p) => !scale.includes(p)).map((patch) => {
              const chosen = selected.has(patch.id)
              return (
                <li key={patch.id} className={chosen ? 'chosen' : undefined}>
                  {/* With more to fill in on this step, an answer does not move on by itself: Next does. */}
                  <button aria-pressed={chosen} onClick={() => (asksPlace && !chosen ? stay(patch) : pick(patch))}>
                    <Graphic name={patch.graphic} />
                    <span className="text">
                      <strong>{patch.name}</strong>
                      <span>{patch.description}</span>
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {asksPlace && <PlaceFields snapshot={props.snapshot} place={props.place} onPlace={props.onPlace} />}
        </>
      ) : (
        <Summary {...props} selected={selected} heading={heading} />
      )}
      <div className="actions steps-nav">
        {index > 0 && (
          <button className="quiet" disabled={writing !== undefined} onClick={() => setWanted(all[index - 1].id)}>
            Back
          </button>
        )}
        {current.answer && <button onClick={() => setWanted(all[index + 1].id)}>Next</button>}
        {!current.group && (
          <button
            className="quiet"
            disabled={writing !== undefined}
            onClick={() => {
              onSelect(new Set())
              setWanted(undefined)
            }}
          >
            Start over
          </button>
        )}
      </div>
    </section>
  )
}

/** Where a node that stays put is mounted: two fields, empty to keep the position it has. */
function PlaceFields({ snapshot, place, onPlace }: Pick<Props, 'snapshot' | 'place' | 'onPlace'>) {
  const problems = validatePlace(place)
  return (
    <fieldset className="place">
      <legend>Where it is mounted</legend>
      <p>
        {snapshot.position
          ? `The node has a position: ${formatCoordinates(snapshot.position)}. Leave the fields empty to keep it, or enter a new one.`
          : 'This node has no position yet, so it has nothing to report. Enter where it is mounted, in decimal degrees.'}
      </p>
      {(['latitude', 'longitude'] as const).map((field) => (
        <label key={field}>
          <span>{field === 'latitude' ? 'Latitude' : 'Longitude'}</span>
          <input
            value={place[field]}
            onChange={(e) => onPlace({ ...place, [field]: e.target.value })}
            inputMode="decimal"
            placeholder={field === 'latitude' ? '59.9139' : '10.7522'}
            aria-invalid={problems[field] !== undefined}
            aria-describedby={`${field}-help`}
            autoComplete="off"
          />
          <small id={`${field}-help`} className={problems[field] ? 'problem' : undefined}>
            {problems[field] ?? (field === 'latitude' ? 'North is positive.' : 'East is positive.')}
          </small>
        </label>
      ))}
      <p className="hint">
        The node keeps the exact position. Others see it only as roughly as it is shared, and never when it is not
        shared.
      </p>
    </fieldset>
  )
}

/** What the node's hardware can do. A node that did not say is taken to be capable. */
function hardwareOf(snapshot: NodeSnapshot): Hardware {
  const { metadata } = snapshot
  return { network: metadata === undefined || metadata.hasWifi || metadata.hasEthernet }
}

/** The steps as a chain of nodes: answered ones show their answer and can be returned to. */
function ProgressChain({ steps, current, locked, onGo }: { steps: Step[]; current: Step; locked: boolean; onGo: (id: string) => void }) {
  return (
    <nav className="progress" aria-label="Progress">
      <ol>
        {steps.map((step) => {
          const here = step === current
          const state = here ? 'here' : step.answer ? 'done' : 'todo'
          return (
            <li key={step.id} className={state}>
              <button
                disabled={!step.open || locked}
                aria-current={here ? 'step' : undefined}
                title={step.answer ? `${step.label}: ${step.answer.name}` : step.label}
                onClick={() => onGo(step.id)}
              >
                <span className="dot">
                  {step.answer ? (
                    <Graphic name={step.answer.graphic} />
                  ) : step.group ? null : (
                    <svg className="graphic" viewBox="0 0 48 48" aria-hidden="true">
                      <path d="M10 25l9 9 19-21" />
                    </svg>
                  )}
                </span>
                <span className="label">{step.label}</span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function Summary({ identity, snapshot, names, place, keys, resetFirst, onResetFirst, selected, onWrite, writing, heading }: Props & { heading: RefObject<HTMLHeadingElement | null> }) {
  const base = baseFor(identity.firmware)
  const settings = compose(selected, base)
  const lines = review(settings, snapshot)
  const notes = [...new Set(applied(selected).flatMap((p) => p.note ?? []))]
  // A node that stays put can be told where it is. Typed coordinates count only for such a node.
  const fixed = settings.position?.fixedPosition === true
  const typed = fixed ? coordinatesOf(place) : undefined
  const placeProblems = fixed ? validatePlace(place) : {}
  // What writing changes besides the settings: the same facts the plan acts on.
  const { back, renamed, remarked, unmessagable, moved } = changesFor(snapshot, settings, names, typed, keys)
  // Lines shown beside the settings, and how many of them are changes.
  const extra = (back ? 1 : 0) + (renamed ? 1 : 0) + (moved ? 1 : 0) + (unmessagable === undefined ? 0 : 1)
  const changes = lines.filter((l) => l.changes).length + (back ? 1 : 0) + (renamed ? 1 : 0) + (moved ? 1 : 0) + (remarked ? 1 : 0)
  const { lora, network, bluetooth } = snapshot.config
  const connected = (network?.wifiEnabled && network.wifiSsid !== '') || network?.ethEnabled
  const noNetwork = !hardwareOf(snapshot).network

  // Reasons the node cannot be written to at all, found before the user tries.
  let blocked: string | undefined
  if (!base) blocked = 'This node did not report its firmware version, so the right radio settings for it are not known.'
  else if (Object.keys(placeProblems).length > 0) blocked = 'The position entered under Sharing is not valid. Correct it there, or empty both fields to leave it as it is.'
  else {
    try {
      planFor(snapshot, settings, names, typed, keys)
    } catch (e) {
      if (!(e instanceof CannotWrite)) throw e
      blocked = e.message
    }
  }

  return (
    <>
      <h2 id="step-heading" className="ask" tabIndex={-1} ref={heading}>
        {changes === 0 ? 'This node is set up' : 'What will be set'}
      </h2>
      <p className="count">
        {changes === 0
          ? 'It already has every setting below. There is nothing to write.'
          : `${changes} of ${lines.length + extra} settings will change. The rest are already as they should be.`}
      </p>
      <ul className="summary">
        {back && <li className="changes">Keys put back as they were before the reset</li>}
        {renamed && <li className="changes">Name {names.shortName}, {names.longName}</li>}
        {moved && <li className="changes">Position {formatCoordinates(moved)}</li>}
        {unmessagable !== undefined && (
          <li className={remarked ? 'changes' : 'same'}>{unmessagable ? 'Does not take direct messages' : 'Takes direct messages'}</li>
        )}
        {lines.map((line) => (
          <li key={line.text} className={line.changes ? 'changes' : 'same'}>
            {line.text}
          </li>
        ))}
      </ul>
      {fixed && !snapshot.position && !typed && (
        <p className="notice info">
          This node has no position, so it has nothing to report. Enter where it is mounted under Sharing.
        </p>
      )}
      {noNetwork && fixed && (
        <p className="notice info">
          This node has neither Wi-Fi nor Ethernet, so it was not asked about Internet access: it is set up to talk
          over radio only.
        </p>
      )}
      {settings.mqtt?.enabled && !connected && (
        <p className="notice info">
          To reach the server, this node needs an Internet connection of its own, and none is set up on it. This tool
          does not do that: enter the Wi-Fi name and password in the Meshtastic app, under Network.
        </p>
      )}
      {lora?.txEnabled === false && (
        <p className="notice info">
          Transmitting is switched off on this node, so it only listens. That is left as it is. To let it send, turn
          Transmit on in the Meshtastic app, under LoRa.
        </p>
      )}
      {bluetooth?.enabled && bluetooth.mode === Config.Config_BluetoothConfig_PairingMode.FIXED_PIN && (
        <p className="notice info">
          Bluetooth on this node uses a fixed PIN{bluetooth.fixedPin === 123456 ? ', and it is the default one' : ''}.
          Anyone within range who knows the PIN can change the node's settings. Consider a random PIN, or one of your
          own, in the Meshtastic app under Bluetooth.
        </p>
      )}
      {notes.map((note) => (
        <p key={note} className="notice info">
          {note}
        </p>
      ))}
      {blocked && (
        <p className="notice" role="alert">
          {blocked}
        </p>
      )}
      <label className="reset">
        <input
          type="checkbox"
          checked={resetFirst}
          disabled={identity.keys !== 'pair' || writing !== undefined}
          onChange={(e) => onResetFirst(e.target.checked)}
        />
        <span className="text">
          <strong>Reset to factory settings first</strong>
          <span>
            For a node whose history you do not know: clears everything this tool does not set. It erases the list of
            known nodes and favourites, Wi-Fi and Bluetooth settings (the Bluetooth PIN returns to the default), remote
            admin keys, messages, and any hardware settings changed by hand. The name, the position and the keys are
            put back when you connect the node again to write these settings. A node with a touchscreen comes back with
            Bluetooth switched off: connect it with USB, or turn Bluetooth on again on its screen.
          </span>
          {identity.keys !== 'pair' && <span>Not available: this node did not hand over its private key, so it could not be put back.</span>}
        </span>
      </label>
      <div className="actions write">
        <button
          className="primary"
          disabled={blocked !== undefined || writing !== undefined || (changes === 0 && !resetFirst)}
          onClick={() => onWrite(settings)}
        >
          {resetFirst ? 'Reset to factory settings' : 'Write to node'}
        </button>
        <p className="status" role="status">
          {writing && (writing.total === 1 ? `${writing.label}…` : `Writing: ${writing.label} (${Math.min(writing.done + 1, writing.total)} of ${writing.total})…`)}
        </p>
      </div>
      <p className="hint">
        Writing restarts the node. {back ? 'Its keys are put back as they were before the reset' : 'Its keys stay as they are'}
        {renamed ? '' : ', and so does its name'}. Your answers are remembered in
        this browser for the next node; names and positions are not.
      </p>
    </>
  )
}
