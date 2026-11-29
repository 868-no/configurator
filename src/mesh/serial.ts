import { encodeFrame, FrameAssembler } from './framing'
import { ChooserCancelled, errorText, sleep, type Transport } from './transport'

// Ported from meshtastic/web main, WebSerialTransport.kt. See RESEARCH.md, "Web Serial".

const BUSY = /already open|failed to open serial port|access is denied/i

async function openWithRetry(port: SerialPort): Promise<void> {
  if (port.readable || port.writable) {
    await port.close().catch(() => {})
    await sleep(200)
  }
  for (const delay of [250, 500, 750, 0]) {
    try {
      await port.open({ baudRate: 115200, bufferSize: 65536 })
      return
    } catch (e) {
      const busy = e instanceof DOMException && (e.name === 'InvalidStateError' || BUSY.test(e.message))
      if (!busy || delay === 0) {
        throw new Error(
          busy
            ? 'The serial port is in use. Close other programs using it (another tab, the Meshtastic CLI, a serial monitor) and try again.'
            : `Could not open the serial port: ${errorText(e)}`,
          { cause: e },
        )
      }
      await sleep(delay)
    }
  }
}

function describe(port: SerialPort): string {
  const { usbVendorId, usbProductId } = port.getInfo()
  if (usbVendorId === undefined) return 'Serial port'
  const hex = (n: number | undefined) => (n ?? 0).toString(16).padStart(4, '0')
  return `USB serial ${hex(usbVendorId)}:${hex(usbProductId)}`
}

export async function connectSerial(): Promise<Transport> {
  let port: SerialPort
  try {
    port = await navigator.serial.requestPort()
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') throw new ChooserCancelled()
    throw e
  }
  await openWithRetry(port)
  // The web client's main branch asserts both lines; some USB stacks send nothing without DTR.
  await port.setSignals({ dataTerminalReady: true, requestToSend: true }).catch(() => {})

  let closing = false
  const reader = port.readable!.getReader()
  const writer = port.writable!.getWriter()

  const transport: Transport = {
    kind: 'serial',
    label: describe(port),
    onPacket: () => {},
    onClose: () => {},
    async send(payload) {
      await writer.write(encodeFrame(payload))
    },
    async close() {
      closing = true
      await reader.cancel().catch(() => {})
      await writer.close().catch(() => {})
      await port.close().catch(() => {})
    },
  }

  // Stale bytes and log text need no explicit drain: the assembler drops
  // everything outside a frame, and replies are matched by nonce.
  const assembler = new FrameAssembler((frame) => transport.onPacket(frame))
  void (async () => {
    let reason = 'The serial port closed.'
    try {
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        if (value) assembler.push(value)
      }
    } catch (e) {
      reason = `Serial connection lost: ${errorText(e)}`
    }
    if (closing) return
    closing = true
    reader.releaseLock()
    await writer.abort().catch(() => {})
    await port.close().catch(() => {})
    transport.onClose(reason)
  })()

  return transport
}
