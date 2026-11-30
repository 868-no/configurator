import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { connectDemo, demoNode, resetDemo } from '../src/mesh/demo'
import { Config } from '@meshtastic/protobufs'
import { identityOf } from '../src/mesh/identity'
import { noPlace, type Place } from '../src/mesh/place'
import type { KeyPair } from '../src/mesh/plan'
import { readNode } from '../src/mesh/readNode'
import { NodeCard } from '../src/ui/NodeCard'
import { PatchPicker } from '../src/ui/PatchPicker'
import { ThemeSwitch } from '../src/ui/ThemeSwitch'
import { groups, patches } from '../src/patches/patches'

it('shows the node identity without printing the private key', async () => {
  const { identity } = await node()
  const html = renderToStaticMarkup(<NodeCard identity={identity} names={identity} onNames={() => {}} via="Simulated node" onDisconnect={() => {}} />)
  expect(html).toContain('Vettakollen Nord')
  expect(html).toContain('VKN')
  expect(html).toContain('AwoRGB8mLTQ7QklQV15lbHN6gYiPlp2kq7K5wMfO1dw=') // public key
  expect(html).toContain('Read from the node, hidden')
})

it('offers the three themes, following the browser until one is chosen', () => {
  const html = renderToStaticMarkup(<ThemeSwitch />)
  expect([...html.matchAll(/<span>([^<]+)</g)].map((m) => m[1])).toEqual(['Auto', 'Light', 'Dark'])
  expect(html.match(/<input[^>]*checked[^>]*>/g)).toEqual([expect.stringContaining('value="system"')])
})

const node = async () => {
  const snapshot = await readNode(connectDemo(0))
  return { snapshot, identity: identityOf(snapshot) }
}
type Node = Awaited<ReturnType<typeof node>>
const picker = (
  who: Node,
  selected: string[],
  names: { longName: string; shortName: string } = who.identity,
  place: Place = noPlace,
  reset: { resetFirst?: boolean; keys?: KeyPair } = {},
) =>
  renderToStaticMarkup(
    <PatchPicker
      {...who}
      names={names}
      place={place}
      onPlace={() => {}}
      keys={reset.keys}
      resetFirst={reset.resetFirst ?? false}
      onResetFirst={() => {}}
      selected={new Set(selected)}
      onSelect={() => {}}
      onWrite={() => {}}
    />,
  )
const done = ['move-no', 'place-building', 'share-13', 'power-solar', 'internet-no']

it('asks one question at a time, starting with the first unanswered one', async () => {
  const who = await node()
  const first = picker(who, [])
  expect(first).toContain('Does it move?')
  expect(first).not.toContain('How is it powered?')
  expect(first).not.toContain('What will be set')
  for (const p of patches.filter((p) => p.group === 'move')) expect(first).toContain(p.description)

  const second = picker(who, ['move-no'])
  expect(second).toContain('Where is it located?')
  expect(second).not.toContain('Does it move?')
  expect(second).toContain('On a mountain top')
  expect(second).not.toContain('On a vehicle')
})

it('shows progress, with only the answered steps and the next one open', async () => {
  const html = picker(await node(), ['move-no'])
  const labels = [...html.matchAll(/<span class="label">([^<]+)</g)].map((m) => m[1])
  expect(labels).toEqual(['Movement', 'Location', 'Sharing', 'Power', 'Internet', 'Summary'])
  expect(html).toContain('title="Movement: No"')
  expect(html.match(/<button disabled=""/g)).toHaveLength(4) // Sharing, Power, Internet, Summary
  expect(html).toContain('aria-current="step" title="Location"')
  expect(groups.map((g) => g.short)).toContain('Region')
  expect(picker(await node(), ['move-yes'])).not.toContain('Internet')
})

it('asks about sharing the position with one Yes that has a slider, and says what sharing is for', async () => {
  const who = await node()
  const asked = picker(who, ['move-no', 'place-building'])
  expect(asked).toContain('Do you want to share its approximate position with other users?')
  expect(asked).toContain('find users in your area')
  expect(asked).toContain('privacy concerns')
  expect([...asked.matchAll(/<strong>([^<]+)</g)].map((m) => m[1])).toEqual(['Yes', 'No'])
  expect(asked).not.toContain('type="range"')

  // Answered Yes: the slider shows, at the step chosen. (The wizard is asked to stay on the question.)
  const chosen = picker(who, ['move-no', 'place-building', 'share-14', 'power-solar', 'internet-no'])
  expect(chosen).toContain('Position shared on the primary channel, to within about 1.5 km')
  expect(chosen).toContain('title="Sharing: Yes, to within about 1.5 km"')
})

