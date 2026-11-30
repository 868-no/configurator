import { Config, type ModuleConfig } from '@meshtastic/protobufs'

type Fields<T> = Partial<Omit<T, '$typeName' | '$unknown'>>

/** What a patch may set on a channel. */
export interface ChannelFields {
  /** Empty means the name of the modem preset. */
  name?: string
  psk?: Uint8Array
  /** Mesh traffic on this channel is sent to the MQTT server. */
  uplinkEnabled?: boolean
  /** Traffic from the MQTT server is sent out on this channel. */
  downlinkEnabled?: boolean
  /** How many bits of the position are sent on this channel. 0 means the position is not sent on it. */
  positionPrecision?: number
}

/**
 * The settings a patch may carry. A field left out keeps whatever the node has.
 *
 * The node's identity cannot be expressed here on purpose: there is no owner
 * (long and short name) and no security section (keypair, admin keys). Do not
 * add them. Coordinates stay out too: `fixedPosition` only tells the node to
 * report one position; which one is entered per node (mesh/place.ts).
 */
export interface Settings {
  device?: Fields<Omit<Config.Config_DeviceConfig, 'isManaged' | 'serialEnabled'>>
  position?: Fields<Config.Config_PositionConfig>
  lora?: Fields<Config.Config_LoRaConfig>
  telemetry?: Fields<ModuleConfig.ModuleConfig_TelemetryConfig>
  mqtt?: Fields<Omit<ModuleConfig.ModuleConfig_MQTTConfig, 'mapReportSettings'>>
  /** What the node tells the map through the MQTT server (the MQTT section's map report settings). */
  mapReport?: Fields<ModuleConfig.ModuleConfig_MapReportSettings>
  primaryChannel?: ChannelFields
  /** `names` is the whole list: channels not in it are removed. The other fields apply to each. */
  secondaryChannels?: Omit<ChannelFields, 'name'> & { names?: string[] }
}

export type GraphicName =
  | 'moving' | 'still' | 'person' | 'building' | 'vehicle' | 'tower'
  | 'plug' | 'battery' | 'solar' | 'online' | 'offline' | 'shared' | 'hidden'
  | 'north' | 'mid' | 'west' | 'east' | 'south'

/** What a node's hardware can do, where that settles a question without asking it. */
export interface Hardware {
  /** It has Wi-Fi or Ethernet, so it can reach a server itself. */
  network: boolean
}

/** A node about which nothing rules a question out. */
const CAPABLE: Hardware = { network: true }

/**
 * A question put to the user. At most one of its patches applies; while it is
 * unanswered, that part of the node is left alone.
 */
export interface Group {
  id: string
  question: string
  /** A word or two for the progress graphic. */
  short: string
  /** Only asked while this patch is chosen. */
  when?: Patch['id']
  /**
   * Only asked of a node whose hardware can do this. For a node that cannot,
   * the question is skipped and `otherwise` is its answer.
   */
  needs?: { hardware: keyof Hardware; otherwise: Patch['id'] }
  /** Shown under the question: what the choice is about. */
  help?: string
  /** A node that stays put is also asked here where it is mounted (mesh/place.ts). */
  coordinates?: true
  /**
   * The answers that carry a `slide` label are steps of one scale, offered as
   * a single answer with a slider. This is how that answer is presented.
   */
  slider?: { name: string; description: string; graphic: GraphicName; label: string; start: Patch['id'] }
}

/**
 * A small set of settings: one answer to one question. A configuration is the
 * chosen patches merged together, on top of the settings every node gets.
 *
 * Rule (enforced by tests): two patches that can be chosen together never set
 * the same field. That is what keeps patches independent: any combination is
 * valid, the order of merging does not matter, and each value has one place
 * to change.
 */
