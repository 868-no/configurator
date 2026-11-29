/**
 * A link to one node. Carries whole encoded protobufs: `send` takes one
 * ToRadio, `onPacket` delivers one FromRadio.
 */
export interface Transport {
  readonly kind: 'serial' | 'bluetooth' | 'demo'
  /** What the user picked, for display. */
  readonly label: string
  onPacket: (payload: Uint8Array) => void
  /** Called once when the link ends for any reason other than our own close(). */
  onClose: (reason: string) => void
  send(payload: Uint8Array): Promise<void>
  close(): Promise<void>
}

/** The user dismissed the browser's device chooser. Not an error. */
export class ChooserCancelled extends Error {
  constructor() {
    super('No device selected')
  }
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

export const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e))