it('opens on the summary when every question is already answered', async () => {
  const html = picker(await node(), done)
  expect(html).toContain('What will be set')
  expect(html).toContain('Fixed position')
  expect(html).toContain('Role Client base')
  expect(html).toContain('Passes on every kind of message')
  expect(html).toContain('<li class="changes">Does not take direct messages</li>')
  expect(html).toContain('add your personal node as a favourite')
  expect(html).toContain('Modem preset Narrow fast')
  expect(html).toContain('Internet gateway (MQTT) off')
  expect(html).toContain('and so does its name')
  expect(html).toContain('settings will change')
  expect(html).toContain('Write to node')
  expect(html).not.toContain('<button disabled')
})

it('sets the radio by hand on firmware older than 2.8, and says so on every step', async () => {
  resetDemo({ firmware: '2.7.26.54e0d8d' })
  const old = await node()
  resetDemo()
  const html = picker(old, done)
  expect(html).toContain('firmware older than 2.8')
  expect(picker(old, [])).toContain('firmware older than 2.8. Update it if you can')
  expect(picker(await node(), [])).not.toContain('firmware older than 2.8')
  expect(html).not.toContain('Modem preset')
  expect(html).toContain('Frequency 869.44165 MHz')
  expect(html).toContain('Primary channel named NarrowFast')
})

it('asks where a fixed node is mounted, with the question about sharing its position', async () => {
  const who = await node()
  const asked = picker(who, ['move-no', 'place-building'])
  expect(asked).toContain('Do you want to share its approximate position with other users?')
  expect(asked).toContain('Where it is mounted')
  expect(asked).toContain('The node has a position: 59.98000, 10.67000. Leave the fields empty to keep it')
  expect(picker(who, ['move-no', 'place-building'], who.identity, { latitude: '95', longitude: '' })).toContain('Enter a latitude in decimal degrees')
  // A node that moves finds its own position, and no other question has the fields.
  expect(picker(who, ['move-yes', 'place-person'])).not.toContain('Where it is mounted')
  expect(picker(who, ['move-no'])).not.toContain('Where it is mounted')

  // In the summary: left empty, the position it has is kept.
  const kept = picker(who, done)
  expect(kept).not.toContain('Where it is mounted')
  expect(kept).not.toMatch(/<li class="changes">Position -?\d/)

  const moved = picker(who, done, who.identity, { latitude: '60,3913', longitude: '5.3221' })
  expect(moved).toContain('<li class="changes">Position 60.39130, 5.32210</li>')
  expect(moved).not.toContain('<button class="primary" disabled')

  // The same coordinates are not a change; half an answer or nonsense stops the write.
  expect(picker(who, done, who.identity, { latitude: '59.98', longitude: '10.67' })).not.toMatch(/<li class="changes">Position -?\d/)
  const wrong = picker(who, done, who.identity, { latitude: '95', longitude: '' })
  expect(wrong).toContain('The position entered under Sharing is not valid')
  expect(wrong).toContain('<button class="primary" disabled')

  resetDemo({ located: false })
  const lost = await node()
  resetDemo()
  expect(picker(lost, ['move-no', 'place-building'])).toContain('This node has no position yet, so it has nothing to report. Enter where it is mounted')
  expect(picker(lost, done)).toContain('This node has no position, so it has nothing to report. Enter where it is mounted under Sharing.')
  expect(picker(lost, done, lost.identity, { latitude: '60.39', longitude: '5.32' })).not.toContain('has nothing to report')
})

