import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { connectDemo, resetDemo } from '../src/mesh/demo'
import { identityOf } from '../src/mesh/identity'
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
const picker = (who: Node, selected: string[], names: { longName: string; shortName: string } = who.identity) =>
  renderToStaticMarkup(<PatchPicker {...who} names={names} selected={new Set(selected)} onSelect={() => {}} onWrite={() => {}} />)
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
  const chosen = renderToStaticMarkup(
    <PatchPicker {...who} names={who.identity} selected={new Set(['move-no', 'place-building', 'share-14', 'power-solar', 'internet-no'])} onSelect={() => {}} onWrite={() => {}} />,
  )
  expect(chosen).toContain('Position shared on the primary channel, to within about 1.5 km')
  expect(chosen).toContain('title="Sharing: Yes, to within about 1.5 km"')
})

it('opens on the summary when every question is already answered', async () => {
  const html = picker(await node(), done)
  expect(html).toContain('What will be set')
  expect(html).toContain('Fixed position')
  expect(html).toContain('Role Client base')
  expect(html).toContain('add your personal node as a favourite')
  expect(html).toContain('Modem preset Narrow fast')
  expect(html).toContain('Internet gateway (MQTT) off')
  expect(html).toContain('and so does its name')
  expect(html).toContain('settings will change')
  expect(html).toContain('Write to node')
  expect(html).not.toContain('<button disabled')
})

it('sets the radio by hand, and says so, on firmware older than 2.8', async () => {
  resetDemo({ firmware: '2.7.26.54e0d8d' })
  const old = await node()
  resetDemo()
  const html = picker(old, done)
  expect(html).toContain('firmware older than 2.8')
  expect(html).not.toContain('Modem preset')
  expect(html).toContain('Frequency 869.44165 MHz')
  expect(html).toContain('Primary channel named NarrowFast')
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