export interface Patch {
  id: string
  group: Group['id']
  name: string
  description: string
  graphic: GraphicName
  settings: Settings
  /** Only offered while this patch is chosen. */
  when?: Patch['id']
  /** Something the user should do by hand afterwards. */
  note?: string
  /** Answers to questions that are not asked while this patch is chosen. */
  implies?: Patch['id'][]
  /** This patch is one step of its question's slider: the value at that step, in words. */
  slide?: string
}

// The questions, the answers and what they set follow CONFIGURATION.md.

export const groups: Group[] = [
  { id: 'move', question: 'Does it move?', short: 'Movement' },
  { id: 'place', question: 'Where is it located?', short: 'Location' },
  {
    id: 'share',
    question: 'Do you want to share its approximate position with other users?',
    short: 'Sharing',
    coordinates: true,
    help: 'Sharing makes it easier to find users in your area, and helps with diagnosing the network. We understand that some have privacy concerns about it, so it is up to you.',
    slider: {
      name: 'Yes',
      description: 'Others see roughly where it is, never the exact spot. You choose how roughly.',
      graphic: 'shared',
      label: 'Shown to within about',
      start: 'share-14',
    },
  },
  { id: 'power', question: 'How is it powered?', short: 'Power' },
  {
    id: 'internet',
    question: 'Does it have Internet access?',
    short: 'Internet',
    when: 'move-no',
    // Without a network of its own a node cannot be a gateway as set up here: the firmware refuses it.
    needs: { hardware: 'network', otherwise: 'internet-no' },
  },
  { id: 'region', question: 'Which part of the country is it in?', short: 'Region', when: 'internet-yes' },
]

const HOUR = 3600
const Role = Config.Config_DeviceConfig_Role
/** What a node passes on. A router is left with core traffic only by the firmware; nothing puts that back for another role. */
const Rebroadcast = Config.Config_DeviceConfig_RebroadcastMode
/** How many times a message from an ordinary node may be passed on. */
const HOPS = 3
/** How often a node that reports its status does so. */
const STATUS_EVERY = 3 * HOUR
/** The same for a router: the shortest interval the firmware lets a router have. */
const ROUTER_STATUS_EVERY = 12 * HOUR
const favouriteYours = 'Afterwards, add your personal node as a favourite on this node.'

/** One byte holding 1 is how a channel says "the default key". */
const DEFAULT_KEY = new Uint8Array([1])

/** The regional channels. They double as the last part of the MQTT topic. */
export const regions = ['Nord-Norge', 'Trøndelag', 'Vestlandet', 'Østlandet', 'Sørlandet']

/**
 * How roughly a position is shared: the number of bits of it that are sent,
 * and what that comes to on the ground, as the firmware's own menu words it.
 *
 * These are Meshtastic's steps, but not all of them. Two limits in the
 * firmware (checked in its source) leave these four:
 * - On a channel with the default key, firmware 2.8 lowers anything finer
 *   than 15 bits to 15 when the channel is set (PositionPrecision.h,
 *   MAX_POSITION_PRECISION_PUBLIC_KEY). The primary channel has that key.
 * - The map report takes 12 to 15 bits; anything else it replaces with 14
 *   (MQTT.cpp). A coarser choice would be shown more precisely on the map
 *   than the user asked for.
 */
export const precisions = [
  { bits: 12, label: '5.8 km' },
  { bits: 13, label: '2.9 km' },
  { bits: 14, label: '1.5 km' },
  { bits: 15, label: '700 m' },
]

/** Norwegian time, for the clock on a node's screen. */
export const TIMEZONE = 'CET-1CEST,M3.5.0,M10.5.0/3'

/** The power limit of the 868 MHz regions in the firmware's region table, in dBm. */
export const POWER_LIMIT_868 = 27

const always = {
  device: { tzdef: TIMEZONE },
  lora: {
    configOkToMqtt: true,
    ignoreMqtt: false,
    // The firmware's defaults, so a node does not keep a hand-set power or an overridden duty cycle limit.
    // Power 0 means "the most the region allows".
    overrideDutyCycle: false,
    txPower: 0,
  },
  secondaryChannels: { names: regions, psk: DEFAULT_KEY },
} satisfies Settings

