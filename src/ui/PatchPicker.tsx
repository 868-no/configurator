import { useId, useState } from 'react'
import type { Identity } from '../mesh/identity'
import { sameNames, type Names } from '../mesh/names'
import { CannotWrite, planFor } from '../mesh/plan'
import type { NodeSnapshot } from '../mesh/readNode'
import { review } from '../patches/describe'
import { applied, baseFor, choose, compose, isLegacy, options, steps, type Patch, type Settings, type Step } from '../patches/patches'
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
  /** Ids of the chosen patches. */
  selected: ReadonlySet<string>
  onSelect: (selected: Set<string>) => void
  onWrite: (settings: Settings) => void
  /** Set while settings are being written. */
  writing?: Progress
  /** Why the last write did not start. */
  problem?: string
}

/**
 * The questions, one at a time, with the summary as the last step. It opens on
 * the first unanswered question, so with answers remembered from the previous
 * node it opens on the summary.
 */
export function PatchPicker(props: Props) {
  const { selected, onSelect, writing } = props
  const all = steps(selected)
  // Where the user asked to be. Ignored once that step is gone or out of reach.
  const [wanted, setWanted] = useState<string>()
  const sliderId = useId()
  const current = all.find((s) => s.id === wanted && s.open) ?? all.find((s) => s.open && !s.answer)!
  const index = all.indexOf(current)

  const pick = (patch: Patch) => {
    const next = choose(selected, patch)
    onSelect(next)
    const after = steps(next)
    setWanted(after[after.findIndex((s) => s.id === patch.group) + 1].id)
  }
  // Answers without moving on: for an answer that still has something to adjust.
  const stay = (patch: Patch) => {
    onSelect(choose(selected, patch))
    setWanted(patch.group)
  }
  const offered = current.group ? options(current.group, selected) : []
  // The steps of the question's slider, if it has one: together they are one answer.
  const scale = current.group?.slider ? offered.filter((p) => p.slide) : []
  const onScale = scale.find((p) => selected.has(p.id))

  return (
    <section aria-labelledby="step-heading">
      <ProgressChain steps={all} current={current} locked={writing !== undefined} onGo={setWanted} />
      {current.group ? (
        <>
          <h2 id="step-heading" className="ask">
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
                  <button aria-pressed={chosen} onClick={() => pick(patch)}>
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
        </>
      ) : (
        <Summary {...props} />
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

function Summary({ identity, snapshot, names, selected, onWrite, writing, problem }: Props) {
  const base = baseFor(identity.firmware)
  const settings = compose(selected, base)
  const lines = review(settings, snapshot)
  const notes = [...new Set(applied(selected).flatMap((p) => p.note ?? []))]
  const renamed = !sameNames(names, identity)
  const changes = lines.filter((l) => l.changes).length + (renamed ? 1 : 0)

  // Reasons the node cannot be written to at all, found before the user tries.
  let blocked = problem
  if (!base) blocked = 'This node did not report its firmware version, so the right radio settings for it are not known.'
  else if (!blocked) {
    try {
      planFor(snapshot, settings, names)
    } catch (e) {
      if (!(e instanceof CannotWrite)) throw e
      blocked = e.message
    }
  }

  return (
    <>
      <h2 id="step-heading" className="ask">
        {changes === 0 ? 'This node is set up' : 'What will be set'}
      </h2>
      {isLegacy(identity.firmware) && (
        <p className="notice">
          This node runs firmware older than 2.8, which does not have the Narrow Fast preset. The same radio settings are
          set by hand instead, and the primary channel is named NarrowFast.
        </p>
      )}
      <p className="count">
        {changes === 0
          ? 'It already has every setting below. There is nothing to write.'
          : `${changes} of ${lines.length + (renamed ? 1 : 0)} settings will change. The rest are already as they should be.`}
      </p>
      <ul className="summary">
        {renamed && <li className="changes">Name {names.shortName}, {names.longName}</li>}
        {lines.map((line) => (
          <li key={line.text} className={line.changes ? 'changes' : 'same'}>
            {line.text}
          </li>
        ))}
      </ul>
      {settings.position?.fixedPosition && !snapshot.located && (
        <p className="notice">
          This node has no position yet, so it will have nothing to report. Give it one in the Meshtastic app, under
          Position, either before or after writing.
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
      <div className="actions write">
        <button className="primary" disabled={blocked !== undefined || changes === 0 || writing !== undefined} onClick={() => onWrite(settings)}>
          Write to node
        </button>
        <p className="status" role="status">
          {writing && `Writing: ${writing.label} (${Math.min(writing.done + 1, writing.total)} of ${writing.total})…`}
        </p>
      </div>
      <p className="hint">
        Writing restarts the node. Its keys stay as they are{renamed ? '' : ', and so does its name'}. Your answers are remembered in
        this browser for the next node.
      </p>
    </>
  )
}
