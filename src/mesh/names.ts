import { create } from '@bufbuild/protobuf'
import { Mesh } from '@meshtastic/protobufs'

export interface Names {
  longName: string
  shortName: string
}

// Limits are in bytes of UTF-8, not characters: an emoji short name uses all four.
// 24 is the limit clients should enforce since protobufs 2.8 (User.long_name);
// firmware truncates anything longer. short_name is char[5] in the firmware.
export const LONG_NAME_BYTES = 24
export const SHORT_NAME_BYTES = 4

const encoder = new TextEncoder()
export const utf8Length = (text: string) => encoder.encode(text).length

/** Problems with the names, per field. Empty when both can be written. */
export function validateNames(names: Names): Partial<Record<keyof Names, string>> {
  const problems: Partial<Record<keyof Names, string>> = {}
  const check = (field: keyof Names, limit: number, label: string) => {
    const value = names[field]
    // The firmware rejects a name made only of whitespace, and treats an empty one as "no change".
    if (value.trim() === '') problems[field] = `Enter a ${label}.`
    else if (utf8Length(value) > limit) {
      problems[field] = `The ${label} takes ${utf8Length(value)} bytes; the node stores at most ${limit}.`
    }
  }
  check('longName', LONG_NAME_BYTES, 'long name')
  check('shortName', SHORT_NAME_BYTES, 'short name')
  return problems
}

export const sameNames = (a: Names, b: Names) => a.longName === b.longName && a.shortName === b.shortName

/**
 * The User to send with set_owner: the node's own record with only the names
 * replaced, and whether it takes direct messages when that is given.
 * Everything else must go back unchanged, because the firmware also applies
 * is_licensed and is_unmessagable from the same message (AdminModule.cpp,
 * handleSetOwner).
 */
export function ownerWithNames(owner: Mesh.User, names: Names, unmessagable?: boolean): Mesh.User {
  return create(Mesh.UserSchema, {
    ...owner,
    longName: names.longName.trim(),
    shortName: names.shortName.trim(),
    ...(unmessagable === undefined ? {} : { isUnmessagable: unmessagable }),
  })
}