/** Every node on firmware 2.8 or newer gets these. */
const base28: Settings = {
  ...always,
  lora: {
    region: Config.Config_LoRaConfig_RegionCode.EU_N_868,
    usePreset: true,
    modemPreset: Config.Config_LoRaConfig_ModemPreset.NARROW_FAST,
    // Not in CONFIGURATION.md, but needed to end up on the mesh's frequency: a node that was on
    // an older custom setup keeps its frequency override otherwise. Slot 0 means the region's
    // own choice, which for the narrow region is slot 1 (869.442 MHz), as wiki.868.no says.
    channelNum: 0,
    overrideFrequency: 0,
    ...always.lora,
  },
  primaryChannel: { name: '', psk: DEFAULT_KEY },
}

/**
 * Firmware 2.7 has neither the narrow region nor the Narrow Fast preset, so the
 * same modem settings are spelled out, and the primary channel carries the
 * name the preset would have given it.
 */
const base27: Settings = {
  ...always,
  lora: {
    // CONFIGURATION.md names no region for 2.7. EU 868 is what wiki.868.no says to use there.
    region: Config.Config_LoRaConfig_RegionCode.EU_868,
    usePreset: false,
    bandwidth: 62, // the firmware reads 62 as 62.5 kHz
    spreadFactor: 7,
    codingRate: 6,
    overrideFrequency: 869.44165,
    ...always.lora,
  },
  primaryChannel: { name: 'NarrowFast', psk: DEFAULT_KEY },
}

/** The settings applied whatever the answers, or undefined when the firmware version is unknown. */
export function baseFor(firmware: string | undefined): Settings | undefined {
  const [major, minor] = (firmware ?? '').split('.').map(Number)
  if (!Number.isFinite(major) || !Number.isFinite(minor)) return undefined
  return major > 2 || (major === 2 && minor >= 8) ? base28 : base27
}

/** Whether the node's firmware needs the hand-written radio settings. */
export const isLegacy = (firmware: string | undefined) => baseFor(firmware) === base27

const noTelemetry: Settings = {
  telemetry: {
    deviceTelemetryEnabled: false,
    environmentMeasurementEnabled: false,
    airQualityEnabled: false,
    powerMeasurementEnabled: false,
    healthMeasurementEnabled: false,
  },
}

