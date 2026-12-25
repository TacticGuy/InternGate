/** Where a role's Apply button leads. A few employers can only be reached through their posting on LinkedIn. */
export const onLinkedIn = (url: string) => /(^|\.)linkedin\.com$/.test(new URL(url).hostname);
export const applySite = (url: string) => (onLinkedIn(url) ? 'LinkedIn' : "the employer's site");
