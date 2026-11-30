import { Channel, Config } from '@meshtastic/protobufs'
import type { NodeSnapshot } from '../mesh/readNode'
import { precisions, type Settings } from './patches'

// Turns settings into the lines shown to the user, and compares them with what
// a node has now. The summary, the check before writing and the check after
// all read the same settings, so they cannot disagree.

const duration = (secs: number) => {
  if (secs % 3600 === 0) return secs === 3600 ? 'hour' : `${secs / 3600} hours`
  if (secs % 60 === 0) return secs === 60 ? 'minute' : `${secs / 60} minutes`
  return `${secs} seconds`
}
const every = (what: string) => (secs: number) => `${what} every ${duration(secs)}`
const onOff = (what: string) => (on: boolean) => `${what} ${on ? 'on' : 'off'}`
const title = (name: string | undefined) =>
  (name ?? 'unknown').toLowerCase().replaceAll('_', ' ').replace(/^./, (c) => c.toUpperCase())

/** A position precision in bits as a distance, where it is one of the steps on offer. */
const within = (bits: number) => {
  const step = precisions.find((p) => p.bits === bits)
  return step ? `to within about ${step.label}` : `with ${bits} bits of precision`
}

const roleNotes: Partial<Record<Config.Config_DeviceConfig_Role, string>> = {
  [Config.Config_DeviceConfig_Role.CLIENT]: 'relays when no other node has',
  [Config.Config_DeviceConfig_Role.CLIENT_BASE]: 'always relays for its favourites, otherwise like Client',
  [Config.Config_DeviceConfig_Role.CLIENT_MUTE]: 'never relays',
  [Config.Config_DeviceConfig_Role.ROUTER]: 'always relays',
}

type Labels = {
  [S in keyof Settings]-?: { [F in keyof NonNullable<Settings[S]>]?: (v: NonNullable<NonNullable<Settings[S]>[F]>) => string }
}

const labels: Labels = {
  lora: {
    region: (v) =>
      v === Config.Config_LoRaConfig_RegionCode.EU_N_868
        ? 'Region EU 868 (Narrow)'
        : `Region ${title(Config.Config_LoRaConfig_RegionCode[v]).toUpperCase()}`,
    usePreset: (v) => (v ? 'Uses a modem preset' : 'Uses manual modem settings'),
    modemPreset: (v) => `Modem preset ${title(Config.Config_LoRaConfig_ModemPreset[v])}`,
    bandwidth: (v) => `Bandwidth ${v === 62 ? 62.5 : v === 31 ? 31.25 : v} kHz`,
    spreadFactor: (v) => `Spread factor ${v}`,
    codingRate: (v) => `Coding rate 4/${v}`,
    channelNum: (v) => (v ? `Frequency slot ${v}` : 'Frequency slot: the one the region prescribes'),
    overrideFrequency: (v) => (v ? `Frequency ${v} MHz` : 'Frequency taken from the slot, with no override'),
    configOkToMqtt: (v) =>
      v ? "Others may pass this node's packets on to the Internet" : "Others may not pass this node's packets on to the Internet",
    ignoreMqtt: (v) => (v ? 'Ignores packets that came by way of the Internet' : 'Accepts packets that came by way of the Internet'),
  },
  device: {
    nodeInfoBroadcastSecs: every('Name and hardware announced'),
    role: (v) => {
      const note = roleNotes[v]
      return `Role ${title(Config.Config_DeviceConfig_Role[v])}${note ? `: ${note}` : ''}`
    },
  },
  position: {
    gpsMode: (v) => `GPS ${title(Config.Config_PositionConfig_GpsMode[v]).toLowerCase()}`,
    positionBroadcastSmartEnabled: (v) => (v ? 'Position sent when the node moves' : 'Position sent on a fixed schedule'),
    positionBroadcastSecs: every('Position at least'),
    fixedPosition: (v) => (v ? 'Fixed position: keeps reporting the position it has now' : 'Position follows the GPS'),
  },
  telemetry: {
    deviceTelemetryEnabled: onOff('Battery voltage and uptime reports'),
    deviceUpdateInterval: every('Battery voltage and uptime'),
    environmentMeasurementEnabled: onOff('Environment sensor readings'),
    airQualityEnabled: onOff('Air quality readings'),
    powerMeasurementEnabled: onOff('Power sensor readings'),
    healthMeasurementEnabled: onOff('Health sensor readings'),
  },
  mqtt: {
    enabled: (v) => (v ? 'Internet gateway (MQTT) on' : 'Internet gateway (MQTT) off'),
    address: (v) => `Server ${v}`,
    username: (v) => `Login ${v}`,
    password: () => 'Password: the public Meshtastic default',
    root: (v) => `Topic ${v}`,
    tlsEnabled: (v) => (v ? 'Connects to the server with TLS' : 'Connects to the server without TLS'),
    encryptionEnabled: (v) => (v ? 'Packets go to the server encrypted' : 'Packets go to the server decrypted'),
    proxyToClientEnabled: (v) => (v ? 'Reaches the server through a connected phone' : 'Reaches the server over its own network connection'),
    mapReportingEnabled: onOff('Reports to the map'),
  },
  mapReport: {
    publishIntervalSecs: every('Reported to the map'),
    positionPrecision: (v) => `Position on the map ${within(v)}`,
    shouldReportLocation: (v) => (v ? 'Agrees to its position being shown on the map' : 'Does not agree to its position being shown on the map'),
  },
  primaryChannel: {
    name: (v) => (v ? `Primary channel named ${v}` : 'Primary channel named after the modem preset'),
    psk: () => 'Primary channel uses the default key',
    uplinkEnabled: onOff('Primary channel: mesh traffic passed on to the server'),
    downlinkEnabled: onOff('Primary channel: traffic from the server sent out on the mesh'),
    positionPrecision: (v) => (v ? `Position shared on the primary channel, ${within(v)}` : 'Position not shared on the primary channel'),
  },
  secondaryChannels: {
    names: (v) => `Secondary channels replaced by ${v.join(', ')}`,
    psk: () => 'Secondary channels use the default key',
    uplinkEnabled: onOff('Secondary channels: mesh traffic passed on to the server'),
    downlinkEnabled: onOff('Secondary channels: traffic from the server sent out on the mesh'),
    positionPrecision: (v) => (v ? `Position shared on the secondary channels, ${within(v)}` : 'Position not shared on the secondary channels'),
  },
}

