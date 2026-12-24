import { STUDY_TOPICS } from './study-topics';

export const ONE_WEEK_IN_MS = 7 * 24 * 60 * 60 * 1000;
/** How long a new group takes members, unless it sets its own start date */
export const JOIN_WINDOW_MS = 2 * ONE_WEEK_IN_MS;
/** How far ahead a group's start date can be */
export const MAX_START_DAYS = 90;

export const topics = [
  ...STUDY_TOPICS.map(topic => topic.name),
  'HTML/CSS', 'JavaScript', 'Python', 'React', 'Django', 'Node.js', 'Rust',
  'Web3', 'Cryptocurrency', 'Cybersecurity', 'NFTs', 'SQL',
  'Web Design', 'Programming Fundamentals', 'Other',
];
