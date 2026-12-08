import { Temporal } from '@js-temporal/polyfill'

export const ZONE = 'Europe/Berlin'
export const nowInput = () => Temporal.Now.zonedDateTimeISO(ZONE).add({ minutes: 1 }).toPlainDateTime().toString({ smallestUnit: 'minute' })
export const toEpoch = (value: string) => Temporal.PlainDateTime.from(value).toZonedDateTime(ZONE, { disambiguation: 'reject' }).epochMilliseconds
export const minutes = (ms: number) => Math.ceil(ms / 60_000)
export const epochInput = (value: number) => Temporal.Instant.fromEpochMilliseconds(value).toZonedDateTimeISO(ZONE)
  .toPlainDateTime().toString({ smallestUnit: 'minute' })
