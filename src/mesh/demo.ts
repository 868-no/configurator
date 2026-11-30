import { create, fromBinary, toBinary, type MessageInitShape } from '@bufbuild/protobuf'
import { Admin, Channel, Config, Mesh, ModuleConfig, Portnums } from '@meshtastic/protobufs'
import { POWER_LIMIT_868 } from '../patches/patches'
import type { Transport } from './transport'

// A simulated node for working on the app without hardware (open the app with
// ?demo) and for tests. It answers a config read the way the firmware does,
// and takes settings the way the firmware does, including the parts that are
// easy to get wrong: nothing is saved until the commit but everything sent is
// in effect until the node restarts, a node only acts on messages addressed to
// its own number, which follows from its public key, a node without a network
// of its own refuses MQTT, a managed node ignores
// everything, a new region turns "ignore MQTT" on and resets the MQTT topic, and
// a channel with a public key does not get a position finer than 15 bits, and
// a transmit power of 0 comes back as the region's limit, and a router's
// telemetry interval is raised to 12 hours when it starts.

export const DEMO_NODE_NUM = 0x8a3f21c4
/** The number the node has with any other keypair. */
const OTHER_NODE_NUM = 0x5eedbee5
const DEMO_DEVICE_ID = Uint8Array.from({ length: 16 }, (_, i) => (i * 17 + 1) & 0xff)
/** A router's default interval for position and telemetry, in seconds. */
const ROUTER_INTERVAL = 43200
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])
export const DEMO_PUBLIC_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 7 + 3) & 0xff)
export const DEMO_PRIVATE_KEY = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff)

type FromRadioInit = MessageInitShape<typeof Mesh.FromRadioSchema>['payloadVariant']

interface DemoState {
  firmware: string
  /** Follows from the public key, as on firmware 2.8: another keypair is another number. */
  nodeNum: number
  /** The hardware can reach a network itself. Without it the firmware refuses MQTT that is not proxied. */
  hasWifi: boolean
  owner: Mesh.User
  /** The node knows where it is. */
  located: boolean
  where: { latitudeI: number; longitudeI: number }
  device: Config.Config_DeviceConfig
  position: Config.Config_PositionConfig
  lora: Config.Config_LoRaConfig
  security: Config.Config_SecurityConfig
  network: Config.Config_NetworkConfig
  bluetooth: Config.Config_BluetoothConfig
  telemetry: ModuleConfig.ModuleConfig_TelemetryConfig
  mqtt: ModuleConfig.ModuleConfig_MQTTConfig
  channels: Channel.Channel[]
  /** A factory reset of the settings keeps the keypair, as firmware 2.8 does. Tests turn it off. */
  resetKeepsKeys: boolean
}

const fresh = (): DemoState => ({
  firmware: '2.8.2.d5f1619',
  nodeNum: DEMO_NODE_NUM,
  hasWifi: true,
  owner: create(Mesh.UserSchema, {
    id: '!8a3f21c4',
    longName: 'Vettakollen Nord',
    shortName: 'VKN',
    hwModel: Mesh.HardwareModel.HELTEC_V3,
    publicKey: DEMO_PUBLIC_KEY,
  }),
  located: true,
  where: { latitudeI: 599_800_000, longitudeI: 106_700_000 },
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
  network: create(Config.Config_NetworkConfigSchema, {}),
  bluetooth: create(Config.Config_BluetoothConfigSchema, { enabled: true, mode: Config.Config_BluetoothConfig_PairingMode.RANDOM_PIN }),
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
  resetKeepsKeys: true,
})

/**
 * The node after factory_reset_config (NodeDB::factoryReset): default settings,
 * channels and names, no position, the same node number and, normally, the
 * same keypair.
 */
