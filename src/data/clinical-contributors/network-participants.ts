import type { ReviewerProfile } from '@/data/reviewers';

// Sources checked Dec 18, 2026. Profiles describe publicly documented practice
// expertise and participation. No new answer attribution or review is implied.
const participants = [
  {
    slug: 'michel-bordeau-lcsw', name: 'Michel Bordeau', credentialLine: 'MA, LCSW',
    specialtyLabel: 'Adult ADHD, autism & neurodivergent relationships',
    practiceName: 'Gen Therapy', practiceUrl: 'https://www.gentherapy.org/',
    bio: 'Michel Bordeau works with neurodivergent adults and couples, including people navigating ADHD, autism, burnout and the adjustment to a later diagnosis.',
    expertiseTags: ['Adult ADHD', 'Autism', 'Burnout', 'Neurodivergent relationships'],
    sameAs: ['https://www.gentherapy.org/about/'],
    hubConnection: { hubPath: '/adhd/', hubLabel: 'Explore ADHD questions', summary: 'Learn about attention, executive function and daily life.' },
  },
  {
    slug: 'marian-kalvert-lpc', name: 'Marian Kalvert', credentialLine: 'MEd, LPC, NCC',
    specialtyLabel: 'Anxiety, grief, trauma & life transitions',
    practiceName: 'Marian Kalvert, LPC', practiceUrl: 'https://www.thepeacefulplacellc.com/marian-kalvert',
    bio: 'Marian Kalvert works with adults experiencing anxiety, grief, relationship concerns and major life changes. Her public professional profile describes an integrative approach informed by psychodynamic and emotionally focused therapy.',
    expertiseTags: ['Anxiety', 'Grief', 'Life transitions', 'Relationship challenges', 'Trauma'],
    sameAs: ['https://www.psychologytoday.com/us/therapists/marian-kalvert-decatur-ga/236494'],
    hubConnection: { hubPath: '/anxiety/', hubLabel: 'Explore anxiety questions', summary: 'Read educational answers about worry, distress and finding support.' },
  },
  {
    slug: 'kellie-reich-lpc', name: 'Kellie Reich', credentialLine: 'LPC, Certified EMDR Therapist',
    specialtyLabel: 'Trauma therapy for women & EMDR',
    practiceName: 'EMDR 4 Women', practiceUrl: 'https://emdr4women.com/',
    bio: 'Kellie Reich is a licensed professional counselor who specializes in trauma-focused therapy for women. Her practice in Sandy Springs, Georgia, includes EMDR and somatic approaches.',
    expertiseTags: ['Trauma', 'EMDR', 'Women’s mental health', 'Somatic therapy'],
    sameAs: ['https://www.emdria.org/directory/people/kellie-reich/'],
  },
];

export const networkParticipants: ReviewerProfile[] = participants.map(p => ({
  ...p,
  id: p.slug,
  displayName: p.name,
  designation: p.credentialLine,
  url: '/reviewers/' + p.slug + '/',
  trustRoleLabel: 'Participating clinician',
  disclaimer: 'This profile describes practice expertise. It does not indicate that the clinician reviewed or approved any individual answer on Deeper Global. Confirm current services and availability through the practice.',
  referralLinks: [{ label: 'Visit practice', href: p.practiceUrl, description: 'External practice information' }],
}));
