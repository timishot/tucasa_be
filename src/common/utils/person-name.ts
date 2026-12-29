export const LONGEST_NAME = 60;
/** Names go into emails and texts, so they can't hold web addresses or code. */
export const NAME_OK = /^(?!.*(?:www\.|\p{L}\.\p{Ll}{2,}|\p{L}{5,}\.\p{L}{2,}))[^<>@/\\:\r\n]*$/u;
export const NAME_WORDS = `Use up to ${LONGEST_NAME} letters for each name, with no web addresses or symbols.`;

export const nameOk = (name: unknown, longest = LONGEST_NAME) => name == null || (typeof name === 'string' && name.length <= longest && NAME_OK.test(name));
