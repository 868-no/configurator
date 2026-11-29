import { restore } from './patches'

// The answers are kept in this browser, so the next node can be set up the
// same way without answering again. Only answers are kept: never anything read
// from a node (names, keys), which always comes from the node connected now.

const KEY = '868configurator.answers'

/** The answers from last time, minus any that no longer exist or no longer fit together. */
export function loadAnswers(): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return restore(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set() // storage blocked or holding something else: start unanswered
  }
}

export function saveAnswers(selected: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...selected]))
  } catch {
    // Storage blocked or full: the answers just last for this visit.
  }
}