export const patches: Patch[] = [
  {
    id: 'move-yes',
    group: 'move',
    name: 'Yes',
    description: 'Carried or in a vehicle. Uses GPS and shares its position when it has moved, at most every 15 minutes. Set up without Internet access.',
    graphic: 'moving',
    settings: {
      device: { nodeInfoBroadcastSecs: 6 * HOUR },
      position: {
        gpsMode: Config.Config_PositionConfig_GpsMode.ENABLED,
        positionBroadcastSmartEnabled: true,
        // Never more often than every 15 minutes, however much it moves.
        broadcastSmartMinimumIntervalSecs: 15 * 60,
        positionBroadcastSecs: 3 * HOUR,
        fixedPosition: false,
      },
    },
    implies: ['internet-no'],
  },
  {
    id: 'move-no',
    group: 'move',
    name: 'No',
    description: 'Mounted in one place. Reports one position twice a day, with its GPS off.',
    graphic: 'still',
    settings: {
      device: { nodeInfoBroadcastSecs: 12 * HOUR },
      // The GPS and sending on movement are what the other answer turns on: a node that stays put needs neither.
      position: {
        gpsMode: Config.Config_PositionConfig_GpsMode.DISABLED,
        positionBroadcastSmartEnabled: false,
        positionBroadcastSecs: 12 * HOUR,
        fixedPosition: true,
      },
    },
  },

  {
    id: 'place-person',
    group: 'place',
    name: 'On me',
    description: 'In a pocket or a bag. Relays for others when no better-placed node has.',
    graphic: 'person',
    settings: { device: { role: Role.CLIENT, rebroadcastMode: Rebroadcast.ALL }, lora: { hopLimit: HOPS } },
    when: 'move-yes',
  },
  {
    id: 'place-building',
    group: 'place',
    name: 'In or on a building, or other structure',
    description: 'In a window, on a wall, a roof or a mast. Gives your own nodes a strong link to the mesh.',
    graphic: 'building',
    settings: { device: { role: Role.CLIENT_BASE, rebroadcastMode: Rebroadcast.ALL }, lora: { hopLimit: HOPS } },
    when: 'move-no',
    note: favouriteYours,
  },
  {
    id: 'place-vehicle',
    group: 'place',
    name: 'On a vehicle',
    description: 'Mounted on a car or a boat. Gives the node you carry a strong link to the mesh.',
    graphic: 'vehicle',
    settings: { device: { role: Role.CLIENT_BASE, rebroadcastMode: Rebroadcast.ALL }, lora: { hopLimit: HOPS } },
    when: 'move-yes',
    note: favouriteYours,
  },
  {
    id: 'place-tower',
    group: 'place',
    name: 'On a mountain top',
    description: 'A site with a wide view. Always relays, so agree it with local users first. Reports its status twice a day.',
    graphic: 'tower',
    // A router's own messages need one hop: it is heard widely as it is.
    // The firmware gives a router this rebroadcast mode itself when the role is set; asking for another would not stick.
    settings: { device: { role: Role.ROUTER, rebroadcastMode: Rebroadcast.CORE_PORTNUMS_ONLY }, lora: { hopLimit: 1 } },
    when: 'move-no',
    note: 'Afterwards, consider adding neighbouring routers as favourites on this node, so hops between them cost nothing.',
  },

  // Sharing is on the primary channel only, so the secondary channels are told not to in both answers.
  ...precisions.map(({ bits, label }): Patch => ({
    id: `share-${bits}`,
    group: 'share',
    name: `Yes, to within about ${label}`,
    description: `Others see it somewhere within about ${label} of where it is.`,
    graphic: 'shared',
    slide: label,
    settings: { primaryChannel: { positionPrecision: bits }, secondaryChannels: { positionPrecision: 0 } },
  })),
  {
    id: 'share-no',
    group: 'share',
    name: 'No',
    description: 'Its position is not sent to other nodes or to the map.',
    graphic: 'hidden',
    settings: { primaryChannel: { positionPrecision: 0 }, secondaryChannels: { positionPrecision: 0 } },
  },

  {
    id: 'power-mains',
    group: 'power',
    name: 'Constantly',
    description: 'Plugged into mains or another supply that does not run out.',
    graphic: 'plug',
    settings: noTelemetry,
  },
  {
    id: 'power-battery',
    group: 'power',
    name: 'Battery',
    description: 'Runs on a battery you charge or swap yourself.',
    graphic: 'battery',
    settings: noTelemetry,
  },
  {
    id: 'power-solar',
    group: 'power',
    name: 'Solar',
    description: 'A panel keeps its battery charged. Reports its battery voltage, so a dark spell shows up in time.',
    graphic: 'solar',
    // Voltage only: the readings the other answers turn off are turned off here too.
    settings: { telemetry: { ...noTelemetry.telemetry, deviceTelemetryEnabled: true, deviceUpdateInterval: STATUS_EVERY } },
  },

  {
    id: 'internet-yes',
    group: 'internet',
    name: 'Yes',
    description: 'Passes traffic between the mesh and the 868.no server, which also feeds the map.',
    graphic: 'online',
    settings: {
      mqtt: {
        enabled: true,
        address: 'mqtt.868.no',
        username: 'meshdev',
        password: 'large4cats',
        // The server does not use TLS. Packets go to it encrypted, as they are on the mesh, over
        // the node's own network connection and not by way of a phone.
        tlsEnabled: false,
        encryptionEnabled: true,
        proxyToClientEnabled: false,
      },
      // Uplink only on the primary channel: nothing from the server is sent out on it.
      primaryChannel: { uplinkEnabled: true, downlinkEnabled: false },
      secondaryChannels: { uplinkEnabled: true, downlinkEnabled: true },
    },
  },
  {
    id: 'internet-no',
    group: 'internet',
    name: 'No',
    description: 'Talks over radio only.',
    graphic: 'offline',
    settings: {
      mqtt: { enabled: false },
      primaryChannel: { uplinkEnabled: false, downlinkEnabled: false },
      secondaryChannels: { uplinkEnabled: false, downlinkEnabled: false },
    },
  },

  ...regions.map((name, i): Patch => ({
    id: `region-${i}`,
    group: 'region',
    name,
    description: `Traffic is sent to the server under ${name}.`,
    graphic: (['north', 'mid', 'west', 'east', 'south'] as const)[i],
    settings: { mqtt: { root: `msh/EU_868/NO/${name}` } },
  })),
]

