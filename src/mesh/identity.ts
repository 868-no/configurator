import { Mesh } from '@meshtastic/protobufs'
import type { NodeSnapshot } from './readNode'

/**
 * What makes a node this particular node on the mesh. Patches never carry
 * any of it: no set_owner, no security config.
 */
export interface Identity {
  nodeNum: number
  /** "!a1b2c3d4", the form shown in the apps. */
  nodeId: string
  longName: string
  shortName: string
  hardware?: string
  firmware?: string
  publicKey?: Uint8Array
  privateKey?: Uint8Array
  /**
   * pair: both keys read. public-only: the node withheld the private key.
   * unreadable: the node has keys but sent none (a locked-down build).
   * none: the node has no keypair (firmware without public-key crypto, or not generated yet).
   */
  keys: 'pair' | 'public-only' | 'unreadable' | 'none'
  /** Managed nodes silently ignore configuration writes from a local client. */
  managed: boolean
}

const key = (bytes: Uint8Array | undefined) => (bytes?.length === 32 ? bytes : undefined)

export function identityOf(snapshot: NodeSnapshot): Identity {
  const { myInfo, owner, metadata, config, lockdown } = snapshot
  const security = config.security
  const privateKey = key(security?.privateKey)
  const publicKey = key(security?.publicKey) ?? key(owner?.publicKey)
  const locked =
    lockdown !== undefined &&
    lockdown.state !== Mesh.LockdownStatus_State.DISABLED &&
    lockdown.state !== Mesh.LockdownStatus_State.UNLOCKED

  return {
    nodeNum: myInfo.myNodeNum,
    nodeId: '!' + myInfo.myNodeNum.toString(16).padStart(8, '0'),
    longName: owner?.longName ?? '',
    shortName: owner?.shortName ?? '',
    hardware: metadata ? Mesh.HardwareModel[metadata.hwModel]?.replaceAll('_', ' ') : undefined,
    firmware: metadata?.firmwareVersion || undefined,
    publicKey,
    privateKey,
    keys: privateKey && publicKey ? 'pair' : publicKey ? 'public-only' : locked || !security ? 'unreadable' : 'none',
    managed: security?.isManaged ?? false,
  }
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}