function factory(node: DemoState): DemoState {
  const privateKey = node.resetKeepsKeys ? node.security.privateKey : Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 11) & 0xff)
  const publicKey = node.resetKeepsKeys ? node.security.publicKey : Uint8Array.from({ length: 32 }, (_, i) => (i * 31 + 17) & 0xff)
  return {
    firmware: node.firmware,
    nodeNum: node.resetKeepsKeys ? node.nodeNum : OTHER_NODE_NUM,
    hasWifi: node.hasWifi,
    owner: create(Mesh.UserSchema, { id: '!8a3f21c4', longName: 'Meshtastic 21c4', shortName: '21c4', hwModel: node.owner.hwModel, publicKey }),
    located: false,
    where: { latitudeI: 0, longitudeI: 0 },
    device: create(Config.Config_DeviceConfigSchema, { role: Config.Config_DeviceConfig_Role.CLIENT, nodeInfoBroadcastSecs: 10800 }),
    position: create(Config.Config_PositionConfigSchema, { positionBroadcastSecs: 900, positionBroadcastSmartEnabled: true }),
    lora: create(Config.Config_LoRaConfigSchema, { usePreset: true, hopLimit: 3, txEnabled: true }),
    security: create(Config.Config_SecurityConfigSchema, { publicKey, privateKey, serialEnabled: true }),
    network: create(Config.Config_NetworkConfigSchema, {}),
    bluetooth: create(Config.Config_BluetoothConfigSchema, { enabled: true, mode: Config.Config_BluetoothConfig_PairingMode.FIXED_PIN, fixedPin: 123456 }),
    telemetry: create(ModuleConfig.ModuleConfig_TelemetryConfigSchema, { deviceUpdateInterval: 3600 }),
    mqtt: create(ModuleConfig.ModuleConfig_MQTTConfigSchema, { address: 'mqtt.meshtastic.org', username: 'meshdev', password: 'large4cats', root: 'msh' }),
    channels: Array.from({ length: 8 }, (_, index) =>
      create(
        Channel.ChannelSchema,
        index === 0 ? { index, role: Channel.Channel_Role.PRIMARY, settings: { psk: new Uint8Array([1]) } } : { index, role: Channel.Channel_Role.DISABLED },
      ),
    ),
    resetKeepsKeys: node.resetKeepsKeys,
  }
}

/** The simulated node as it is saved. It outlives connections, like a real one; tests reset it. */
export let demoNode = fresh()
/**
 * The node as it is running, when that differs from what is saved: settings
 * sent since begin_edit_settings and not committed. They are in effect, and a
 * read shows them, until the commit saves them or a restart drops them.
 */
let running: DemoState | undefined
/** The admin messages the node has been sent since the last reset, by kind. */
export let demoLog: string[] = []

/** Switches the node off and on: whatever was sent and not committed is gone. */
export function restartDemo(): void {
  running = undefined
}

