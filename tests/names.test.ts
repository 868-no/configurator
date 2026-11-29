import { create } from '@bufbuild/protobuf'
import { Mesh } from '@meshtastic/protobufs'
import { describe, expect, it } from 'vitest'
import { ownerWithNames, validateNames } from '../src/mesh/names'

describe('names', () => {
  it('accepts names within the limits', () => {
    expect(validateNames({ longName: 'Vettakollen Nord', shortName: 'VKN' })).toEqual({})
    expect(validateNames({ longName: 'x'.repeat(24), shortName: '📡' })).toEqual({})
  })

  it('counts bytes, not characters', () => {
    expect(validateNames({ longName: 'Blåbærstølen på Høgevarde', shortName: 'BÆRØ' })).toEqual({
      longName: expect.stringContaining('30 bytes') as string,
      shortName: expect.stringContaining('6 bytes') as string,
    })
  })

  it('rejects blank names', () => {
    expect(Object.keys(validateNames({ longName: '  ', shortName: '' }))).toEqual(['longName', 'shortName'])
  })

  it('replaces only the names in the owner record', () => {
    const owner = create(Mesh.UserSchema, {
      id: '!8a3f21c4',
      longName: 'Old',
      shortName: 'OLD',
      isLicensed: true,
      isUnmessagable: true,
      publicKey: Uint8Array.of(1, 2, 3),
    })
    const next = ownerWithNames(owner, { longName: ' New name ', shortName: 'NEW' })
    expect(next).toEqual({ ...owner, longName: 'New name', shortName: 'NEW' })
  })
})
