import { useState, type FormEvent } from 'react'
import { toBase64, type Identity } from '../mesh/identity'
import { LONG_NAME_BYTES, SHORT_NAME_BYTES, sameNames, utf8Length, validateNames, type Names } from '../mesh/names'

const keyNotes: Record<Exclude<Identity['keys'], 'pair'>, string> = {
  'public-only': 'The node did not hand over its private key. It stays on the node and is not changed.',
  unreadable: 'The node did not share its keys, which a locked node does until it is unlocked. They stay on the node and are not changed.',
  none: 'This node has no keypair yet. Its firmware may not support encrypted direct messages.',
}

interface Props {
  identity: Identity
  /** The names the node will have after the configuration is written. */
  names: Names
  onNames: (names: Names) => void
  via: string
  onDisconnect: () => void
  /** A write is under way: the node must not be disconnected or renamed in the middle of it. */
  busy?: boolean
}

export function NodeCard({ identity, names, onNames, via, onDisconnect, busy = false }: Props) {
  const [showPrivate, setShowPrivate] = useState(false)
  const [editing, setEditing] = useState(false)
  const { publicKey, privateKey } = identity
  const renamed = !sameNames(names, identity)

  return (
    <section aria-labelledby="node-heading" className="node">
      <div className="node-head">
        <span className="tag" title="Short name">
          {names.shortName || '?'}
        </span>
        <div>
          <h2 id="node-heading">{names.longName || 'Unnamed node'}</h2>
          <p className="meta">
            {[identity.nodeId, identity.hardware, identity.firmware && `firmware ${identity.firmware}`]
              .filter(Boolean)
              .join(', ')}
          </p>
        </div>
        <button className="quiet" disabled={busy} onClick={onDisconnect}>
          Disconnect
        </button>
      </div>

      {editing && !busy ? (
        <NameForm
          initial={names}
          onCancel={() => setEditing(false)}
          onSave={(next) => {
            onNames(next)
            setEditing(false)
          }}
        />
      ) : (
        <p className="rename">
          {renamed && (
            <span>
              New name, not on the node yet. It is still called {identity.shortName || '?'},{' '}
              {identity.longName || 'unnamed'}.
            </span>
          )}
          <button className="link" disabled={busy} onClick={() => setEditing(true)}>
            Change name
          </button>
          {renamed && (
            <button className="link" disabled={busy} onClick={() => onNames({ longName: identity.longName, shortName: identity.shortName })}>
              Keep the current name
            </button>
          )}
        </p>
      )}

      <dl>
        <dt>Public key</dt>
        <dd>{publicKey ? <code>{toBase64(publicKey)}</code> : 'Not read'}</dd>
        <dt>Private key</dt>
        <dd>
          {privateKey ? (
            <>
              <code>{showPrivate ? toBase64(privateKey) : 'Read from the node, hidden'}</code>{' '}
              <button className="link" aria-pressed={showPrivate} onClick={() => setShowPrivate(!showPrivate)}>
                {showPrivate ? 'Hide' : 'Show'}
              </button>
            </>
          ) : (
            'Not read'
          )}
        </dd>
        <dt>Connected by</dt>
        <dd>{via}</dd>
      </dl>

      <p className="kept">
        {identity.keys === 'pair'
          ? 'The keys are never changed, and the name only changes if you change it here. The node keeps its identity.'
          : keyNotes[identity.keys]}
      </p>
      {identity.managed && (
        <p className="notice" role="alert">
          This node is in managed mode and ignores configuration sent over USB or Bluetooth. Turn managed mode off with
          remote admin before configuring it here.
        </p>
      )}
    </section>
  )
}

function NameForm({ initial, onSave, onCancel }: { initial: Names; onSave: (names: Names) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(initial)
  const problems = validateNames(draft)
  const valid = Object.keys(problems).length === 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (valid) onSave({ longName: draft.longName.trim(), shortName: draft.shortName.trim() })
  }

  const field = (name: keyof Names, label: string, limit: number, hint: string) => (
    <label className={name}>
      <span>{label}</span>
      <input
        value={draft[name]}
        onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
        aria-invalid={problems[name] !== undefined}
        aria-describedby={`${name}-help`}
        autoComplete="off"
        spellCheck={false}
        autoFocus={name === 'shortName'}
      />
      <small id={`${name}-help`} className={problems[name] ? 'problem' : undefined}>
        {problems[name] ?? `${hint} ${utf8Length(draft[name])} of ${limit} bytes used.`}
      </small>
    </label>
  )

  return (
    <form className="names" onSubmit={submit}>
      {field('shortName', 'Short name', SHORT_NAME_BYTES, 'Shown on maps and in lists.')}
      {field('longName', 'Long name', LONG_NAME_BYTES, 'The full name others see.')}
      <div className="actions">
        <button type="submit" disabled={!valid}>
          Use this name
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}
