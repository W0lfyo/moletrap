/** The first two let Zama use every processor core: encryption takes 5 seconds instead of 11. */
export const SECURITY_HEADERS = {
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-embedder-policy': 'require-corp',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  // These pages show 24 secret words: no other site can put them in a frame.
  'content-security-policy': "frame-ancestors 'none'",
  'x-frame-options': 'DENY',
};
