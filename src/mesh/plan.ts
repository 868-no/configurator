import { create } from '@bufbuild/protobuf'
import { Admin, Channel, Config, Mesh, ModuleConfig } from '@meshtastic/protobufs'
import type { ChannelFields, Settings } from '../patches/patches'
import { ownerWithNames, sameNames, type Names } from './names'
import { sameCoordinates, type Coordinates } from './place'
import { channelsWith, type NodeSnapshot } from './readNode'

// Turns settings into the admin messages that put them on a node. Checked
// against the firmware source (src/modules/AdminModule.cpp, v2.8.2):
//
// - Each set_config and set_module_config replaces a whole section, so every
//   section is sent as the node reported it with only our fields changed.
// - The security section is not sent: that is what keeps the keypair. The one
//   exception is putting back the keypair a node had before a factory reset,
//   and only when the node came back from the reset with another one.
// - factory_reset_config wipes the settings, the channels, the owner record
//   and the node database, keeps the private key and Bluetooth pairings, and
//   restarts the node (NodeDB::factoryReset).
// - Between begin_edit_settings and commit_edit_settings nothing is saved to
//   flash and the node does not restart; the commit saves everything and
//   restarts it. Each message does take effect in the node's memory as it
//   arrives, so a write that stops halfway needs a restart (see write.ts).
// - Changing the region makes the firmware turn "ignore MQTT" on and reset the
//   MQTT root topic. So the radio settings go twice when the region changes
//   (the second time the region is no longer new), and MQTT goes after them.
// - Older firmware turns Bluetooth off as soon as MQTT settings arrive, so
//   those are the last thing before the commit.
// - set_fixed_position stores the coordinates and turns "fixed position" on
//   by itself. It goes after the position section, which would otherwise
//   arrive later and could turn it off again.

/**
 * Whether a node with these settings should be marked as not taking direct
 * messages: every role but Client, which is the role of a node someone
 * carries and reads. Undefined while the role is not being set.
 *
 * The firmware sets the mark itself when a node becomes a router, but never
 * clears it when the node is given another role, so both ways are written.
 */
function unmessagableFor(settings: Settings): boolean | undefined {
  const role = settings.device?.role
  return role === undefined ? undefined : role !== Config.Config_DeviceConfig_Role.CLIENT
}

/** The keypair that makes a node itself on the mesh. */
export interface KeyPair {
  publicKey: Uint8Array
  privateKey: Uint8Array
}

const sameBytes = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  a !== undefined && b !== undefined && a.length === b.length && a.every((v, i) => v === b[i])

/** Whether the node no longer has the keypair it had: the one to put back, or undefined when there is nothing to do. */
export function keysToPutBack(snapshot: NodeSnapshot, keys: KeyPair | undefined): KeyPair | undefined {
  return keys && !sameBytes(snapshot.config.security?.privateKey, keys.privateKey) ? keys : undefined
}

/** The one message that resets a node to factory settings. The node restarts, and the link goes with it. */
export const resetStep = (): WriteStep => admin('Resetting to factory settings', { case: 'factoryResetConfig', value: 1 })

/**
 * What writing would change besides the settings themselves. The summary shows
 * these and the plan acts on them, so they are worked out in one place.
 */
export function changesFor(snapshot: NodeSnapshot, settings: Settings, names: Names, place?: Coordinates, keys?: KeyPair) {
  const unmessagable = unmessagableFor(settings)
  return {
    /** The keypair to put back. */
    back: keysToPutBack(snapshot, keys),
    renamed: !sameNames(names, { longName: snapshot.owner?.longName ?? '', shortName: snapshot.owner?.shortName ?? '' }),
    unmessagable,
    /** The mark for direct messages is not what the role calls for. */
    remarked: unmessagable !== undefined && (snapshot.owner?.isUnmessagable ?? false) !== unmessagable,
    /** Where to tell the node it is: only a node that stays put, and only when that is news to it. */
    moved: place && settings.position?.fixedPosition && !sameCoordinates(place, snapshot.position) ? place : undefined,
  }
}

/** The node cannot be written to, for a reason the user should see. */
export class CannotWrite extends Error {}

/** One admin message, with what it carries in words for the progress display. */
export interface WriteStep {
  label: string
  message: Admin.AdminMessage
  /** The node may take another number once this is applied: wait for it to say so before going on. */
  renumbers?: true
}

/** Channel slots on a node (MAX_NUM_CHANNELS in the firmware). */
const CHANNELS = 8

const admin = (label: string, payloadVariant: Admin.AdminMessage['payloadVariant']): WriteStep => ({
  label,
  message: create(Admin.AdminMessageSchema, { payloadVariant }),
})
const config = (label: string, payloadVariant: Config.Config['payloadVariant']) =>
  admin(label, { case: 'setConfig', value: create(Config.ConfigSchema, { payloadVariant }) })
const moduleConfig = (label: string, payloadVariant: ModuleConfig.ModuleConfig['payloadVariant']) =>
  admin(label, { case: 'setModuleConfig', value: create(ModuleConfig.ModuleConfigSchema, { payloadVariant }) })

function need<T>(section: T | undefined, what: string): T {
  if (section === undefined) throw new CannotWrite(`The node did not send its ${what}, so they cannot be changed safely.`)
  return section
}

/**
 * The messages that apply these settings and names to the node this snapshot was read from.
 * `place` is where a fixed node is mounted, when the user gave new coordinates for it.
 * `keys` is the keypair the node had before a factory reset: it is written only if the node has another now.
 */