const groupOf = (patch: Patch) => groups.find((g) => g.id === patch.group)!
const byId = (id: Patch['id']) => patches.find((p) => p.id === id)!

/** The answers on offer for a question, given the answers so far. */
export function options(group: Group, selected: ReadonlySet<string>): Patch[] {
  if (group.when && !selected.has(group.when)) return []
  return patches.filter((p) => p.group === group.id && (!p.when || selected.has(p.when)))
}

/** The questions to ask, given the answers so far: those with something to choose from. */
export function askedGroups(selected: ReadonlySet<string>, hardware: Hardware = CAPABLE): Group[] {
  return groups.filter((g) => !ruledOut(g, hardware) && options(g, selected).length > 0)
}

const ruledOut = (group: Group, hardware: Hardware) => group.needs !== undefined && !hardware[group.needs.hardware]

/**
 * The answers as they count for a node with this hardware: an answer to a
 * question the hardware rules out is set aside, with what depended on it, and
 * the question's fallback answer takes its place. The answers themselves are
 * left as they are, so the next node, which may be able to, is asked nothing again.
 */
export function fitted(selected: ReadonlySet<string>, hardware: Hardware): Set<string> {
  const out = groups.filter((g) => ruledOut(g, hardware))
  const kept = prune(new Set(patches.filter((p) => selected.has(p.id) && !out.some((g) => g.id === p.group)).map((p) => p.id)))
  for (const group of out) kept.add(group.needs!.otherwise)
  return kept
}

/** One stop in the wizard: a question, or the summary at the end. */
export interface Step {
  id: string
  label: string
  /** Missing for the summary. */
  group?: Group
  answer?: Patch
  /** Every question before it is answered, so the user may go here. */
  open: boolean
}

const SUMMARY = 'summary'

/** The wizard's steps, given the answers so far. Answers can add or remove later questions. */
export function steps(selected: ReadonlySet<string>, hardware: Hardware = CAPABLE): Step[] {
  let open = true
  const questions = askedGroups(selected, hardware).map((group): Step => {
    const answer = options(group, selected).find((p) => selected.has(p.id))
    const step = { id: group.id, label: group.short, group, answer, open }
    open &&= answer !== undefined
    return step
  })
  return [...questions, { id: SUMMARY, label: 'Summary', open }]
}

/** Answers that are no longer on offer do not count. */
function prune(selected: Set<string>): Set<string> {
  const offered = new Set(groups.flatMap((g) => options(g, selected)).map((p) => p.id))
  const kept = new Set([...selected].filter((id) => offered.has(id)))
  // Dropping an answer can take a follow-up away, so go round again.
  return kept.size === selected.size ? kept : prune(kept)
}

/** A selection from stored ids: unknown ones and answers that are not on offer are dropped. */
export function restore(ids: Iterable<string>): Set<string> {
  const stored = new Set(ids)
  return prune(new Set(patches.filter((p) => stored.has(p.id)).map((p) => p.id)))
}

