import { ChooserCancelled, errorText, sleep, type Transport } from './transport'

// Ported from meshtastic/web main, WebBluetoothTransport.kt. UUIDs from
// firmware src/BluetoothCommon.h. See RESEARCH.md, "Web Bluetooth".

const SERVICE = '6ba1b218-15a8-461f-9fa8-5dcae273eafd'
const TO_RADIO = 'f75c76d2-129e-4dad-a1dd-7866124401e7'
const FROM_RADIO = '2c55e69e-4993-11ed-b878-0242ac120002'
const FROM_NUM = 'ed9da18c-a800-4f66-a670-aa7547e34453'

const TRANSIENT = /connection attempt failed|gatt/i

async function connectGatt(device: BluetoothDevice): Promise<BluetoothRemoteGATTServer> {
  try {
    return await device.gatt!.connect()
  } catch (e) {
    const transient = e instanceof DOMException && (e.name === 'NetworkError' || TRANSIENT.test(e.message))
    if (!transient) throw e
    await sleep(750)
    return await device.gatt!.connect()
  }
}

export async function connectBluetooth(): Promise<Transport> {
  let device: BluetoothDevice
  try {
    device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'NotFoundError') throw new ChooserCancelled()
    throw e
  }

  let toRadio: BluetoothRemoteGATTCharacteristic
  let fromRadio: BluetoothRemoteGATTCharacteristic
  let fromNum: BluetoothRemoteGATTCharacteristic
  try {
    const gatt = await connectGatt(device)
    const service = await gatt.getPrimaryService(SERVICE)
    toRadio = await service.getCharacteristic(TO_RADIO)
    fromRadio = await service.getCharacteristic(FROM_RADIO)
    fromNum = await service.getCharacteristic(FROM_NUM)
  } catch (e) {
    device.gatt?.disconnect()
    throw new Error(
      `Could not connect over Bluetooth: ${errorText(e)}. A node accepts one Bluetooth connection at a time, so disconnect the phone app first, and complete pairing if your system asks for a PIN.`,
      { cause: e },
    )
  }

  let closing = false
  // Chrome rejects overlapping GATT operations on one device, so run them one at a time.
  let queue: Promise<unknown> = Promise.resolve()
  const exclusive = <T>(op: () => Promise<T>): Promise<T> => {
    const run = queue.then(op, op)
    queue = run.catch(() => {})
    return run
  }

  const transport: Transport = {
    kind: 'bluetooth',
    label: device.name ?? 'Bluetooth node',
    onPacket: () => {},
    onClose: () => {},
    async send(payload) {
      const bytes = payload as Uint8Array<ArrayBuffer> // toBinary allocates a plain ArrayBuffer
      await exclusive(() =>
        toRadio.writeValueWithResponse ? toRadio.writeValueWithResponse(bytes) : toRadio.writeValue(bytes),
      )
      void drain()
    },
    close() {
      closing = true
      device.gatt?.disconnect()
      return Promise.resolve()
    },
  }

  // Each read returns one FromRadio; an empty read means the queue is empty.
  const drain = () =>
    exclusive(async () => {
      while (!closing) {
        const value = await fromRadio.readValue()
        if (value.byteLength === 0) break
        transport.onPacket(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice())
      }
    }).catch(() => {
      // A failed read means the link is going down; gattserverdisconnected reports it.
    })

  device.addEventListener('gattserverdisconnected', () => {
    if (closing) return
    closing = true
    transport.onClose('The Bluetooth connection dropped.')
  })
  fromNum.addEventListener('characteristicvaluechanged', () => void drain())
  try {
    await exclusive(() => fromNum.startNotifications())
  } catch (e) {
    // No transport is handed back, so nothing else would ever close this link.
    await transport.close()
    throw e
  }
  // Deliver anything already queued once the caller has attached onPacket.
  queueMicrotask(() => void drain())

  return transport
}
