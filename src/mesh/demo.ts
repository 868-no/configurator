import { create, fromBinary, toBinary, type MessageInitShape } from '@bufbuild/protobuf'
import { Admin, Channel, Config, Mesh, ModuleConfig, Portnums } from '@meshtastic/protobufs'
import type { Transport } from './transport'

// A simulated node for working on the app without hardware (open the app with
// ?demo) and for tests. It answers a config read the way the firmware does,
// and takes settings the way the firmware does, including the parts that are
// easy to get wrong: nothing is kept until the commit, a managed node ignores
// everything, a new region turns "ignore MQTT" on and resets the MQTT topic, and
// a channel with a public key does not get a position finer than 15 bits.

export const DEMO_NODE_NUM = 0x8a3f21c4
export const DEMO_PUBLIC_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff)
export const DEMO_PRIVATE_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff)

type FromRadioInit = MessageInitShape<typeof Mesh.FromRadioSchema>['payloadVariant']

interface DemoState {
  firmware: string
  owner: Mesh.User
  /** The node knows where it is. */
  located: boolean
  device: Config.Config_DeviceConfig
  position: Config.Config_PositionConfig
  lora: Config.Config_LoRaConfig
  security: Config.Config_SecurityConfig
  telemetry: ModuleConfig.ModuleConfig_TelemetryConfig
  mqtt: ModuleConfig.ModuleConfig_MQTTConfig
  channels: Channel.Channel[]
}

const fresh = (): DemoState => ({
  firmware: '2.8.2.d5f1619',
  owner: create(Mesh.UserSchema, {
    id: '!8a3f21c4',
    longName: 'Vettakollen Nord',
    shortName: 'VKN',
    hwModel: Mesh.HardwareModel.HELTEC_V3,
    publicKey: DEMO_PUBLIC_KEY,
  }),
  located: true,
  device: create(Config.Config_DeviceConfigSchema, { role: Config.Config_DeviceConfig_Role.CLIENT, nodeInfoBroadcastSecs: 10800 }),
  position: create(Config.Config_PositionConfigSchema, { positionBroadcastSecs: 900, positionBroadcastSmartEnabled: true }),
  // A node as it comes from an older Norwegian setup: wide region, a frequency override, a private channel.
  lora: create(Config.Config_LoRaConfigSchema, {
    region: Config.Config_LoRaConfig_RegionCode.EU_868,
    usePreset: true,
    hopLimit: 3,
    txEnabled: true,
    overrideFrequency: 869.618,
    ignoreMqtt: true,
  }),
  security: create(Config.Config_SecurityConfigSchema, { publicKey: DEMO_PUBLIC_KEY, privateKey: DEMO_PRIVATE_KEY, serialEnabled: true }),
  telemetry: create(ModuleConfig.ModuleConfig_TelemetryConfigSchema, { deviceUpdateInterval: 1800, deviceTelemetryEnabled: true }),
  mqtt: create(ModuleConfig.ModuleConfig_MQTTConfigSchema, { address: 'mqtt.meshtastic.org', root: 'msh/EU_868' }),
  channels: Array.from({ length: 8 }, (_, index) =>
    create(
      Channel.ChannelSchema,
      index === 0
        ? { index, role: Channel.Channel_Role.PRIMARY, settings: { psk: new Uint8Array([1]) } }
        : index === 1
          ? { index, role: Channel.Channel_Role.SECONDARY, settings: { name: 'Hytta', psk: new Uint8Array(16).fill(7) } }
          : { index, role: Channel.Channel_Role.DISABLED },
    ),
  ),
})

/** The simulated node. It outlives connections, like a real one; tests reset it. */
export let demoNode = fresh()
/** The admin messages the node has been sent since the last reset, by kind. */
export let demoLog: string[] = []

export function resetDemo(change: Partial<DemoState> = {}): void {
  demoNode = { ...fresh(), ...change }
  demoLog = []
}

function configRead(node: DemoState, nonce: number): FromRadioInit[] {
  const config = (payloadVariant: Config.Config['payloadVariant']): FromRadioInit => ({ case: 'config', value: { payloadVariant } })
  const moduleConfig = (payloadVariant: ModuleConfig.ModuleConfig['payloadVariant']): FromRadioInit => ({
    case: 'moduleConfig',
    value: { payloadVariant },
  })
  return [
    { case: 'myInfo', value: { myNodeNum: DEMO_NODE_NUM, pioEnv: 'heltec-v3' } },
    {
      case: 'nodeInfo',
      value: { num: DEMO_NODE_NUM, user: node.owner, position: node.located ? { latitudeI: 599_800_000, longitudeI: 106_700_000 } : undefined },
    },
    { case: 'metadata', value: { firmwareVersion: node.firmware, hwModel: Mesh.HardwareModel.HELTEC_V3, hasBluetooth: true, hasPKC: true } },
    config({ case: 'device', value: node.device }),
    config({ case: 'position', value: node.position }),
    config({ case: 'lora', value: node.lora }),
    config({ case: 'security', value: node.security }),
    moduleConfig({ case: 'telemetry', value: node.telemetry }),
    moduleConfig({ case: 'mqtt', value: node.mqtt }),
    ...node.channels.map((value): FromRadioInit => ({ case: 'channel', value })),
    // Another node from the mesh: must not be mistaken for the owner.
    { case: 'nodeInfo', value: { num: 0x11223344, user: { longName: 'Someone Else', shortName: 'ELSE' } } },
    { case: 'configCompleteId', value: nonce },
  ]
}

