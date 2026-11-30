import { Mesh } from '@meshtastic/protobufs'
import type { NodeSnapshot } from './readNode'

/**
 * What makes a node this particular node on the mesh. Patches never carry
 * any of it: no names, no keys.
 */
export interface Identity {
  nodeNum: number
  /**
   * The hardware's own id, as hex, where the node reports one. Unlike the node
   * number, which firmware 2.8 derives from the public key, it survives a new keypair.
   */
  deviceId?: string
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
    deviceId: myInfo.deviceId.length > 0 ? Array.from(myInfo.deviceId, (b) => b.toString(16).padStart(2, '0')).join('') : undefined,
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

/**
 * Whether two readings are of the same physical node. The hardware id decides
 * where both have one; the node number otherwise (it changes with the keypair).
 */
export function sameNode(a: Pick<Identity, 'nodeNum' | 'deviceId'>, b: Pick<Identity, 'nodeNum' | 'deviceId'>): boolean {
  return a.deviceId !== undefined && b.deviceId !== undefined ? a.deviceId === b.deviceId : a.nodeNum === b.nodeNum
}

export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}
