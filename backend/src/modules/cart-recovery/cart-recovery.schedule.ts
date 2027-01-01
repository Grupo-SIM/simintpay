import { createHash } from 'node:crypto';
import type { CartRecoverySettingsValues } from './cart-recovery.settings';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/** Digits without the country code; mobiles always with the ninth digit, which WhatsApp ids often omit. */
export function canonicalPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  const local =
    digits.length >= 12 && digits.startsWith('55') ? digits.slice(2) : digits;
  return /^\d{2}[6-9]\d{7}$/.test(local)
    ? `${local.slice(0, 2)}9${local.slice(2)}`
    : local;
}

/** Local number, with country code, and raw digits accepted by the WhatsApp provider. */
export function phoneVariants(phone: string): string[] {
  const digits = phone.replace(/\D/g, '');
  const local = canonicalPhone(digits);
  return [...new Set([digits, local, `55${local}`])].filter(Boolean);
}

export function phoneHash(phone: string): string {
  return createHash('sha256').update(canonicalPhone(phone)).digest('hex');
}

/** UTC offset (hours) of the buyer's region, estimated from the DDD. */
export function brazilOffsetForPhone(phone: string): number {
  const local = canonicalPhone(phone);
  const ddd = Number(local.slice(0, 2));
  if (ddd === 68) return -5;
  if ([65, 66, 67, 69, 92, 95, 96, 97].includes(ddd)) return -4;
  return -3;
}

function localDate(date: Date, offsetHours: number): Date {
  return new Date(date.getTime() + offsetHours * HOUR_MS);
}

function fromLocal(
  year: number,
  month: number,
  day: number,
  hour: number,
  offsetHours: number,
): Date {
  return new Date(Date.UTC(year, month, day, hour) - offsetHours * HOUR_MS);
}

export function isWithinWindow(
  date: Date,
  offsetHours: number,
  startHour: number,
  endHour: number,
): boolean {
  const local = localDate(date, offsetHours);
  const hour = local.getUTCHours() + local.getUTCMinutes() / 60;
  return hour >= startHour && hour < endHour;
}

/** Next moment inside the sending window (9h-20h by default). */
export function nextWindowTime(
  date: Date,
  offsetHours: number,
  startHour: number,
  endHour: number,
): Date {
  if (startHour >= endHour) return date;
  const local = localDate(date, offsetHours);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const day = local.getUTCDate();
  const hour = local.getUTCHours() + local.getUTCMinutes() / 60;
  if (hour >= startHour && hour < endHour) return date;
  if (hour < startHour)
    return fromLocal(year, month, day, startHour, offsetHours);
  return fromLocal(year, month, day + 1, startHour, offsetHours);
}

/** First delay for step 1: declined cards get the shorter delay. */
export function firstStepDelayMinutes(
  settings: CartRecoverySettingsValues,
  cartStep: string,
): number {
  return cartStep === 'CARD_DECLINED'
    ? settings.declinedStep1Minutes
    : settings.step1Minutes;
}

/** Minutes between sending the current step and the next one. */
export function nextStepDelayMinutes(
  settings: CartRecoverySettingsValues,
  afterStep: number,
): number {
  if (afterStep === 1)
    return Math.max(1, settings.step2Minutes - settings.step1Minutes);
  if (afterStep === 2)
    return Math.max(1, settings.step3Minutes - settings.step2Minutes);
  return 0;
}

/** Stable 0-99 bucket for the control group. */
export function controlBucket(key: string): number {
  const hash = createHash('sha256').update(key).digest();
  return hash.readUInt32BE(0) % 100;
}

const OPT_OUT_PATTERN =
  /\b(parar|pare|sair|descadastrar|descadastre|nao quero|não quero|remover|bloquear|cancela|me tira)\b/i;

export function normalizeMessageText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isOptOutMessage(text: string): boolean {
  return OPT_OUT_PATTERN.test(normalizeMessageText(text));
}

export const RECOVERY_SEQUENCE_SPACING_MS = 30 * DAY_MS;
export const RECOVERY_ATTRIBUTION_WINDOW_MS = 7 * DAY_MS;
export const RECOVERY_RETENTION_MS = 90 * DAY_MS;
/** A message this late is no longer sent (e.g. WhatsApp was configured only afterwards). */
export const RECOVERY_STALE_MS = DAY_MS;
export const RECOVERY_MAX_MESSAGES_PER_HOUR = 20;
export const RECOVERY_MAX_MESSAGES_PER_DAY = 100;

/** How many messages may still go out now, never above the batch size. */
export function sendBudget(
  sentLastHour: number,
  sentLastDay: number,
  batch: number,
): number {
  return Math.max(
    0,
    Math.min(
      batch,
      RECOVERY_MAX_MESSAGES_PER_HOUR - sentLastHour,
      RECOVERY_MAX_MESSAGES_PER_DAY - sentLastDay,
    ),
  );
}