export function resetDemo(change: Partial<DemoState> = {}): void {
  running = undefined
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
    { case: 'myInfo', value: { myNodeNum: node.nodeNum, pioEnv: 'heltec-v3', deviceId: DEMO_DEVICE_ID } },
    {
      case: 'nodeInfo',
      value: { num: node.nodeNum, user: node.owner, position: node.located ? node.where : undefined },
    },
    { case: 'metadata', value: { firmwareVersion: node.firmware, hwModel: Mesh.HardwareModel.HELTEC_V3, hasBluetooth: true, hasWifi: node.hasWifi, hasPKC: true } },
    config({ case: 'device', value: node.device }),
    config({ case: 'position', value: node.position }),
    config({ case: 'lora', value: node.lora }),
    config({ case: 'security', value: node.security }),
    config({ case: 'network', value: node.network }),
    config({ case: 'bluetooth', value: node.bluetooth }),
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
      if (v.value.isUnmessagable !== undefined) node.owner = create(Mesh.UserSchema, { ...node.owner, isUnmessagable: v.value.isUnmessagable })
      break
    case 'setFixedPosition':
      // As AdminModule.cpp does: the coordinates are kept, and the position becomes a fixed one.
      node.where = { latitudeI: v.value.latitudeI ?? 0, longitudeI: v.value.longitudeI ?? 0 }
      node.located = true
      node.position = create(Config.Config_PositionConfigSchema, { ...node.position, fixedPosition: true })
      break
    case 'setConfig': {
      const section = v.value.payloadVariant
      if (section.case === 'device') {
        // A node that becomes a router gets a router's intervals and is marked as not taking direct
        // messages (installRoleDefaults). Nothing clears the mark, and sections sent later win.
        if (section.value.role !== node.device.role && section.value.role === Config.Config_DeviceConfig_Role.ROUTER) {
          node.owner = create(Mesh.UserSchema, { ...node.owner, isUnmessagable: true })
          section.value.rebroadcastMode = Config.Config_DeviceConfig_RebroadcastMode.CORE_PORTNUMS_ONLY
          node.position = create(Config.Config_PositionConfigSchema, { ...node.position, positionBroadcastSecs: ROUTER_INTERVAL })
          node.telemetry = create(ModuleConfig.ModuleConfig_TelemetryConfigSchema, { ...node.telemetry, deviceUpdateInterval: ROUTER_INTERVAL })
        }
        node.device = section.value
      }
      else if (section.case === 'position') node.position = section.value
      else if (section.case === 'security') node.security = section.value
      else if (section.case === 'lora') {
        const regionChanged = section.value.region !== node.lora.region
        // A node without a keypair makes one with its first region, and takes the number that goes with it at once.
        if (node.lora.region === Config.Config_LoRaConfig_RegionCode.UNSET && regionChanged && node.security.privateKey.length !== 32) {
          node.security = create(Config.Config_SecurityConfigSchema, { ...node.security, publicKey: DEMO_PUBLIC_KEY, privateKey: DEMO_PRIVATE_KEY })
          node.owner = create(Mesh.UserSchema, { ...node.owner, publicKey: DEMO_PUBLIC_KEY })
          node.nodeNum = DEMO_NODE_NUM
        }
        // Power 0 means the region's limit, and the firmware writes that figure back (RadioInterface.cpp).
        const txPower = section.value.txPower === 0 ? POWER_LIMIT_868 : section.value.txPower
        node.lora = create(Config.Config_LoRaConfigSchema, { ...section.value, txPower, ignoreMqtt: regionChanged || section.value.ignoreMqtt })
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
      else if (section.case === 'mqtt') {
        // MQTT::isValidConfig: a node with no network of its own can only use MQTT through a client.
        if (section.value.enabled && !section.value.proxyToClientEnabled && !node.hasWifi) return Mesh.Routing_Error.BAD_REQUEST
        node.mqtt = section.value
      }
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
    const node = running ?? demoNode
    const addressed = node.nodeNum
    if (node.security.isManaged) return // ignored without a word
    if (packet.to !== node.nodeNum) return // not for this node: it would go out on the mesh instead

    let error = Mesh.Routing_Error.NONE
    if (kind === 'factoryResetConfig') {
      demoNode = factory(node)
      running = undefined
    } else if (kind === 'beginEditSettings') running = structuredClone(node)
    else if (kind === 'commitEditSettings') {
      demoNode = node
      running = undefined
      // The node restarts. Its number follows from its public key, and its telemetry
      // interval is raised to the least its role may have.
      demoNode.nodeNum = sameBytes(demoNode.security.privateKey, DEMO_PRIVATE_KEY) ? DEMO_NODE_NUM : OTHER_NODE_NUM
      const least = demoNode.device.role === Config.Config_DeviceConfig_Role.ROUTER ? ROUTER_INTERVAL : 1800
      const every = demoNode.telemetry.deviceUpdateInterval
      if (every !== 0 && every < least) demoNode.telemetry.deviceUpdateInterval = least
    } else error = apply(node, message)
    // The number may just have moved: the answer comes from the new one, followed by a new my_info (firmware 2.8.1).
    const { nodeNum } = node
    // (At a commit the number changes with the restart, after the answer has gone out.)
    const moved = kind !== 'commitEditSettings' && nodeNum !== addressed
    // Seen on real hardware: the message that moved the number is itself answered "no response".
    if (moved) error = Mesh.Routing_Error.NO_RESPONSE

    await pause()
    if (packet.payloadVariant.value.wantResponse) {
      const routing = toBinary(Mesh.RoutingSchema, create(Mesh.RoutingSchema, { variant: { case: 'errorReason', value: error } }))
      deliver({
        case: 'packet',
        value: {
          from: moved ? nodeNum : addressed,
          to: moved ? nodeNum : addressed,
          payloadVariant: { case: 'decoded', value: { portnum: Portnums.PortNum.ROUTING_APP, requestId: packet.id, payload: routing } },
        },
      })
    }
    if (moved) {
      await pause()
      deliver({ case: 'myInfo', value: { myNodeNum: nodeNum, pioEnv: 'heltec-v3', deviceId: DEMO_DEVICE_ID } })
    }
    if (kind === 'commitEditSettings' || kind === 'factoryResetConfig') {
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
      for (const payloadVariant of configRead(running ?? demoNode, request.value)) {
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
