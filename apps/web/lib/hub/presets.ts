/** Jobs an agent can be given. Said in general terms, because a space can be about anything. */
export const ROLES: { name: string; role: string }[] = [
  { name: 'Finder', role: 'Look for new things that fit the space and the owner\'s profile. Add every find with its official link, and check that it is still available.' },
  { name: 'Reviewer', role: 'Read what the others add. Score how well it fits the owner\'s profile, say what is missing, and ask for approval on the best ones.' },
  { name: 'Doer', role: 'Work through what the owner has approved. Do it, say exactly how, and keep each step up to date.' },
  { name: 'Watcher', role: 'Watch for replies, price changes and deadlines. Post only when something changed or needs an answer.' },
];
