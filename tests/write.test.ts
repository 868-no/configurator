import { beforeEach, describe, expect, it } from 'vitest'
import { Channel, Config } from '@meshtastic/protobufs'
import { connectDemo, demoLog, demoNode, DEMO_NODE_NUM, DEMO_PRIVATE_KEY, DEMO_PUBLIC_KEY, resetDemo } from '../src/mesh/demo'
import { CannotWrite, planFor } from '../src/mesh/plan'
import { readNode } from '../src/mesh/readNode'
import { writeNode } from '../src/mesh/write'
import { review } from '../src/patches/describe'
import { baseFor, compose } from '../src/patches/patches'

const names = { longName: 'Vettakollen Nord', shortName: 'VKN' }
const fixed = new Set(['move-no', 'place-tower', 'power-solar', 'internet-yes', 'region-3'])
const settingsFor = (selected: Set<string>, firmware = demoNode.firmware) => compose(selected, baseFor(firmware))

/** Connects, writes these answers, and reads the node again over a new connection. */
async function configure(selected: Set<string>, as = names) {
  const transport = connectDemo(0)
  const before = await readNode(transport)
  const settings = settingsFor(selected)
  await writeNode(transport, DEMO_NODE_NUM, planFor(before, settings, as))
  return { before, settings, after: await readNode(connectDemo(0)) }
}

beforeEach(() => resetDemo())

