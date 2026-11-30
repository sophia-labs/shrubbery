import { describe, expect, it } from 'vitest'
import { rideBaseFromGraphBase } from '../hosted-ride.js'

describe('rideBaseFromGraphBase', () => {
  it('takes the graph tail off the owner-scoped base', () => {
    expect(rideBaseFromGraphBase('https://api.example.invalid/o/user%3Aabc/g/notes', 'notes')).toBe('https://api.example.invalid/o/user%3Aabc')
    expect(rideBaseFromGraphBase('https://api.example.invalid/o/user%3Aabc/g/a%20b/', 'a b')).toBe('https://api.example.invalid/o/user%3Aabc')
  })
  it('refuses a base that is not for that graph', () => {
    expect(() => rideBaseFromGraphBase('https://api.example.invalid/o/x/g/other', 'notes')).toThrow(/not the owner-scoped base/)
  })
})
