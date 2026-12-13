import { describe, expect, it } from 'vitest'
import { TICKS_PER_DAY, formatDuration, formatSimTime, timeOf } from '../src/core/clock.ts'

describe('relógio', () => {
  it('o universo nasce às 06:00 do dia 1', () => {
    expect(formatSimTime(timeOf(0))).toBe('DAY 001 · 06:00')
  })
  it('um dia tem 1440 ticks e vira à meia-noite', () => {
    expect(TICKS_PER_DAY).toBe(1440)
    expect(formatSimTime(timeOf(18 * 60 - 1))).toBe('DAY 001 · 23:59')
    expect(formatSimTime(timeOf(18 * 60))).toBe('DAY 002 · 00:00')
    expect(timeOf(TICKS_PER_DAY).day).toBe(2)
  })
  it('formata durações simuladas', () => {
    expect(formatDuration(11)).toBe('11 minutos')
    expect(formatDuration(200)).toBe('3 h 20 min')
    expect(formatDuration(TICKS_PER_DAY)).toBe('1 dia')
    expect(formatDuration(4 * TICKS_PER_DAY + 360)).toBe('4 dias e 6 h')
  })
  it('rejeita ticks inválidos', () => {
    expect(() => timeOf(-1)).toThrow()
    expect(() => timeOf(1.5)).toThrow()
  })
})
