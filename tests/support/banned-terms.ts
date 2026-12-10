/**
 * SPEC: never label a result "psychic", "proof" or "ESP ability". Case-insensitive whole-word
 * matches, so words such as "response", "waterproof" or "espresso" do not false-positive.
 */
export const BANNED_TERMS: readonly RegExp[] = [/\bpsychic\b/i, /\bproof\b/i, /\bESP\b/i];

export function bannedTermsIn(text: string): string[] {
  return BANNED_TERMS.flatMap((re) => {
    const m = re.exec(text);
    return m === null ? [] : [m[0]];
  });
}

/** All user-facing text: text content plus labelling attributes and the document title. */
export function userFacingText(root: ParentNode = document): string {
  const parts = [document.title];
  for (const el of root.querySelectorAll('*')) {
    for (const attr of ['aria-label', 'aria-description', 'title', 'alt', 'placeholder']) {
      const v = el.getAttribute(attr);
      if (v !== null) parts.push(v);
    }
  }
  parts.push(document.body.textContent);
  return parts.join('\n');
}
