/** "0803 123 4567" and "+2348031234567" are the same number: always saved the second way. Null when it isn't a phone number. */
export function phoneOf(typed: string): string | null {
  const digits = typed.replace(/[^\d+]/g, '').replace(/^00/, '+').replace(/^(?:0|234)(?=\d{10}$)/, '+234');
  return /^\+[1-9]\d{9,14}$/.test(digits) ? digits : null;
}
