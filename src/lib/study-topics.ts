/** Keep existing group topics searchable without rewriting member data. */
export const STUDY_TOPICS = [
  {
    id: 'ai',
    name: 'Artificial Intelligence',
    activity: 'Ask two AI tools the same question and fact-check their answers.',
    pattern: /\b(ai|artificial intelligence|machine learning|ml|llms?|deep learning)\b/i,
  },
  {
    id: 'sales',
    name: 'Sales',
    activity: 'Practice a five-minute sales call, then switch roles.',
    pattern: /\b(sales|selling|prospecting)\b/i,
  },
  {
    id: 'marketing',
    name: 'Digital Marketing',
    activity: 'Pitch one product to two audiences. Write a headline for each.',
    pattern: /\b(marketing|seo|copywriting)\b/i,
  },
  {
    id: 'business',
    name: 'Starting a Business',
    activity: 'Pick a customer problem and draft three questions to test your idea.',
    pattern: /\b(business|startups?|entrepreneurship)\b/i,
  },
  {
    id: 'video-editing',
    name: 'Video Editing',
    activity: 'Edit two versions of the same clip and compare the pacing.',
    pattern: /\b(video editing|davinci resolve|premiere pro|final cut pro)\b/i,
  },
  {
    id: 'game-development',
    name: 'Game Development',
    activity: 'Build a one-button game and swap prototypes for a playtest.',
    pattern: /\b(game dev(elopment)?|gamedev|godot|unity|unreal engine)\b/i,
  },
  {
    id: 'web-development',
    name: 'Web Development',
    activity: 'Build a profile page and test it on a teammate’s phone.',
    pattern: /\b(web dev(elopment)?|web design|html|css|javascript|react|django|node\.js|next\.js|front[- ]?end|full[- ]?stack)\b/i,
  },
];

export type StudyTopic = (typeof STUDY_TOPICS)[number];

export function studyTopicById(id: string | null | undefined) {
  return STUDY_TOPICS.find(topic => topic.id === id);
}

export function matchesStudyTopic(
  group: { name: string; topic: string },
  topic: StudyTopic,
) {
  return topic.pattern.test(group.topic) || topic.pattern.test(group.name);
}

export function studyGroupsHref(topic?: StudyTopic, action?: 'create') {
  const path = action === 'create' ? '/studygroups/create' : '/studygroups';
  return topic ? `${path}?topic=${topic.id}` : path;
}
