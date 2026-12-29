import { Matches } from 'class-validator';

/** An amount in naira sent as text: empty, or 0 and up with no signs, commas or letters. */
export const IsNaira = () => Matches(/^(\d{1,10}(\.\d{1,2})?)?$/, { message: 'Type the amount in naira, 0 or more' });
