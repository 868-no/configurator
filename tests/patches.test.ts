import { describe as suite, expect, it } from 'vitest'
import { describe } from '../src/patches/describe'
import { applied, askedGroups, baseFor, canCombine, choose, clearGroup, compose, fitted, groups, isLegacy, options, patches, precisions, regions, restore, steps } from '../src/patches/patches'

const fields = (settings: object) =>
  Object.entries(settings as Record<string, object | undefined>).flatMap(([section, values]) => Object.keys(values ?? {}).map((f) => `${section}.${f}`))
const byId = (id: string) => patches.find((p) => p.id === id)!
const answer = (...ids: string[]) => ids.reduce<ReadonlySet<string>>((selected, id) => choose(selected, byId(id)), new Set())
const base = baseFor('2.8.2.d5f1619')!
const base27 = baseFor('2.7.26.54e0d8d')!

suite('patches', () => {
  it('have unique ids, and every question has answers', () => {
    expect(new Set(patches.map((p) => p.id)).size).toBe(patches.length)
    for (const p of patches) expect(groups.map((g) => g.id)).toContain(p.group)
    for (const g of groups) expect(patches.filter((p) => p.group === g.id).length).toBeGreaterThan(1)
    for (const g of groups) if (g.when) expect(byId(g.when)).toBeDefined()
    for (const p of patches) for (const id of p.implies ?? []) expect(byId(id)).toBeDefined()
  })

  it('carry nothing that identifies a node', () => {
    for (const settings of [base, base27, ...patches.map((p) => p.settings)]) {
      expect(Object.keys(settings)).not.toContain('security')
      expect(Object.keys(settings)).not.toContain('owner')
      expect(JSON.stringify(settings)).not.toMatch(/Key|longName|shortName|latitude|longitude|wifi/)
    }
  })

  it('never set the same field from two patches that can be chosen together', () => {
    for (const a of patches) {
      for (const b of patches) {
        if (!canCombine(a, b)) continue
        const shared = fields(a.settings).filter((f) => fields(b.settings).includes(f))
        expect(shared, `${a.id} and ${b.id}`).toEqual([])
      }
    }
  })

  it('never set a field the always-applied settings own', () => {
    for (const p of patches) {
      for (const always of [base, base27]) {
        expect(fields(p.settings).filter((f) => fields(always).includes(f)), p.id).toEqual([])
      }
    }
  })

  it('know which answers exclude each other', () => {
    expect(canCombine(byId('move-yes'), byId('move-no'))).toBe(false)
    expect(canCombine(byId('move-yes'), byId('internet-yes'))).toBe(false)
    expect(canCombine(byId('move-yes'), byId('internet-no'))).toBe(true) // implied
    expect(canCombine(byId('move-yes'), byId('region-0'))).toBe(false)
    expect(canCombine(byId('internet-no'), byId('region-0'))).toBe(false)
    expect(canCombine(byId('move-no'), byId('region-0'))).toBe(true)
    expect(canCombine(byId('power-solar'), byId('region-0'))).toBe(true)
  })

  it('can describe every setting they carry', () => {
    for (const settings of [base, base27, ...patches.map((p) => p.settings)]) {
      expect(describe(settings)).toHaveLength(fields(settings).length)
    }
  })

  it('ask about Internet access only for a fixed node, and about the region only with Internet access', () => {
    const ids = (selected: ReadonlySet<string>) => askedGroups(selected).map((g) => g.id)
    expect(ids(new Set())).toEqual(['move', 'share', 'power'])
    expect(ids(answer('move-yes'))).toEqual(['move', 'place', 'share', 'power'])
    expect(ids(answer('move-no'))).toEqual(['move', 'place', 'share', 'power', 'internet'])
    expect(ids(answer('move-no', 'internet-no'))).toEqual(['move', 'place', 'share', 'power', 'internet'])
    expect(ids(answer('move-no', 'internet-yes'))).toEqual(['move', 'place', 'share', 'power', 'internet', 'region'])
  })

  it('skip the question about Internet access for hardware with no network, and count it as No', () => {
    const bare = { network: false }
    const able = { network: true }
    const online = answer('move-no', 'place-tower', 'share-14', 'power-solar', 'internet-yes', 'region-3')
    expect(askedGroups(online, able).map((g) => g.id)).toEqual(['move', 'place', 'share', 'power', 'internet', 'region'])
    // The answer about Internet access and the region that followed from it are set aside, not lost.
    const fit = fitted(online, bare)
    expect([...fit].sort()).toEqual(['internet-no', 'move-no', 'place-tower', 'power-solar', 'share-14'])
    expect([...online]).toContain('internet-yes')
    expect(askedGroups(fit, bare).map((g) => g.id)).toEqual(['move', 'place', 'share', 'power'])
    expect(steps(fit, bare).map((s) => s.id)).toEqual(['move', 'place', 'share', 'power', 'summary'])
    expect(steps(fit, bare).at(-1)?.open).toBe(true)
    expect(compose(fit).mqtt).toEqual({ enabled: false, mapReportingEnabled: false })
    // Hardware that can is left exactly as answered.
    expect([...fitted(online, able)].sort()).toEqual([...online].sort())
    for (const g of groups) if (g.needs) expect(byId(g.needs.otherwise).group).toBe(g.id)
  })

  it('offer only the locations that fit whether the node moves', () => {
    const place = groups.find((g) => g.id === 'place')!
    const offered = (...ids: string[]) => options(place, answer(...ids)).map((p) => p.id)
    expect(offered()).toEqual([])
    expect(offered('move-yes')).toEqual(['place-person', 'place-vehicle'])
    expect(offered('move-no')).toEqual(['place-building', 'place-tower'])
    expect([...choose(answer('move-no', 'place-tower'), byId('move-yes'))]).toEqual(['move-yes'])
    expect(canCombine(byId('place-person'), byId('move-no'))).toBe(false)
    expect(canCombine(byId('place-person'), byId('internet-yes'))).toBe(false)
    expect(canCombine(byId('place-tower'), byId('internet-yes'))).toBe(true)
  })

  it('lay the questions out as steps, open up to the first unanswered one', () => {
    const view = (...ids: string[]) => steps(answer(...ids)).map((s) => `${s.id}${s.answer ? '=' + s.answer.id : ''}${s.open ? '' : ' (closed)'}`)
    expect(view()).toEqual(['move', 'share (closed)', 'power (closed)', 'summary (closed)'])
    expect(view('move-no')).toEqual(['move=move-no', 'place', 'share (closed)', 'power (closed)', 'internet (closed)', 'summary (closed)'])
    expect(view('move-no', 'power-solar')).toEqual(['move=move-no', 'place', 'share (closed)', 'power=power-solar (closed)', 'internet (closed)', 'summary (closed)'])
    expect(view('move-yes', 'place-person', 'share-no', 'power-mains')).toEqual(['move=move-yes', 'place=place-person', 'share=share-no', 'power=power-mains', 'summary'])
  })

  it('restore stored answers, dropping what no longer exists or fits', () => {
    expect([...restore(['move-no', 'place-tower', 'power-solar'])].sort()).toEqual(['move-no', 'place-tower', 'power-solar'])
    expect([...restore(['move-yes', 'place-tower', 'internet-yes', 'region-2', 'gone'])]).toEqual(['move-yes'])
    expect([...restore([])]).toEqual([])
  })

  it('treat a moving node as having no Internet access', () => {
    const fixed = answer('move-no', 'internet-yes', 'region-3', 'power-solar')
    expect(compose(fixed).mqtt).toEqual({
      enabled: true,
      address: 'mqtt.868.no',
      username: 'meshdev',
      password: 'large4cats',
      tlsEnabled: false,
      encryptionEnabled: true,
      proxyToClientEnabled: false,
      root: 'msh/EU_868/NO/Østlandet',
    })
    const moving = choose(fixed, byId('move-yes'))
    expect([...moving].sort()).toEqual(['move-yes', 'power-solar'])
    expect(applied(moving).map((p) => p.id)).toEqual(['move-yes', 'power-solar', 'internet-no'])
    expect(compose(moving).mqtt).toEqual({ enabled: false })
    expect(compose(moving).primaryChannel).toEqual({ uplinkEnabled: false, downlinkEnabled: false })
    expect(compose(moving).secondaryChannels).toEqual({ uplinkEnabled: false, downlinkEnabled: false })
  })

  it('keep one answer per question, and can clear it', () => {
    const selected = answer('power-mains', 'power-battery', 'move-no', 'internet-no')
    expect([...selected].sort()).toEqual(['internet-no', 'move-no', 'power-battery'])
    expect([...clearGroup(selected, 'power')].sort()).toEqual(['internet-no', 'move-no'])
    expect([...clearGroup(answer('move-no', 'internet-yes', 'region-1'), 'move')]).toEqual([])
    expect([...clearGroup(answer('move-no', 'internet-yes', 'region-1'), 'internet')]).toEqual(['move-no'])
  })

  it('follow CONFIGURATION.md for what is always applied', () => {
    expect(base.lora).toEqual({
      region: 32,
      usePreset: true,
      modemPreset: 12,
      configOkToMqtt: true,
      ignoreMqtt: false,
      overrideDutyCycle: false,
      txPower: 0,
      channelNum: 0,
      overrideFrequency: 0,
    })
    expect(base.device).toEqual({ tzdef: 'CET-1CEST,M3.5.0,M10.5.0/3' })
    expect(base27.device).toEqual(base.device)
    expect(base.primaryChannel).toEqual({ name: '', psk: new Uint8Array([1]) })
    expect(base.secondaryChannels).toEqual({
      names: ['Nord-Norge', 'Trøndelag', 'Vestlandet', 'Østlandet', 'Sørlandet'],
      psk: new Uint8Array([1]),
    })
    expect(regions.map((name) => byId(`region-${regions.indexOf(name)}`).settings.mqtt?.root)).toEqual(
      regions.map((name) => `msh/EU_868/NO/${name}`),
    )
  })

  it('follow CONFIGURATION.md for firmware 2.7', () => {
    expect(isLegacy('2.7.26.54e0d8d')).toBe(true)
    expect(isLegacy('2.8.0.abc')).toBe(false)
    expect(baseFor('3.0.1')).toBe(base)
    expect(baseFor(undefined)).toBeUndefined()
    expect(base27.lora).toMatchObject({
      usePreset: false,
      bandwidth: 62,
      spreadFactor: 7,
      codingRate: 6,
      overrideFrequency: 869.44165,
      configOkToMqtt: true,
      ignoreMqtt: false,
      overrideDutyCycle: false,
      txPower: 0,
    })
    expect(base27.lora).not.toHaveProperty('modemPreset')
    expect(base27.primaryChannel?.name).toBe('NarrowFast')
    expect(base27.secondaryChannels).toEqual(base.secondaryChannels)
  })

  it('follow CONFIGURATION.md for the answers', () => {
    expect(byId('move-yes').settings).toEqual({
      device: { nodeInfoBroadcastSecs: 21600 },
      position: { gpsMode: 1, positionBroadcastSmartEnabled: true, broadcastSmartMinimumIntervalSecs: 900, positionBroadcastSecs: 10800, fixedPosition: false },
    })
    expect(byId('move-no').settings).toEqual({
      device: { nodeInfoBroadcastSecs: 43200 },
      position: { gpsMode: 0, positionBroadcastSmartEnabled: false, positionBroadcastSecs: 43200, fixedPosition: true },
    })
    for (const id of ['power-mains', 'power-battery']) {
      const telemetry = byId(id).settings.telemetry!
      expect(Object.keys(telemetry).length).toBe(5)
      expect(Object.values(telemetry).every((v) => v === false)).toBe(true)
    }
    expect(byId('power-solar').settings).toEqual({
      telemetry: {
        deviceTelemetryEnabled: true,
        deviceUpdateInterval: 10800,
        environmentMeasurementEnabled: false,
        airQualityEnabled: false,
        powerMeasurementEnabled: false,
        healthMeasurementEnabled: false,
      },
    })
    const roles = ['place-person', 'place-building', 'place-vehicle', 'place-tower'].map((id) => byId(id).settings.device?.role)
    expect(roles).toEqual([0, 12, 12, 2]) // CLIENT, CLIENT_BASE, CLIENT_BASE, ROUTER
    // A router's own messages are passed on once, everyone else's three times.
    const hops = ['place-person', 'place-building', 'place-vehicle', 'place-tower'].map((id) => byId(id).settings.lora?.hopLimit)
    expect(hops).toEqual([3, 3, 3, 1])
    expect(byId('place-person').note).toBeUndefined()
    expect(byId('place-building').note).toBe(byId('place-vehicle').note)
    expect(byId('place-tower').note).toContain('neighbouring routers')
    expect(byId('internet-yes').settings.primaryChannel).toEqual({ uplinkEnabled: true, downlinkEnabled: false })
    expect(byId('internet-yes').settings.mqtt).toMatchObject({ tlsEnabled: false, encryptionEnabled: true, proxyToClientEnabled: false })
    expect(byId('internet-yes').settings.secondaryChannels).toEqual({ uplinkEnabled: true, downlinkEnabled: true })
  })

  it('follow CONFIGURATION.md for sharing the position', () => {
    const share = groups.find((g) => g.id === 'share')!
    expect(groups.map((g) => g.id).indexOf('share')).toBe(groups.map((g) => g.id).indexOf('place') + 1)
    expect(share.help).toMatch(/find users in your area.*diagnosing the network.*privacy concerns/)
    // Meshtastic's own steps, as far as the firmware honours them on a default-key channel and in a map report.
    expect(precisions).toEqual([
      { bits: 12, label: '5.8 km' },
      { bits: 13, label: '2.9 km' },
      { bits: 14, label: '1.5 km' },
      { bits: 15, label: '700 m' },
    ])
    const scale = options(share, new Set()).filter((p) => p.slide)
    expect(scale.map((p) => p.slide)).toEqual(precisions.map((p) => p.label))
    expect(share.slider!.start).toBe('share-14') // 1.5 km
    // Shared on the primary channel only, as roughly as chosen.
    expect(byId('share-14').settings).toEqual({ primaryChannel: { positionPrecision: 14 }, secondaryChannels: { positionPrecision: 0 } })
    expect(byId('share-no').settings).toEqual({ primaryChannel: { positionPrecision: 0 }, secondaryChannels: { positionPrecision: 0 } })
  })

  it('report an online node to the map only when it shares its position, and as roughly', () => {
    const online = ['move-no', 'internet-yes', 'region-3']
    const shared = compose(answer(...online, 'share-12'))
    expect(shared.mqtt).toMatchObject({ enabled: true, mapReportingEnabled: true })
    expect(shared.mapReport).toEqual({ shouldReportLocation: true, positionPrecision: 12, publishIntervalSecs: 3600 })
    expect(describe(shared)).toEqual(
      expect.arrayContaining([
        'Position shared on the primary channel, to within about 5.8 km',
        'Position not shared on the secondary channels',
        'Reports to the map on',
        'Reported to the map every hour',
        'Position on the map to within about 5.8 km',
        'Agrees to its position being shown on the map',
      ]),
    )

    const kept = compose(answer(...online, 'share-no'))
    expect(kept.mqtt).toMatchObject({ enabled: true, mapReportingEnabled: false })
    expect(kept.mapReport).toBeUndefined()
    expect(describe(kept)).toContain('Position not shared on the primary channel')

    // Without Internet access nothing reaches the map, and an old map setting must not outlive the answer.
    for (const selected of [answer('move-no', 'internet-no', 'share-15'), answer('move-yes', 'share-15'), answer('move-yes', 'share-no')]) {
      expect(compose(selected).mqtt).toEqual({ enabled: false, mapReportingEnabled: false })
      expect(compose(selected).mapReport).toBeUndefined()
    }
    // Until both questions are answered, the map settings are left alone.
    for (const selected of [answer(...online), answer('share-15'), answer('share-no')]) {
      expect(compose(selected).mqtt ?? {}).not.toHaveProperty('mapReportingEnabled')
      expect(compose(selected).mapReport).toBeUndefined()
    }
  })

  it('set, in every answer to a question, each setting that any of its answers sets', () => {
    // Otherwise a node keeps what an earlier answer gave it when the opposite one is chosen later.
    // Follow-up settings that only mean something under one answer are the exceptions.
    const onlyUnderOneAnswer = ['position.broadcastSmartMinimumIntervalSecs', 'telemetry.deviceUpdateInterval', 'mqtt.address', 'mqtt.username', 'mqtt.password', 'mqtt.tlsEnabled', 'mqtt.encryptionEnabled', 'mqtt.proxyToClientEnabled']
    for (const group of groups) {
      const answers = patches.filter((p) => p.group === group.id)
      const all = [...new Set(answers.flatMap((p) => fields(p.settings)))].filter((f) => !onlyUnderOneAnswer.includes(f))
      for (const p of answers) expect(all.filter((f) => !fields(p.settings).includes(f)), p.id).toEqual([])
    }
  })

  it('have a router report its status however it is powered, twice a day', () => {
    // 12 hours is the least the firmware lets a router have, so that is what a solar router gets too.
    for (const power of ['power-mains', 'power-battery', 'power-solar']) {
      expect(compose(answer('move-no', 'place-tower', power)).telemetry).toMatchObject({ deviceTelemetryEnabled: true, deviceUpdateInterval: 43200 })
    }
    expect(compose(answer('move-no', 'place-building', 'power-solar')).telemetry).toMatchObject({ deviceUpdateInterval: 10800 })
    expect(compose(answer('move-no', 'place-tower', 'power-mains')).telemetry).toMatchObject({ environmentMeasurementEnabled: false })
    expect(compose(answer('move-no', 'place-building', 'power-mains')).telemetry).toMatchObject({ deviceTelemetryEnabled: false })
    expect(describe(compose(answer('move-no', 'place-tower', 'power-mains'), base))).toEqual(
      expect.arrayContaining(['Battery voltage and uptime every 12 hours', 'Its messages are passed on up to 1 time', 'Clock on Norwegian time', 'Keeps to the legal limit on airtime', 'Transmit power: the most the region allows']),
    )
    expect(describe(compose(answer('move-yes', 'place-person')))).toEqual(
      expect.arrayContaining(['Name and hardware announced every 6 hours', 'Position at most every 15 minutes', 'Its messages are passed on up to 3 times']),
    )
  })

  it('merge into one configuration on top of the always-applied settings', () => {
    const settings = compose(answer('move-no', 'power-solar', 'internet-yes', 'region-1'), base)
    expect(describe(settings)).toEqual(
      expect.arrayContaining([
        'Region EU 868 (Narrow)',
        'Modem preset Narrow fast',
        'Name and hardware announced every 12 hours',
        'Fixed position: reports one position, whatever the GPS says',
        'Position at least every 12 hours',
        'Battery voltage and uptime every 3 hours',
        'Topic msh/EU_868/NO/Trøndelag',
        'Primary channel named after the modem preset',
        'Secondary channels replaced by Nord-Norge, Trøndelag, Vestlandet, Østlandet, Sørlandet',
        'Secondary channels: traffic from the server sent out on the mesh on',
      ]),
    )
    expect(compose(new Set())).toEqual({})
  })
})