export function planFor(snapshot: NodeSnapshot, settings: Settings, names: Names, place?: Coordinates, keys?: KeyPair): WriteStep[] {
  if (snapshot.config.security?.isManaged) {
    throw new CannotWrite('This node is in managed mode: it ignores settings sent over USB or Bluetooth.')
  }
  const steps: WriteStep[] = [admin('Starting', { case: 'beginEditSettings', value: true })]

  const { back, renamed, remarked, unmessagable, moved } = changesFor(snapshot, settings, names, place, keys)
  if (back) {
    // Both keys are sent, so the firmware takes them as they are; the node number that follows
    // from the public key changes when the node next starts, which is at the commit.
    const value = create(Config.Config_SecurityConfigSchema, { ...need(snapshot.config.security, 'security settings'), ...back })
    steps.push(config('Keys, as they were before the reset', { case: 'security', value }))
  }
  // The owner record is sent only for a new name or a change in whether the node takes direct messages.
  if (renamed || remarked) {
    const value = ownerWithNames(need(snapshot.owner, 'name'), names, unmessagable)
    steps.push(admin(renamed ? 'Name' : 'Direct messages', { case: 'setOwner', value }))
  }
  if (settings.device) {
    const value = create(Config.Config_DeviceConfigSchema, { ...need(snapshot.config.device, 'device settings'), ...settings.device })
    steps.push(config('Role and announcements', { case: 'device', value }))
  }
  if (settings.position) {
    const value = create(Config.Config_PositionConfigSchema, { ...need(snapshot.config.position, 'position settings'), ...settings.position })
    steps.push(config('Position', { case: 'position', value }))
  }
  if (moved) steps.push(admin('Where it is', { case: 'setFixedPosition', value: create(Mesh.PositionSchema, moved) }))
  if (settings.lora) {
    const now = need(snapshot.config.lora, 'radio settings')
    const value = create(Config.Config_LoRaConfigSchema, { ...now, ...settings.lora })
    // A node with no region yet has no keypair either. Its first region makes one, and its number follows from it.
    const keyless = now.region === Config.Config_LoRaConfig_RegionCode.UNSET && snapshot.config.security?.privateKey.length !== 32
    steps.push({ ...config('Radio', { case: 'lora', value }), ...(keyless ? { renumbers: true as const } : {}) })
    if (value.region !== now.region && !value.ignoreMqtt) steps.push(config('Radio, after the region change', { case: 'lora', value }))
  }
  if (settings.telemetry) {
    const value = create(ModuleConfig.ModuleConfig_TelemetryConfigSchema, {
      ...need(snapshot.moduleConfig.telemetry, 'telemetry settings'),
      ...settings.telemetry,
    })
    steps.push(moduleConfig('Status reports', { case: 'telemetry', value }))
  }
  if (settings.primaryChannel || settings.secondaryChannels) steps.push(...channelSteps(snapshot, settings))
  if (settings.mqtt || settings.mapReport) {
    const now = need(snapshot.moduleConfig.mqtt, 'MQTT settings')
    // The map report settings are part of the MQTT section, and go with it.
    const mapReportSettings = settings.mapReport
      ? create(ModuleConfig.ModuleConfig_MapReportSettingsSchema, { ...(now.mapReportSettings ?? create(ModuleConfig.ModuleConfig_MapReportSettingsSchema)), ...settings.mapReport })
      : now.mapReportSettings
    const value = create(ModuleConfig.ModuleConfig_MQTTConfigSchema, { ...now, ...settings.mqtt, mapReportSettings })
    steps.push(moduleConfig('Internet gateway', { case: 'mqtt', value }))
  }

  steps.push(admin('Saving and restarting', { case: 'commitEditSettings', value: true }))
  return steps
}

/** A channel's settings with ours on top. The position precision lives in the channel's module settings. */
function channelSettings(
  now: Channel.ChannelSettings = create(Channel.ChannelSettingsSchema),
  { positionPrecision, ...fields }: ChannelFields,
): Channel.ChannelSettings {
  const moduleSettings =
    positionPrecision === undefined
      ? now.moduleSettings
      : create(Channel.ModuleSettingsSchema, { ...(now.moduleSettings ?? create(Channel.ModuleSettingsSchema)), positionPrecision })
  return create(Channel.ChannelSettingsSchema, { ...now, ...fields, moduleSettings })
}

/** Every channel slot: the primary first, then the secondaries by name, the rest switched off. */
function channelSteps(snapshot: NodeSnapshot, settings: Settings): WriteStep[] {
  const { names, ...each } = settings.secondaryChannels ?? {}
  if (!names) throw new CannotWrite('The list of channels is not known for this node, so its channels cannot be set.')
  const primary = need(channelsWith(snapshot, Channel.Channel_Role.PRIMARY)[0], 'channels')
  const secondary = channelsWith(snapshot, Channel.Channel_Role.SECONDARY)

  const slots: { role: Channel.Channel_Role; settings?: Channel.ChannelSettings; label: string }[] = [
    {
      role: Channel.Channel_Role.PRIMARY,
      settings: channelSettings(primary, settings.primaryChannel ?? {}),
      label: 'Primary channel',
    },
    // A channel the node already has under this name keeps its other settings.
    ...names.map((name) => {
      const kept = secondary.find((s) => s.name === name)
      return {
        role: Channel.Channel_Role.SECONDARY,
        settings: channelSettings(kept, { ...each, name }),
        label: `Channel ${name}`,
      }
    }),
  ]
  while (slots.length < CHANNELS) slots.push({ role: Channel.Channel_Role.DISABLED, label: 'Unused channel' })
  return slots.map(({ label, ...channel }, index) =>
    admin(label, { case: 'setChannel', value: create(Channel.ChannelSchema, { index, ...channel }) }),
  )
}