/** One setting, with the line that describes it. */
interface Entry {
  section: keyof Settings
  field: string
  value: unknown
  text: string
}

type Fields = Record<string, unknown>

/** Every setting, in a stable order. Throws on a setting without a label. */
function entries(settings: Settings): Entry[] {
  const list: Entry[] = []
  for (const section of Object.keys(labels) as (keyof Settings)[]) {
    for (const [field, value] of Object.entries((settings[section] ?? {}) as Fields)) {
      const label = (labels[section] as Record<string, ((v: unknown) => string) | undefined>)[field]
      if (!label) throw new Error(`No label for ${section}.${field}`)
      list.push({ section, field, value, text: label(value) })
    }
  }
  return list
}

/** One line per setting. */
export const describe = (settings: Settings): string[] => entries(settings).map((e) => e.text)

/** The settings a node has now, in the shape patches use, so the two can be compared field by field. */
function current(snapshot: NodeSnapshot): { [S in keyof Settings]?: Fields } {
  const { config, moduleConfig, channels } = snapshot
  const byRole = (role: Channel.Channel_Role) =>
    channels.filter((c) => c.role === role && c.settings).sort((a, b) => a.index - b.index).map((c) => c.settings!)
  const primary = byRole(Channel.Channel_Role.PRIMARY)[0]
  const secondary = byRole(Channel.Channel_Role.SECONDARY)
  // A setting that applies to each secondary channel is met only when all of them have it.
  const shared = <T>(read: (s: Channel.ChannelSettings) => T) =>
    secondary.every((s) => same(read(s), read(secondary[0]))) && secondary.length > 0 ? read(secondary[0]) : undefined
  // A channel without module settings does not send the position.
  const precision = (s: Channel.ChannelSettings) => s.moduleSettings?.positionPrecision ?? 0
  return {
    device: config.device,
    position: config.position,
    lora: config.lora,
    telemetry: moduleConfig.telemetry,
    mqtt: moduleConfig.mqtt,
    mapReport: moduleConfig.mqtt?.mapReportSettings,
    primaryChannel: primary && { ...primary, positionPrecision: precision(primary) },
    secondaryChannels: {
      names: secondary.map((s) => s.name),
      psk: shared((s) => s.psk),
      uplinkEnabled: shared((s) => s.uplinkEnabled),
      downlinkEnabled: shared((s) => s.downlinkEnabled),
      positionPrecision: shared(precision),
    },
  }
}

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Uint8Array || Array.isArray(a)) {
    const other = b instanceof Uint8Array || Array.isArray(b) ? b : undefined
    return other !== undefined && a.length === other.length && Array.from(a).every((v, i) => same(v, other[i]))
  }
  // The node stores fractions (a frequency) as 32-bit floats.
  if (typeof a === 'number' && typeof b === 'number' && !Number.isInteger(a)) return Math.fround(a) === Math.fround(b)
  return a === b
}

export interface ReviewLine {
  text: string
  /** The node does not have this setting yet: writing will change it. */
  changes: boolean
}

/** The lines for these settings, each marked with whether the node already has it. */
export function review(settings: Settings, snapshot: NodeSnapshot): ReviewLine[] {
  const now = current(snapshot)
  return entries(settings).map((e) => ({ text: e.text, changes: !same(now[e.section]?.[e.field], e.value) }))
}