it('points out what it leaves alone but the user should know: no network, transmit off, a fixed Bluetooth PIN', async () => {
  const online = ['move-no', 'place-building', 'share-13', 'power-solar', 'internet-yes', 'region-3']
  const who = await node()
  const quiet = picker(who, done)
  expect(quiet).not.toContain('needs an Internet connection of its own')
  expect(quiet).not.toContain('Transmitting is switched off')
  expect(quiet).not.toContain('fixed PIN')
  expect(picker(who, online)).toContain('needs an Internet connection of its own')

  resetDemo()
  demoNode.network.wifiEnabled = true
  demoNode.network.wifiSsid = 'Hytta'
  demoNode.lora.txEnabled = false
  demoNode.bluetooth.mode = Config.Config_BluetoothConfig_PairingMode.FIXED_PIN
  demoNode.bluetooth.fixedPin = 123456
  const other = await node()
  resetDemo()
  const html = picker(other, online)
  expect(html).not.toContain('needs an Internet connection of its own')
  expect(html).toContain('Transmitting is switched off on this node')
  expect(html).toContain('uses a fixed PIN, and it is the default one')
  expect(html).not.toContain('123456')
})

it('offers a factory reset as a tick box that is off, and says what it erases and what is put back', async () => {
  const who = await node()
  const off = picker(who, done)
  expect(off).toContain('<input type="checkbox"/>')
  expect(off).toContain('Reset to factory settings first')
  expect(off).toContain('favourites')
  expect(off).toContain('The name, the position and the keys are put back')
  expect(off).toContain('Write to node')

  const on = picker(who, done, who.identity, noPlace, { resetFirst: true })
  expect(on).toContain('<input type="checkbox" checked=""/>')
  expect(on).toContain('>Reset to factory settings</button>')
  expect(on).not.toContain('Write to node')

  // Back from a reset with another keypair: putting the old one back is part of what is written.
  const keys = { publicKey: who.identity.publicKey!, privateKey: Uint8Array.from(who.identity.privateKey!, (b) => b ^ 1) }
  expect(picker(who, done, who.identity, noPlace, { keys })).toContain('<li class="changes">Keys put back as they were before the reset</li>')
  expect(off).not.toContain('Keys put back')

  // Without the private key in hand, a reset is not offered.
  const blind = { ...who, identity: { ...who.identity, keys: 'public-only' as const, privateKey: undefined } }
  expect(picker(blind, done)).toContain('<input type="checkbox" disabled=""/>')
  expect(picker(blind, done)).toContain('did not hand over its private key')
})

it('does not ask a node without Wi-Fi or Ethernet about Internet access, and sets it up without', async () => {
  const online = ['move-no', 'place-building', 'share-13', 'power-solar', 'internet-yes', 'region-3']
  resetDemo({ hasWifi: false })
  const bare = await node()
  resetDemo()
  // Answers remembered from a node that was online: this one is taken as offline, and says why.
  const html = picker(bare, online)
  const labels = [...html.matchAll(/<span class="label">([^<]+)</g)].map((m) => m[1])
  expect(labels).toEqual(['Movement', 'Location', 'Sharing', 'Power', 'Summary'])
  expect(html).toContain('What will be set')
  expect(html).toContain('it was not asked about Internet access')
  expect(html).toContain('Internet gateway (MQTT) off')
  expect(html).toContain('Reports to the map off')
  expect(html).not.toContain('Topic msh/EU_868')
  expect(html).not.toContain('<button class="primary" disabled')
  // The question is not waited for either: with the others answered, the summary is next.
  expect(picker(bare, ['move-no', 'place-building', 'share-13', 'power-solar'])).toContain('What will be set')
  // A node with a network is asked as before, and a moving node gets no note about it.
  expect(picker(await node(), ['move-no', 'place-building', 'share-13', 'power-solar'])).toContain('Does it have Internet access?')
  expect(picker(bare, ['move-yes', 'place-person', 'share-no', 'power-battery'])).not.toContain('not asked about Internet access')
})

it('shows a new name as pending, next to the name still on the node', async () => {
  const who = await node()
  const names = { longName: 'Grefsenkollen', shortName: 'GRF' }
  const card = renderToStaticMarkup(<NodeCard identity={who.identity} names={names} onNames={() => {}} via="x" onDisconnect={() => {}} />)
  expect(card).toContain('<h2 id="node-heading">Grefsenkollen</h2>')
  expect(card).toContain('It is still called VKN, Vettakollen Nord.')
  const summary = picker(who, done, names)
  expect(summary).toContain('<li class="changes">Name GRF, Grefsenkollen</li>')
  expect(summary).not.toContain('and so does its name')
})