/** A new selection after the user answers a question with this patch. */
export function choose(selected: ReadonlySet<string>, patch: Patch): Set<string> {
  const next = new Set(clearGroup(selected, patch.group))
  next.add(patch.id)
  return prune(next)
}

/** A new selection with a question unanswered again: that part of the node is left alone. */
export function clearGroup(selected: ReadonlySet<string>, groupId: Group['id']): Set<string> {
  return prune(new Set(patches.filter((p) => selected.has(p.id) && p.group !== groupId).map((p) => p.id)))
}

/** The chosen patches plus the answers they imply, in the order of the list. */
export function applied(selected: ReadonlySet<string>): Patch[] {
  const ids = new Set(selected)
  for (const p of patches) if (selected.has(p.id)) for (const id of p.implies ?? []) ids.add(id)
  return patches.filter((p) => ids.has(p.id))
}

/** A patch and the answers that must be given before its question is asked. */
function chain(patch: Patch): Patch[] {
  const conditions = [groupOf(patch).when, patch.when].filter((id) => id !== undefined)
  return [patch, ...conditions.flatMap((id) => chain(byId(id)))]
}

/** Whether two patches can be part of the same configuration. */
export function canCombine(a: Patch, b: Patch): boolean {
  if (a.id === b.id) return false
  if (a.implies?.includes(b.id) || b.implies?.includes(a.id)) return true
  return !chain(a).some((x) => chain(b).some((y) => x.group === y.group && x.id !== y.id))
}

/**
 * Settings that follow from two answers together, so no single patch can carry
 * them: a node that is online and shares its position also reports it to the
 * map, as roughly as it shares it on the mesh and once an hour (the shortest
 * the firmware allows). In every other case map reporting is turned off: a
 * node that does not share must not appear there, and one without Internet
 * access would otherwise keep an old map setting that comes back to life if
 * its gateway is switched on by hand later. Until both questions are
 * answered, the map settings are left alone.
 */
function together(settings: Settings): Settings {
  return { ...routerStatus(settings), ...mapReporting(settings) }
}

/**
 * A router reports its status however it is powered: its channel use and
 * airtime are what show how the mesh around it is doing. The power question
 * owns the telemetry settings, so this goes on top of its answer.
 *
 * Every 12 hours, not the 3 hours of a solar node: the firmware raises a
 * router's telemetry interval to at least 12 hours when it starts. Found on
 * real hardware: a shorter interval does not stick.
 */
function routerStatus(settings: Settings): Settings {
  if (settings.device?.role !== Role.ROUTER) return {}
  return { telemetry: { deviceTelemetryEnabled: true, deviceUpdateInterval: ROUTER_STATUS_EVERY } }
}

function mapReporting(settings: Settings): Settings {
  const bits = settings.primaryChannel?.positionPrecision
  const online = settings.mqtt?.enabled
  if (bits === undefined || online === undefined) return {}
  if (!online || bits === 0) return { mqtt: { mapReportingEnabled: false } }
  return {
    mqtt: { mapReportingEnabled: true },
    mapReport: { shouldReportLocation: true, positionPrecision: bits, publishIntervalSecs: HOUR },
  }
}

/** The base settings (if any) and the applied patches, merged into one set of settings. */
export function compose(selected: ReadonlySet<string>, base: Settings = {}): Settings {
  const result: Record<string, Record<string, unknown>> = {}
  // Sections of Settings are plain objects of fields, so merging is by section, then by field.
  const merge = (settings: Settings) => {
    for (const [section, fields] of Object.entries(settings) as [string, Record<string, unknown>][]) result[section] = { ...result[section], ...fields }
  }
  for (const settings of [base, ...applied(selected).map((p) => p.settings)]) merge(settings)
  // After the patches, and on top of them: these depend on what the answers add up to.
  merge(together(result))
  return result
}
