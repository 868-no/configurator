import { create } from '@bufbuild/protobuf'
import { Admin, Channel, Config, ModuleConfig } from '@meshtastic/protobufs'
import type { ChannelFields, Settings } from '../patches/patches'
import { ownerWithNames, sameNames, type Names } from './names'
import type { NodeSnapshot } from './readNode'

// Turns settings into the admin messages that put them on a node. Checked
// against the firmware source (src/modules/AdminModule.cpp, v2.8.2):
//
// - Each set_config and set_module_config replaces a whole section, so every
//   section is sent as the node reported it with only our fields changed.
// - The security section is never sent: that is what keeps the keypair.
// - Between begin_edit_settings and commit_edit_settings nothing is saved and
//   the node does not restart; the commit saves everything and restarts it.
// - Changing the region makes the firmware turn "ignore MQTT" on and reset the
//   MQTT root topic. So the radio settings go twice when the region changes
//   (the second time the region is no longer new), and MQTT goes after them.
// - Older firmware turns Bluetooth off as soon as MQTT settings arrive, so
//   those are the last thing before the commit.

/** The node cannot be written to, for a reason the user should see. */
export class CannotWrite extends Error {}

/** One admin message, with what it carries in words for the progress display. */
export interface Step {
  label: string
  message: Admin.AdminMessage
}

/** Channel slots on a node (MAX_NUM_CHANNELS in the firmware). */
const CHANNELS = 8

const admin = (label: string, payloadVariant: Admin.AdminMessage['payloadVariant']): Step => ({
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

/** The messages that apply these settings and names to the node this snapshot was read from. */
export function planFor(snapshot: NodeSnapshot, settings: Settings, names: Names): Step[] {
  if (snapshot.config.security?.isManaged) {
    throw new CannotWrite('This node is in managed mode: it ignores settings sent over USB or Bluetooth.')
  }
  const steps: Step[] = [admin('Starting', { case: 'beginEditSettings', value: true })]

  if (!sameNames(names, { longName: snapshot.owner?.longName ?? '', shortName: snapshot.owner?.shortName ?? '' })) {
    steps.push(admin('Name', { case: 'setOwner', value: ownerWithNames(need(snapshot.owner, 'name'), names) }))
  }
  if (settings.device) {
    const value = create(Config.Config_DeviceConfigSchema, { ...need(snapshot.config.device, 'device settings'), ...settings.device })
    steps.push(config('Role and announcements', { case: 'device', value }))
  }
  if (settings.position) {
    const value = create(Config.Config_PositionConfigSchema, { ...need(snapshot.config.position, 'position settings'), ...settings.position })
    steps.push(config('Position', { case: 'position', value }))
  }
  if (settings.lora) {
    const now = need(snapshot.config.lora, 'radio settings')
    const value = create(Config.Config_LoRaConfigSchema, { ...now, ...settings.lora })
    steps.push(config('Radio', { case: 'lora', value }))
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
function channelSteps(snapshot: NodeSnapshot, settings: Settings): Step[] {
  const existing = (role: Channel.Channel_Role) => snapshot.channels.filter((c) => c.role === role && c.settings).map((c) => c.settings!)
  const { names, ...each } = settings.secondaryChannels ?? {}
  if (!names) throw new CannotWrite('The list of channels is not known for this node, so its channels cannot be set.')
  const primary = need(existing(Channel.Channel_Role.PRIMARY)[0], 'channels')
  const secondary = existing(Channel.Channel_Role.SECONDARY)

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