/** Applies one admin message to `node`, as AdminModule.cpp does. Returns the routing error to answer with. */
function apply(node: DemoState, message: Admin.AdminMessage): Mesh.Routing_Error {
  const v = message.payloadVariant
  switch (v.case) {
    case 'setOwner':
      if (v.value.longName) node.owner = create(Mesh.UserSchema, { ...node.owner, longName: v.value.longName })
      if (v.value.shortName) node.owner = create(Mesh.UserSchema, { ...node.owner, shortName: v.value.shortName })
      break
    case 'setConfig': {
      const section = v.value.payloadVariant
      if (section.case === 'device') node.device = section.value
      else if (section.case === 'position') node.position = section.value
      else if (section.case === 'security') node.security = section.value
      else if (section.case === 'lora') {
        const regionChanged = section.value.region !== node.lora.region
        node.lora = create(Config.Config_LoRaConfigSchema, { ...section.value, ignoreMqtt: regionChanged || section.value.ignoreMqtt })
        if (regionChanged) {
          const root = `msh/${Config.Config_LoRaConfig_RegionCode[section.value.region]}`
          node.mqtt = create(ModuleConfig.ModuleConfig_MQTTConfigSchema, { ...node.mqtt, root })
        }
      }
      break
    }
    case 'setModuleConfig': {
      const section = v.value.payloadVariant
      if (section.case === 'telemetry') node.telemetry = section.value
      else if (section.case === 'mqtt') node.mqtt = section.value
      break
    }
    case 'setChannel':
      if (v.value.index < 0 || v.value.index >= node.channels.length) return Mesh.Routing_Error.BAD_REQUEST
      node.channels[v.value.index] = v.value
      // As AdminModule::handleSetChannel does: a publicly readable channel is not given a precise position.
      for (const { settings } of node.channels) {
        if (settings?.moduleSettings && settings.psk.length <= 1 && settings.moduleSettings.positionPrecision > 15) {
          settings.moduleSettings.positionPrecision = 15
        }
      }
      break
  }
  return Mesh.Routing_Error.NONE
}

export function connectDemo(packetDelayMs = 60): Transport {
  let open = true
  // Settings sent since begin_edit_settings: kept only if the commit arrives.
  let editing: DemoState | undefined
  const deliver = (payloadVariant: FromRadioInit) => {
    if (open) transport.onPacket(toBinary(Mesh.FromRadioSchema, create(Mesh.FromRadioSchema, { payloadVariant })))
  }
  const pause = () => (packetDelayMs ? new Promise((r) => setTimeout(r, packetDelayMs)) : Promise.resolve())

  const admin = async (packet: Mesh.MeshPacket) => {
    if (packet.payloadVariant.case !== 'decoded' || packet.payloadVariant.value.portnum !== Portnums.PortNum.ADMIN_APP) return
    const message = fromBinary(Admin.AdminMessageSchema, packet.payloadVariant.value.payload)
    const kind = message.payloadVariant.case ?? 'unknown'
    const section =
      message.payloadVariant.case === 'setConfig' || message.payloadVariant.case === 'setModuleConfig'
        ? `:${message.payloadVariant.value.payloadVariant.case}`
        : ''
    demoLog.push(kind + section)
    if (demoNode.security.isManaged) return // ignored without a word

    let error = Mesh.Routing_Error.NONE
    if (kind === 'beginEditSettings') editing = structuredClone(demoNode)
    else if (kind === 'commitEditSettings') {
      if (editing) demoNode = editing
      editing = undefined
    } else error = apply(editing ?? demoNode, message)

    await pause()
    if (packet.payloadVariant.value.wantResponse) {
      const routing = toBinary(Mesh.RoutingSchema, create(Mesh.RoutingSchema, { variant: { case: 'errorReason', value: error } }))
      deliver({
        case: 'packet',
        value: {
          from: DEMO_NODE_NUM,
          to: DEMO_NODE_NUM,
          payloadVariant: { case: 'decoded', value: { portnum: Portnums.PortNum.ROUTING_APP, requestId: packet.id, payload: routing } },
        },
      })
    }
    if (kind === 'commitEditSettings') {
      // The node restarts, and the link goes with it.
      await pause()
      if (open) {
        open = false
        transport.onClose('The node restarted.')
      }
    }
  }

  const transport: Transport = {
    kind: 'demo',
    label: 'Simulated node',
    onPacket: () => {},
    onClose: () => {},
    async send(payload) {
      const request = fromBinary(Mesh.ToRadioSchema, payload).payloadVariant
      if (request.case === 'packet') return admin(request.value)
      if (request.case !== 'wantConfigId') return
      for (const payloadVariant of configRead(demoNode, request.value)) {
        await pause()
        deliver(payloadVariant)
      }
    },
    close() {
      open = false
      return Promise.resolve()
    },
  }
  return transport
}
