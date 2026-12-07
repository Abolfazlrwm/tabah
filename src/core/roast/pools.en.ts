/**
 * English roast templates — the house voice.
 *
 * Rules for writers: every number comes from a param (never a literal), the
 * joke is always on the user's own tab habits, and `nuclear` is dramatic but
 * never offensive.
 */

import type { RoastPools } from './types';

/** "once" · "3 times" */
const times = (count: number, shown: string): string => (count === 1 ? 'once' : `${shown} times`);

/** "1 site" · "3 sites" */
const noun = (count: number, shown: string, one: string, other: string): string =>
  `${shown} ${count === 1 ? one : other}`;

export const EN_POOLS: RoastPools = {
  daily: {
    gentle: [
      (p) => `Today's internet tour: ${p.total}. Very reasonable. Almost suspiciously reasonable.`,
      (p) => `You gave ${p.topName} ${p.topMs} today. It says thank you.`,
      (p) =>
        `${p.total} online across ${noun(p.domainCount, p.domains, 'site', 'sites')}. A balanced little ecosystem you've got there.`,
      (p) => `Compared to yesterday: ${p.yesterdayDelta}. The trend is watching. 👀`,
      (p) =>
        `${noun(p.visitCount, p.visits, 'visit', 'visits')} today. Curious mind or tab gremlin? History will decide.`,
    ],
    savage: [
      (p) =>
        `You spent ${p.total} online today. ${p.topName} got ${p.topShare}% of it. Bold commitment.`,
      (p) => `Congratulations! You spent ${p.total} on things you'll forget by tomorrow.`,
      (p) => `Your productivity called. It wants a refund. You spent ${p.total} online.`,
      (p) =>
        `${p.topName} has seen more of you today than your friends have. ${p.topMs} of quality time.`,
      (p) =>
        `Day summary: ${p.total} online, ${noun(p.visitCount, p.visits, 'tab switch', 'tab switches')}, ${noun(p.domainCount, p.domains, 'site', 'sites')}. Living the dream.`,
      (p) =>
        `You switched tabs ${times(p.visitCount, p.visits)} today. The tabs are starting to feel objectified.`,
      (p) =>
        `${p.total} online today, against a ${p.weekAvg} daily average this week. The average is taking notes.`,
      (p) =>
        `Today you explored ${noun(p.domainCount, p.domains, 'website', 'websites')}. An archaeologist of your own boredom.`,
      (p) =>
        `${p.topName} called. It says you two should see other people. You said "in five minutes".`,
      (p) => `Report card: ${p.total} online. Effort: outstanding. Direction: questionable.`,
    ],
    nuclear: [
      (p) => `${p.total}. ONLINE. TODAY. Somewhere, a book quietly starts crying.`,
      (p) =>
        `You and ${p.topName}: ${p.topMs} together today. This is a committed relationship now. It's on the lease.`,
      (p) =>
        `${noun(p.visitCount, p.visits, 'tab switch', 'tab switches')}. Scientists are studying you. The tabs have formed a union.`,
      (p) =>
        `You spent ${p.total} online today — that's ${p.topShare}% of it on ${p.topName}. The others got breadcrumbs.`,
      (p) =>
        `The internet should charge you rent at this point. ${p.total} today. Utilities not included.`,
      (p) =>
        `Grass status: untouched. Internet status: ${p.total} well spent. Grammar status: still fine.`,
      (p) =>
        `You've spent ${p.total} online today. If browsing were a job, you'd have dental by now.`,
    ],
  },

  sites: [
    {
      match: ['youtube'],
      gentle: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. Educational content, surely. Some of it, even.`,
      ],
      savage: [
        (d) =>
          `${d.domainName} thinks you're its full-time employee. ${d.domainMs} today and no PTO requested.`,
        (d) =>
          `${d.domainMs} of ${d.domainName}. Those videos will still be unwatched tomorrow, don't worry.`,
      ],
      nuclear: [
        (d) =>
          `${d.domainMs} on ${d.domainName}. The algorithm has legally adopted you. One more video — said ${times(d.domainVisitCount, d.domainVisits)}.`,
      ],
    },
    {
      match: ['instagram', 'tiktok', 'facebook'],
      gentle: [
        (d) =>
          `${d.domainMs} scrolling ${d.domainName} today. Everyone's vacation looked great, right?`,
      ],
      savage: [
        (d) =>
          `${d.domainName} has seen you more today than your friends have. ${d.domainMs}. They miss you.`,
        (d) => `You gave ${d.domainName} ${d.domainMs} today and it gave you envy. Fair trade?`,
      ],
      nuclear: [
        (d) =>
          `${d.domainMs} on ${d.domainName}. You have now attended ${noun(d.domainVisitCount, d.domainVisits, 'party', 'parties')} you weren't invited to.`,
      ],
    },
    {
      match: ['reddit'],
      gentle: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. The front page of the internet salutes you.`,
      ],
      savage: [
        (d) =>
          `You opened ${d.domainName} ${times(d.domainVisitCount, d.domainVisits)} today. Are you okay?`,
        (d) =>
          `${d.domainMs} on ${d.domainName}. "Just one more thread" — a horror story in four words.`,
      ],
      nuclear: [
        (d) =>
          `${noun(d.domainVisitCount, d.domainVisits, 'visit', 'visits')} to ${d.domainName}. The keyboard shortcuts are worn off your keys. This is your legacy.`,
      ],
    },
    {
      match: ['x.com', 'twitter'],
      gentle: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. The discourse continues without resolution, as always.`,
      ],
      savage: [
        (d) =>
          `${d.domainMs} arguing with strangers on ${d.domainName}. Your blood pressure says thanks.`,
        (d) =>
          `You checked ${d.domainName} ${times(d.domainVisitCount, d.domainVisits)}. The news changed 0 times. Physics!`,
      ],
      nuclear: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. You are now legally a discourse participant.`,
      ],
    },
    {
      match: ['netflix', 'twitch'],
      gentle: [
        (d) => `${d.domainMs} on ${d.domainName} today. Next episode, next episode, next episode…`,
      ],
      savage: [
        (d) =>
          `${d.domainMs} on ${d.domainName}. "Are you still watching?" — the hardest question you faced today.`,
      ],
      nuclear: [
        (d) =>
          `${d.domainName} asked if you're still watching. It already knew the answer. ${d.domainMs} worth of knowing.`,
      ],
    },
    {
      match: ['amazon', 'ebay', 'aliexpress', 'etsy'],
      gentle: [(d) => `${d.domainMs} on ${d.domainName} today. Just browsing. We know.`],
      savage: [
        (d) =>
          `You opened ${d.domainName} ${times(d.domainVisitCount, d.domainVisits)} today. Your cart is more decisive than you are.`,
        (d) =>
          `${d.domainMs} on ${d.domainName}. "Just comparing prices" — famous last words before checkout.`,
      ],
      nuclear: [(d) => `${d.domainMs} on ${d.domainName}. Your wallet has filed for asylum.`],
    },
    {
      match: ['github', 'stackoverflow', 'gitlab'],
      gentle: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. Building things, or renaming variables? Both count.`,
      ],
      savage: [
        (d) =>
          `${d.domainMs} on ${d.domainName} today. Ship it? Or "one more refactor"? We both know.`,
      ],
      nuclear: [
        (d) =>
          `${noun(d.domainVisitCount, d.domainVisits, 'visit', 'visits')} to ${d.domainName} today. The commit messages write themselves. Tragically.`,
      ],
    },
  ],

  genericSite: {
    gentle: [
      (d) => `${d.domainMs} on ${d.domainName} today. A loyal visitor.`,
      (d) =>
        `You visited ${d.domainName} ${times(d.domainVisitCount, d.domainVisits)} today. Consistent.`,
    ],
    savage: [
      (d) => `${d.domainMs} on ${d.domainName} today. ${d.domainName} knows your secrets now.`,
      (d) => `${d.domainName} got ${d.domainShare}% of your day. The rest was negotiation.`,
    ],
    nuclear: [
      (d) => `${d.domainMs} on ${d.domainName}. This is no longer a visit. It's a residence.`,
      (d) =>
        `${noun(d.domainVisitCount, d.domainVisits, 'visit', 'visits')} to ${d.domainName} today. It should start charging you for parking.`,
    ],
  },

  weekly: {
    gentle: [
      (p) => `This week: ${p.weekTotal} across the internet. A week of quiet dedication.`,
      (p) => `Weekly average: ${p.weekAvg} per day. The internet appreciates the routine.`,
    ],
    savage: [
      (p) =>
        `This week you spent ${p.weekTotal} online. If it were a meeting, it would have been an email.`,
      (p) =>
        `Your weekly average is ${p.weekAvg} per day. The internet is flattered. Your chores are not.`,
      (p) =>
        `A whole week of browsing: ${p.weekTotal}. ${p.weekTopName} is basically your landlord now.`,
    ],
    nuclear: [
      (p) => `Weekly total: ${p.weekTotal}. At this point the browser should pay YOU a salary.`,
      (p) =>
        `You averaged ${p.weekAvg} per day this week. That's not a habit, that's a residence permit.`,
    ],
  },

  oneLiners: {
    gentle: [
      'The internet is a place. You are just visiting. Probably.',
      'Every tab tells a story. This one tells… several.',
      'Remember: the refresh button is not a personality.',
      'Your future self is watching this tab count. Nervously.',
      'Five more minutes is a unit of measurement, apparently.',
    ],
    savage: [
      'Your browser history called. It wants an explanation.',
      '"Just five more minutes" — you, six tabs ago.',
      'You have exclusively visited websites you will deny visiting.',
      'Somewhere, a productivity guru just felt a disturbance.',
      'The tabs are multiplying again. This is how it starts.',
      'Your attention span left the chat. It did not say goodbye.',
      'New tab, same decisions. A comfort, really.',
      'You, to your to-do list: "we need to see other people".',
    ],
    nuclear: [
      'Scientists have discovered that the "close all tabs" button is, in fact, clickable.',
      'The internet did not need this much of you today. But here we are.',
      'You are one browser restart away from a personality.',
      'Your screen time is now load-bearing for the economy.',
      'Achievement unlocked: the browser filed for emotional support.',
      'Every second online is a second the fridge is not being opened. Balance.',
    ],
  },

  emptyDay: 'No browsing recorded yet today. The tabs rest. For now.',
  emptyDomain: (name) => `${name} got no tracked time today. Suspicious restraint. Respect.`,
  emptyWeek: 'A quiet week on the internet. The stats are ghosting you.',
  nowhere: 'nowhere',
};
