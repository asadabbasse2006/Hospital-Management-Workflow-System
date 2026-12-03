import { describe, expect, it } from 'vitest'
import { allowedTargets } from './visit-transitions'

describe('allowedTargets (mirror of backend workflow.py)', () => {
  it('Receptionist moves Receptionist|Visits to With Doctor', () => {
    expect(allowedTargets('Receptionist', 'Receptionist')).toEqual(['With Doctor'])
    expect(allowedTargets('Visits', 'Receptionist')).toEqual(['With Doctor'])
  })
  it('Doctor routes With Doctor to Lab/Pharmacy/Printing', () => {
    expect(allowedTargets('With Doctor', 'Doctor')).toEqual(['Lab Tests', 'Pharmacy', 'Printing'])
  })
  it('Lab roles return Lab Tests to With Doctor', () => {
    expect(allowedTargets('Lab Tests', 'Lab Assistant')).toEqual(['With Doctor'])
    expect(allowedTargets('Lab Tests', 'Pathologist')).toEqual(['With Doctor'])
  })
  it('Pharmacy Assistant: Printing or Completed; Printing Assistant: Completed', () => {
    expect(allowedTargets('Pharmacy', 'Pharmacy Assistant')).toEqual(['Printing', 'Completed'])
    expect(allowedTargets('Printing', 'Printing Assistant')).toEqual(['Completed'])
  })
  it('Admin has NO transitions; Completed is terminal; unknown roles/statuses empty', () => {
    expect(allowedTargets('With Doctor', 'Admin')).toEqual([])
    expect(allowedTargets('Completed', 'Printing Assistant')).toEqual([])
    expect(allowedTargets('Receptionist', 'Doctor')).toEqual([])
    expect(allowedTargets('Bogus', 'Admin')).toEqual([])
    expect(allowedTargets('With Doctor', undefined)).toEqual([])
  })
})
