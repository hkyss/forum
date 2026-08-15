/**
 * Poll limits, with no server dependencies: both the form in the browser and the check on the
 * server know them. A separate module is needed because importing a value from lib/forum/polls
 * would drag the whole database layer into the browser bundle.
 */
export const MAX_POLL_OPTIONS = 20;
export const MIN_POLL_OPTIONS = 2;
export const MAX_POLL_QUESTION = 300;
export const MAX_POLL_OPTION_LENGTH = 100;
