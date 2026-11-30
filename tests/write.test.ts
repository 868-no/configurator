import { beforeEach, describe, expect, it } from 'vitest'
import { Channel, Config } from '@meshtastic/protobufs'
import { connectDemo, demoLog, demoNode, DEMO_NODE_NUM, DEMO_PRIVATE_KEY, DEMO_PUBLIC_KEY, resetDemo, restartDemo } from '../src/mesh/demo'
import { heldFor, hold, release, type Carried } from '../src/mesh/carry'
import { identityOf, sameNode } from '../src/mesh/identity'
import { CannotWrite, keysToPutBack, planFor, resetStep } from '../src/mesh/plan'
import { coordinatesOf } from '../src/mesh/place'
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
    const { before, after } = await configure(fixed)
    expect(after.config.security?.publicKey).toEqual(DEMO_PUBLIC_KEY)
    expect(after.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(demoLog).not.toContain('setConfig:security')
    expect(after.owner).toMatchObject({ ...names, id: '!8a3f21c4' })
    expect(after.config.lora?.txEnabled).toBe(true)
    expect(after.config.lora?.sx126xRxBoostedGain).toBe(before.config.lora?.sx126xRxBoostedGain)
    expect(after.position).toEqual(before.position)
    expect(demoLog).not.toContain('setFixedPosition')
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

  it('tells a fixed node where it is when coordinates are given, and only then', async () => {
    const transport = connectDemo(0)
    const before = await readNode(transport)
    const place = coordinatesOf({ latitude: '60.3913', longitude: '5,3221' })
    expect(place).toEqual({ latitudeI: 603913000, longitudeI: 53221000 })
    const steps = planFor(before, settingsFor(fixed), names, place)
    // After the position section, which would otherwise arrive later and could undo it.
    const kinds = steps.map((s) => s.message.payloadVariant.case)
    expect(kinds.indexOf('setFixedPosition')).toBe(kinds.indexOf('setConfig') + 2)
    await writeNode(transport, DEMO_NODE_NUM, steps)
    const after = await readNode(connectDemo(0))
    expect(after.position).toEqual(place)
    expect(after.config.position?.fixedPosition).toBe(true)

    // The position it already has is not sent again, and a moving node is never given one.
    expect(planFor(after, settingsFor(fixed), names, place).map((s) => s.message.payloadVariant.case)).not.toContain('setFixedPosition')
    const moving = settingsFor(new Set(['move-yes', 'place-person', 'power-battery']))
    expect(planFor(before, moving, names, place).map((s) => s.message.payloadVariant.case)).not.toContain('setFixedPosition')
  })

  it('accepts coordinates in decimal degrees only, and treats empty fields as "keep it"', () => {
    expect(coordinatesOf({ latitude: '', longitude: ' ' })).toBeUndefined()
    expect(coordinatesOf({ latitude: '-33.8688', longitude: '151.2093°' })).toEqual({ latitudeI: -338688000, longitudeI: 1512093000 })
    // Copied from a map: the typographic minus.
    expect(coordinatesOf({ latitude: '\u221233.8688', longitude: '151.2093' })).toEqual({ latitudeI: -338688000, longitudeI: 1512093000 })
    for (const bad of [{ latitude: '91', longitude: '10' }, { latitude: '59', longitude: '181' }, { latitude: '59° 54′', longitude: '10' }, { latitude: '59.9', longitude: '' }]) {
      expect(coordinatesOf(bad), JSON.stringify(bad)).toBeUndefined()
    }
  })

  it('sets a router to one hop and everyone else to three, with power and airtime at the firmware defaults', async () => {
    const router = await configure(fixed)
    expect(router.after.config.lora).toMatchObject({ hopLimit: 1, overrideDutyCycle: false })
    expect(router.after.config.device?.tzdef).toBe('CET-1CEST,M3.5.0,M10.5.0/3')
    // The node answers a power of 0 with the region's limit: that is the setting asked for, not a difference.
    expect(router.after.config.lora?.txPower).toBe(27)
    expect(review(router.settings, router.after).filter((l) => l.changes)).toEqual([])
    resetDemo()
    const carried = await configure(new Set(['move-yes', 'place-person', 'power-battery']))
    expect(carried.after.config.lora?.hopLimit).toBe(3)
    expect(carried.after.config.device?.nodeInfoBroadcastSecs).toBe(21600)
    expect(carried.after.config.position?.broadcastSmartMinimumIntervalSecs).toBe(900)
  })

  it('resets a node to factory settings, then gives it back its name, position and settings, with the keypair it kept', async () => {
    const first = connectDemo(0)
    const before = await readNode(first)
    await writeNode(first, DEMO_NODE_NUM, [resetStep()])
    const blank = await readNode(connectDemo(0))
    expect(blank.owner).toMatchObject({ longName: 'Meshtastic 21c4', shortName: '21c4' })
    expect(blank.channels.filter((c) => c.role === Channel.Channel_Role.SECONDARY)).toEqual([])
    expect(blank.position).toBeUndefined()
    expect(blank.config.lora?.region).toBe(Config.Config_LoRaConfig_RegionCode.UNSET)
    expect(blank.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)

    // Connected again: the names and the position from before, and no need to touch the keys.
    const keys = { publicKey: DEMO_PUBLIC_KEY, privateKey: DEMO_PRIVATE_KEY }
    expect(keysToPutBack(blank, keys)).toBeUndefined()
    const settings = settingsFor(fixed, blank.metadata?.firmwareVersion)
    const second = connectDemo(0)
    await readNode(second)
    demoLog.length = 0
    await writeNode(second, DEMO_NODE_NUM, planFor(blank, settings, names, before.position, keys))
    const after = await readNode(connectDemo(0))
    expect(after.owner).toMatchObject({ ...names, publicKey: DEMO_PUBLIC_KEY })
    expect(after.position).toEqual(before.position)
    expect(after.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(demoLog).not.toContain('setConfig:security')
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
  })

  it('writes the keypair back when a node comes out of a reset with another one, and only then', async () => {
    resetDemo({ resetKeepsKeys: false })
    const first = connectDemo(0)
    const before = identityOf(await readNode(first))
    await writeNode(first, DEMO_NODE_NUM, [resetStep()])
    const blank = await readNode(connectDemo(0))
    expect(blank.config.security?.privateKey).not.toEqual(DEMO_PRIVATE_KEY)
    // Another keypair is another node number, so the node is recognised by its hardware id.
    expect(blank.myInfo.myNodeNum).not.toBe(DEMO_NODE_NUM)
    expect(sameNode(before, identityOf(blank))).toBe(true)
    expect(sameNode({ nodeNum: before.nodeNum }, { nodeNum: blank.myInfo.myNodeNum })).toBe(false)
    expect(sameNode(before, { nodeNum: before.nodeNum, deviceId: 'ff' })).toBe(false)

    const keys = { publicKey: DEMO_PUBLIC_KEY, privateKey: DEMO_PRIVATE_KEY }
    expect(keysToPutBack(blank, keys)).toBe(keys)
    const second = connectDemo(0)
    await readNode(second)
    const steps = planFor(blank, settingsFor(fixed), names, undefined, keys)
    expect(steps.map((s) => s.label)).toContain('Keys, as they were before the reset')
    // Every message goes to the number the node has now; it has its old one back after the restart.
    await writeNode(second, blank.myInfo.myNodeNum, steps)
    const after = await readNode(connectDemo(0))
    expect(after.myInfo.myNodeNum).toBe(DEMO_NODE_NUM)
    expect(after.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(after.config.security?.publicKey).toEqual(DEMO_PUBLIC_KEY)
    // The rest of the security section goes back as the node had it.
    expect(after.config.security?.serialEnabled).toBe(true)
    expect(demoLog.filter((kind) => kind === 'setConfig:security')).toHaveLength(1)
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

  it('leaves a router with core traffic only, as the firmware does, and gives it back to a node that stops being one', async () => {
    const Mode = Config.Config_DeviceConfig_RebroadcastMode
    const router = await configure(fixed)
    expect(router.after.config.device?.rebroadcastMode).toBe(Mode.CORE_PORTNUMS_ONLY)
    expect(review(router.settings, router.after).filter((l) => l.changes)).toEqual([])
    const carried = await configure(new Set(['move-yes', 'place-person', 'power-battery']))
    expect(carried.after.config.device?.rebroadcastMode).toBe(Mode.ALL)
    expect(review(carried.settings, carried.after).filter((l) => l.changes)).toEqual([])
  })

  it('marks every node but a Client as not taking direct messages, and clears the mark on a Client', async () => {
    const unmessagable = (snapshot: { owner?: { isUnmessagable?: boolean } }) => snapshot.owner?.isUnmessagable ?? false
    // A router, then a base node: both marked. The name is not touched by it.
    const router = await configure(fixed)
    expect(unmessagable(router.before)).toBe(false)
    expect(unmessagable(router.after)).toBe(true)
    expect(router.after.owner).toMatchObject({ ...names, id: '!8a3f21c4', publicKey: DEMO_PUBLIC_KEY })
    const base = await configure(new Set(['move-no', 'place-building', 'power-mains', 'internet-no']))
    expect(unmessagable(base.after)).toBe(true)
    // Already marked: the owner record is not sent again.
    expect(demoLog.filter((kind) => kind === 'setOwner')).toHaveLength(1)

    // The same node carried by someone: the firmware would leave the mark, so it is cleared.
    const carried = await configure(new Set(['move-yes', 'place-person', 'power-battery']))
    expect(unmessagable(carried.after)).toBe(false)
    expect(planFor(carried.after, carried.settings, names).map((s) => s.label)).not.toContain('Direct messages')
    // On a vehicle the role is Client base, so it is marked again.
    expect(unmessagable((await configure(new Set(['move-yes', 'place-vehicle', 'power-battery']))).after)).toBe(true)
  })

  it('leaves the owner record alone while the role is not being set and the name is the same', async () => {
    await configure(new Set(['power-solar']))
    expect(demoLog).not.toContain('setOwner')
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

  it('says to restart the node when the connection is lost before the commit: what was sent is in effect until then', async () => {
    const transport = connectDemo(0)
    const before = await readNode(transport)
    const steps = planFor(before, settingsFor(fixed), names)
    const send = transport.send.bind(transport)
    let sent = 0
    transport.send = async (payload) => {
      if (++sent === 5) return transport.onClose('The device was unplugged.')
      await send(payload)
    }
    await expect(writeNode(transport, DEMO_NODE_NUM, steps)).rejects.toThrow(/connection was lost.*unplugged.*Restart the node/)
    // Nothing was saved, but the node is running with the first few messages applied, and a read shows them.
    expect(demoNode.device.role).toBe(Config.Config_DeviceConfig_Role.CLIENT)
    const running = await readNode(connectDemo(0))
    expect(running.config.device?.role).toBe(Config.Config_DeviceConfig_Role.ROUTER)
    expect(running.channels.find((c) => c.index === 1)?.settings?.name).toBe('Hytta')
    // Switched off and on, it is as it was.
    restartDemo()
    const after = await readNode(connectDemo(0))
    expect(after.config.device?.role).toBe(Config.Config_DeviceConfig_Role.CLIENT)
    expect(after.config.lora?.region).toBe(Config.Config_LoRaConfig_RegionCode.EU_868)
    expect(after.channels.find((c) => c.index === 1)?.settings?.name).toBe('Hytta')
  })

  it('is refused MQTT of its own by a node with neither Wi-Fi nor Ethernet, as the firmware does', async () => {
    resetDemo({ hasWifi: false })
    const transport = connectDemo(0)
    const before = await readNode(transport)
    expect(before.metadata?.hasWifi).toBe(false)
    await expect(writeNode(transport, DEMO_NODE_NUM, planFor(before, settingsFor(fixed), names))).rejects.toThrow(
      /"Internet gateway" was not accepted: the node rejected the values\. Restart the node/,
    )
    expect(demoLog).not.toContain('commitEditSettings')
    // Offline, the same node takes everything.
    resetDemo({ hasWifi: false })
    const offline = await configure(new Set(['move-no', 'place-tower', 'power-solar', 'internet-no']))
    expect(review(offline.settings, offline.after).filter((l) => l.changes)).toEqual([])
  })

  it('writes a brand-new node, which takes its number when it is given its first region', async () => {
    // As it comes from the factory: no region, no keypair, a number that will not last.
    demoNode.nodeNum = 0x0a0b0c0d
    demoNode.lora.region = Config.Config_LoRaConfig_RegionCode.UNSET
    demoNode.security.privateKey = new Uint8Array()
    demoNode.security.publicKey = new Uint8Array()
    const transport = connectDemo(0)
    const before = await readNode(transport)
    expect(identityOf(before).keys).toBe('public-only') // as the real node reads in this state
    const settings = settingsFor(fixed)
    const steps = planFor(before, settings, names)
    expect(steps.filter((s) => s.renumbers).map((s) => s.label)).toEqual(['Radio'])
    // The node answers "no response" to the message that moved it, says its new number, and takes the rest there.
    await writeNode(transport, 0x0a0b0c0d, steps)
    const after = await readNode(connectDemo(0))
    expect(after.myInfo.myNodeNum).toBe(DEMO_NODE_NUM)
    expect(after.config.security?.privateKey).toEqual(DEMO_PRIVATE_KEY)
    expect(review(settings, after).filter((l) => l.changes)).toEqual([])
    // A node that has its keypair is not waited for.
    expect(planFor(after, settings, names).some((s) => s.renumbers)).toBe(false)
  })

  it('still fails a step that may move the node when the node neither moves nor confirms', async () => {
    demoNode.lora.region = Config.Config_LoRaConfig_RegionCode.UNSET
    demoNode.security.privateKey = new Uint8Array()
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    const send = transport.send.bind(transport)
    let sent = 0
    transport.send = (payload) => (++sent === 5 ? Promise.resolve() : send(payload)) // "Radio" is swallowed
    await expect(writeNode(transport, DEMO_NODE_NUM, steps, undefined, 20, 20)).rejects.toThrow(/did not confirm "Radio"\. Restart the node/)
  })

  it('reports a message that could not be sent, with the same advice', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    const send = transport.send.bind(transport)
    let sent = 0
    transport.send = (payload) => (++sent === 4 ? Promise.reject(new Error('GATT operation failed')) : send(payload))
    await expect(writeNode(transport, DEMO_NODE_NUM, steps)).rejects.toThrow(/"Position" could not be sent: GATT operation failed\. Restart the node/)
  })

  it('holds what a reset took for each node separately, and lets go of it only for the node it went back to', () => {
    const entry = (deviceId: string, nodeNum: number, longName: string): Carried => ({
      node: { deviceId, nodeNum },
      names: { longName, shortName: longName.slice(0, 3) },
      place: { latitude: '', longitude: '' },
    })
    let held: Carried[] = []
    held = hold(held, entry('aa', 1, 'Alpha'))
    held = hold(held, entry('bb', 2, 'Bravo'))
    // Alpha comes back with another number: still recognised, and Bravo's is untouched.
    expect(heldFor(held, { deviceId: 'aa', nodeNum: 99 })?.names.longName).toBe('Alpha')
    expect(heldFor(held, { deviceId: 'cc', nodeNum: 1 })).toBeUndefined()
    held = release(held, { deviceId: 'aa', nodeNum: 99 })
    expect(held.map((c) => c.names.longName)).toEqual(['Bravo'])
    // Reset again before it was written: the newer entry replaces the older.
    held = hold(held, entry('bb', 2, 'Bravo two'))
    expect(held.map((c) => c.names.longName)).toEqual(['Bravo two'])
  })

  it('addresses the node by the number it has now: a node ignores what is meant for another', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    await expect(writeNode(transport, 0x01020304, steps, undefined, 20)).rejects.toThrow(/did not confirm "Starting"/)
    expect(demoNode.device.role).toBe(Config.Config_DeviceConfig_Role.CLIENT)
  })

  it('stops when the node does not confirm a step', async () => {
    const transport = connectDemo(0)
    const steps = planFor(await readNode(transport), settingsFor(fixed), names)
    transport.send = () => Promise.resolve() // a node that swallows everything
    await expect(writeNode(transport, DEMO_NODE_NUM, steps, undefined, 20)).rejects.toThrow(/did not confirm "Starting"\. Restart the node/)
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