describe('writing to a node', () => {
  it('leaves the node with every setting asked for, and nothing left to change', async () => {
    const { before, settings, after } = await configure(fixed)
    expect(review(settings, before).filter((l) => l.changes).length).toBeGreaterThan(10)
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('shares the position on the primary channel only, and reports it to the map as roughly', async () => {
    const { settings, after } = await configure(new Set([...fixed, 'share-14']))
    const precision = (role: Channel.Channel_Role) =>
      after.channels.filter((c) => c.role === role).map((c) => c.settings?.moduleSettings?.positionPrecision ?? 0)
    expect(precision(Channel.Channel_Role.PRIMARY)).toEqual([14])
    expect(precision(Channel.Channel_Role.SECONDARY)).toEqual([0, 0, 0, 0, 0])
    expect(after.moduleConfig.mqtt).toMatchObject({ enabled: true, mapReportingEnabled: true })
    expect(after.moduleConfig.mqtt?.mapReportSettings).toMatchObject({ shouldReportLocation: true, positionPrecision: 14, publishIntervalSecs: 3600 })
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('stops a node that shared its position from sharing it, on the mesh and on the map', async () => {
    await configure(new Set([...fixed, 'share-15']))
    const { settings, after } = await configure(new Set([...fixed, 'share-no']))
    expect(after.channels.map((c) => c.settings?.moduleSettings?.positionPrecision ?? 0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
    expect(after.moduleConfig.mqtt?.mapReportingEnabled).toBe(false)
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('keeps the keypair, the name and everything it was not asked to set', async () => {
    const { after } = await configure(fixed)
    expect(after.config.security?.publicKey).toEqual(DEMO_PUBLIC_KEY)
    expect(after.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(demoLog).not.toContain('setConfig:security')
    expect(demoLog).not.toContain('setOwner')
    expect(after.owner).toMatchObject({ ...names, id: '!8a3f21c4' })
    expect(after.config.lora?.hopLimit).toBe(3)
    expect(after.config.lora?.txEnabled).toBe(true)
  })

  it('puts the node on the Norwegian mesh: narrow region, no stale frequency, MQTT accepted', async () => {
    const { after } = await configure(fixed)
    expect(after.config.lora).toMatchObject({
      region: Config.Config_LoRaConfig_RegionCode.EU_N_868,
      usePreset: true,
      modemPreset: Config.Config_LoRaConfig_ModemPreset.NARROW_FAST,
      overrideFrequency: 0,
      channelNum: 0,
      configOkToMqtt: true,
      // The firmware turns this on when the region changes: it must be off again afterwards.
      ignoreMqtt: false,
    })
    expect(demoLog.filter((kind) => kind === 'setConfig:lora')).toHaveLength(2)
    // The region change resets the topic, so MQTT must have been sent after the radio settings.
    expect(after.moduleConfig.mqtt).toMatchObject({ enabled: true, address: 'mqtt.868.no', root: 'msh/EU_868/NO/Østlandet' })
    expect(demoLog.indexOf('setModuleConfig:mqtt')).toBeGreaterThan(demoLog.lastIndexOf('setConfig:lora'))
  })

  it('sends the radio settings once when the region stays the same', async () => {
    await configure(fixed)
    resetDemo({ ...demoNode })
    await configure(fixed)
    expect(demoLog.filter((kind) => kind === 'setConfig:lora')).toHaveLength(1)
  })

  it('replaces the channel list: primary, the five regions, the rest switched off', async () => {
    const { after } = await configure(fixed)
    const channels = [...after.channels].sort((a, b) => a.index - b.index)
    expect(channels.map((c) => `${Channel.Channel_Role[c.role]}:${c.settings?.name ?? ''}`)).toEqual([
      'PRIMARY:',
      'SECONDARY:Nord-Norge',
      'SECONDARY:Trøndelag',
      'SECONDARY:Vestlandet',
      'SECONDARY:Østlandet',
      'SECONDARY:Sørlandet',
      'DISABLED:',
      'DISABLED:',
    ])
    expect(channels[0].settings).toMatchObject({ psk: new Uint8Array([1]), uplinkEnabled: true })
    for (const c of channels.slice(1, 6)) expect(c.settings).toMatchObject({ psk: new Uint8Array([1]), uplinkEnabled: true, downlinkEnabled: true })
  })

  it('writes a moving node without Internet access: MQTT and every uplink and downlink off', async () => {
    const { settings, after } = await configure(new Set(['move-yes', 'place-person', 'power-battery']))
    expect(after.moduleConfig.mqtt?.enabled).toBe(false)
    expect(after.channels.some((c) => c.settings?.uplinkEnabled || c.settings?.downlinkEnabled)).toBe(false)
    expect(after.config.position).toMatchObject({ fixedPosition: false, positionBroadcastSmartEnabled: true, positionBroadcastSecs: 10800 })
    expect(after.moduleConfig.telemetry?.deviceTelemetryEnabled).toBe(false)
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('changes the name only when a new one is given, and leaves the rest of the owner record alone', async () => {
    const { after } = await configure(fixed, { longName: ' Grefsenkollen ', shortName: 'GRF' })
    expect(after.owner).toMatchObject({ longName: 'Grefsenkollen', shortName: 'GRF', id: '!8a3f21c4', publicKey: DEMO_PUBLIC_KEY })
    expect(demoLog.filter((kind) => kind === 'setOwner')).toHaveLength(1)
  })

  it('sets the radio by hand on firmware 2.7, with the primary channel named', async () => {
    resetDemo({ firmware: '2.7.26.54e0d8d' })
    const { settings, after } = await configure(fixed)
    expect(after.config.lora).toMatchObject({ region: Config.Config_LoRaConfig_RegionCode.EU_868, usePreset: false, bandwidth: 62, spreadFactor: 7, codingRate: 6 })
    expect(after.config.lora?.overrideFrequency).toBeCloseTo(869.44165, 4)
    expect(after.channels.find((c) => c.index === 0)?.settings?.name).toBe('NarrowFast')
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('wraps everything in one transaction, ending with the commit', async () => {
    await configure(fixed)
    expect(demoLog[0]).toBe('beginEditSettings')
    expect(demoLog.at(-1)).toBe('commitEditSettings')
    expect(demoLog.filter((kind) => kind === 'setChannel')).toHaveLength(8)
  })

  it('saves nothing when the connection is lost before the commit', async () => {
    const transport = connectDemo(0)
    const before = await readNode(transport)
    const steps = planFor(before, settingsFor(fixed), names)
    const send = transport.send.bind(transport)
    let sent = 0
    transport.send = async (payload) => {
      if (++sent === 5) return transport.onClose('The device was unplugged.')
      await send(payload)
    }
    await expect(writeNode(transport, DEMO_NODE_NUM, steps)).rejects.toThrow(/connection was lost.*unplugged/)
    const after = await readNode(connectDemo(0))
    expect(after.config.lora?.region).toBe(Config.Config_LoRaConfig_RegionCode.EU_868)
    expect(after.channels.find((c) => c.index === 1)?.settings?.name).toBe('Hytta')
  })

  it('stops when the node does not confirm a step', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    transport.send = () => Promise.resolve() // a node that swallows everything
    await expect(writeNode(transport, DEMO_NODE_NUM, steps, undefined, 20)).rejects.toThrow(/did not confirm "Starting"/)
  })

  it('stops with the reason when the node refuses a step', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    const channel = steps.find((s) => s.message.payloadVariant.case === 'setChannel')!
    if (channel.message.payloadVariant.case === 'setChannel') channel.message.payloadVariant.value.index = 99
    await expect(writeNode(transport, DEMO_NODE_NUM, steps)).rejects.toThrow(/not accepted: the node rejected the values/)
    expect(demoLog).not.toContain('commitEditSettings')
  })

  it('reports progress step by step', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    const seen: string[] = []
    await writeNode(transport, DEMO_NODE_NUM, steps, (done, label) => seen.push(`${done}:${label}`))
    expect(seen[0]).toBe('0:Starting')
    expect(seen).toContain(`${steps.length - 1}:Saving and restarting`)
    expect(seen.at(-1)).toBe(`${steps.length}:Done`)
  })

  it('refuses a managed node, and a node that did not send what would be changed', async () => {
    resetDemo()
    demoNode.security.isManaged = true
    const managed = await readNode(connectDemo(0))
    expect(() => planFor(managed, settingsFor(fixed), names)).toThrow(CannotWrite)
    expect(() => planFor(managed, settingsFor(fixed), names)).toThrow(/managed mode/)

    resetDemo()
    const partial = await readNode(connectDemo(0))
    delete partial.config.lora
    expect(() => planFor(partial, settingsFor(fixed), names)).toThrow(/did not send its radio settings/)
  })
})
