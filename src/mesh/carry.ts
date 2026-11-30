import { sameNode, type Identity } from './identity'
import type { Names } from './names'
import type { Place } from './place'
import type { KeyPair } from './plan'

// What a factory reset takes from a node, held so it can be put back when the
// same node is connected again: its names, its position and its keypair.
// Several nodes can be between their reset and their next connection at once,
// so each has its own entry. Held in memory only, never stored.

type NodeRef = Pick<Identity, 'nodeNum' | 'deviceId'>

export interface Carried {
  node: NodeRef
  names: Names
  place: Place
  keys?: KeyPair
}

/** The list with this entry in it, replacing what was held for the same node. */
export const hold = (all: readonly Carried[], entry: Carried): Carried[] => [...release(all, entry.node), entry]

/** What is held for this node, if anything. */
export const heldFor = (all: readonly Carried[], node: NodeRef): Carried | undefined => all.find((c) => sameNode(c.node, node))

/** The list without what was held for this node: it has been put back. */
export const release = (all: readonly Carried[], node: NodeRef): Carried[] => all.filter((c) => !sameNode(c.node, node))
