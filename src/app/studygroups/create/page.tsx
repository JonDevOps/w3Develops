import GroupForm from '@/components/groups/GroupForm';
import { studyTopicById } from '@/lib/study-topics';

type Props = { searchParams: Promise<{ topic?: string | string[] }> };

export default async function Page({ searchParams }: Props) {
  const { topic } = await searchParams;
  const selected = studyTopicById(Array.isArray(topic) ? topic[0] : topic);
  return <GroupForm key={selected?.id} kind="studyGroup" topicId={selected?.id} />;
}
