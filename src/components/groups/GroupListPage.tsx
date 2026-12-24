'use client';

import { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { collection, Query, orderBy, where, limit, query, Timestamp } from 'firebase/firestore';
import { Users, Search, CalendarDays, PlusCircle, Github } from 'lucide-react';
import { useCollection, useUser, useFirestore } from '@/firebase';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { formatTimestamp } from '@/lib/utils';
import { useJoinWindowStart, useNow } from '@/lib/hooks/useClientValues';
import JoinTimeLeft from '@/components/groups/JoinTimeLeft';
import { Group } from '@/lib/types';
import { GROUP_KINDS, GroupKind, MAX_MEMBERS, commitmentLabel, isNew, isOpenToJoin, isPublicStudyGroup, studyGroupJoinStatus } from '@/lib/groups';
import JoinButton from '@/components/JoinButton';
import FindGroupModal from './FindGroupModal';
import GroupSchedule from './GroupSchedule';
import StudyGroupAvailability from './StudyGroupAvailability';
import ZonedText from '@/components/ZonedText';
import {
  STUDY_TOPICS, matchesStudyTopic, studyGroupsHref, studyTopicById, type StudyTopic,
} from '@/lib/study-topics';

function TopicFilter({ selected }: { selected?: StudyTopic }) {
  const router = useRouter();
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-3 text-sm font-medium sm:hidden">
        Topic
        <select
          className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3"
          value={selected?.id ?? ''}
          onChange={event => {
            const topic = studyTopicById(event.target.value);
            router.push(studyGroupsHref(topic), { scroll: false });
          }}
        >
          <option value="">All topics</option>
          {STUDY_TOPICS.map(topic => (
            <option key={topic.id} value={topic.id}>{topic.name}</option>
          ))}
        </select>
      </label>
      <nav aria-label="Filter study groups by topic" className="hidden flex-wrap gap-2 sm:flex">
        {[undefined, ...STUDY_TOPICS].map(topic => (
          <Button
            key={topic?.id ?? 'all'}
            asChild
            size="sm"
            variant={selected === topic ? 'default' : 'outline'}
          >
            <Link
              href={studyGroupsHref(topic)}
              scroll={false}
              prefetch={false}
              className="aria-[current=page]:underline underline-offset-4"
              aria-current={selected === topic ? 'page' : undefined}
            >
              {topic?.name ?? 'All topics'}
            </Link>
          </Button>
        ))}
      </nav>
      {selected && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-primary pl-4">
          <div className="max-w-prose">
            <h2 className="font-semibold">Try this at your first meeting</h2>
            <p className="text-sm">{selected.activity}</p>
          </div>
          <Button asChild>
            <Link href={studyGroupsHref(selected, 'create')}>Start a group</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

function GroupCardSkeleton() {
  return (
    <Card className="flex flex-col animate-pulse">
      <CardHeader>
        <div className="h-6 w-40 bg-muted rounded"></div>
        <div className="h-5 w-24 bg-muted rounded-full mt-1"></div>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="h-4 bg-muted rounded w-full"></div>
        <div className="h-4 bg-muted rounded w-5/6"></div>
        <div className="h-9 w-28 bg-muted rounded-md mt-4"></div>
      </CardContent>
    </Card>
  );
}

function GroupCard({ kind, group, now }: { kind: GroupKind; group: Group; now: number | null }) {
  const config = GROUP_KINDS[kind];
  const joinStatus = kind === 'studyGroup' ? studyGroupJoinStatus(group, now) : null;
  const open = joinStatus ? joinStatus === 'accepting' : isOpenToJoin(group);
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <div className="flex justify-between items-start gap-2">
          <Link href={`${config.path}/${group.id}`} className="hover:underline">
            <CardTitle>{group.name}</CardTitle>
          </Link>
          {isNew(group) ? <Badge>New</Badge> : <Badge variant="secondary">In Progress</Badge>}
        </div>
        <Badge variant="secondary" className="w-fit">{group.topic}</Badge>
      </CardHeader>
      <CardContent className="space-y-4 grow flex flex-col justify-between">
        <div>
          <p className="text-sm text-muted-foreground mb-4 h-10 overflow-hidden">{group.description}</p>
          <div className="flex flex-col text-sm text-muted-foreground gap-2">
            {joinStatus && <StudyGroupAvailability groupId={group.id} status={joinStatus} />}
            {(!joinStatus || open) && <JoinTimeLeft group={group} />}
            {Array.isArray(group.memberIds) && (
              <div className="flex items-center"><Users className="w-4 h-4 mr-2" /> {group.memberIds.length} / {MAX_MEMBERS} Members</div>
            )}
            <GroupSchedule group={group} />
            {commitmentLabel(group) && <Badge variant="outline" className="w-fit">{commitmentLabel(group)}</Badge>}
            <div className="flex items-center"><CalendarDays className="w-4 h-4 mr-2" /> Created: <ZonedText render={tz => formatTimestamp(group.createdAt, false, tz)} /></div>
          </div>
        </div>
        <div className="flex gap-2 items-center">
          {group.githubUrl && (
            <Button variant="outline" asChild size="sm">
              <a href={group.githubUrl} target="_blank" rel="noopener noreferrer"><Github className="w-4 h-4 mr-2" />GitHub</a>
            </Button>
          )}
          {open && <JoinButton kind={kind} item={group} />}
        </div>
      </CardContent>
    </Card>
  );
}

type ListProps = {
  kind: GroupKind;
  initial?: { newGroups: unknown[]; inProgress: unknown[] } | null;
  initialNow?: number;
};

// Keep the public list in the cached HTML. Only the browser knows the filter.
export default function GroupListPage(props: ListProps) {
  if (props.kind !== 'studyGroup') return <GroupList {...props} />;
  return (
    <Suspense fallback={<GroupList {...props} />}>
      <StudyGroupList {...props} />
    </Suspense>
  );
}

function StudyGroupList(props: ListProps) {
  const topic = studyTopicById(useSearchParams().get('topic'));
  return <GroupList {...props} selected={topic} />;
}

/** Show the server's copy until the live lists load. */
function GroupList({ kind, initial, initialNow, selected }: ListProps & { selected?: StudyTopic }) {
  const config = GROUP_KINDS[kind];
  const firestore = useFirestore();
  const { user } = useUser();
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);

  // Recent groups and older ones; unknown until the page runs in the browser
  const windowStart = useJoinWindowStart();
  const now = useNow() ?? initialNow ?? null;
  const newQuery = useMemo(() => windowStart === null ? null : query(
    collection(firestore, config.collection), where('createdAt', '>', Timestamp.fromMillis(windowStart)), orderBy('createdAt', 'desc'), limit(25)
  ) as Query<Group>, [firestore, config.collection, windowStart]);
  const inProgressQuery = useMemo(() => windowStart === null ? null : query(
    collection(firestore, config.collection), where('createdAt', '<=', Timestamp.fromMillis(windowStart)), orderBy('createdAt', 'desc'), limit(50)
  ) as Query<Group>, [firestore, config.collection, windowStart]);

  const { data: newGroups, isLoading: isLoadingNew } = useCollection<Group>(newQuery, initial?.newGroups);
  const { data: inProgressGroups, isLoading: isLoadingInProgress } = useCollection<Group>(inProgressQuery, initial?.inProgress);
  const isLoading = (windowStart === null && !initial) || isLoadingNew || isLoadingInProgress;

  const term = searchTerm.trim().toLowerCase();
  const matches = (g: Group) => (!selected || matchesStudyTopic(g, selected))
    && (!term || g.name.toLowerCase().includes(term) || g.topic.toLowerCase().includes(term));
  // "New" means not started yet: a group with a later start date stays new
  // past the usual two weeks, and one with an early start date moves on sooner
  const all = [...(newGroups ?? []), ...(inProgressGroups ?? [])]
    .filter(group => kind !== 'studyGroup' || isPublicStudyGroup(group))
    .filter(matches);
  const loaded = !!newGroups || !!inProgressGroups;
  const sections = [
    { title: 'New', groups: loaded ? all.filter(g => isNew(g)) : undefined, empty: `No new ${config.plural.toLowerCase()} at this time.` },
    { title: 'In Progress', groups: loaded ? all.filter(g => !isNew(g)) : undefined, empty: `No in-progress ${config.plural.toLowerCase()} at this time.` },
  ];

  return (
    <div className="p-4 md:p-10">
      <FindGroupModal
        key={selected?.id}
        kind={kind}
        initialTopic={selected?.name}
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
      />
      <div className="space-y-8">
        <div className="flex items-center justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-3xl font-headline">{config.plural}</h1>
            <p className="text-muted-foreground">{config.tagline} Meeting times are shown in your timezone.</p>
          </div>
          {user && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setIsModalOpen(true)}>
                <PlusCircle className="w-4 h-4 mr-2" />
                Join a {config.label}
              </Button>
              {!selected && (
                <Button asChild variant="secondary">
                  <Link href={`${config.path}/create`}>Create a {config.label}</Link>
                </Button>
              )}
            </div>
          )}
        </div>

        {kind === 'studyGroup' && <TopicFilter selected={selected} />}

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-muted-foreground" />
          <Input
            aria-label={`Search by ${config.noun} name or topic`}
            placeholder={`Search by ${config.noun} name or topic...`}
            className="pl-10"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>

        {selected && loaded && !isLoading && all.length === 0 ? (
          <p role="status">
            {term ? 'No groups match both filters. Try clearing your search.'
              : `No groups listed for “${selected.name}” yet. Start one or choose another topic.`}
          </p>
        ) : sections.map(section => (
          <section key={section.title} className="space-y-4">
            <h2 className="text-2xl font-semibold w-fit border-b-4 border-foreground">{section.title}</h2>
            {isLoading ? (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                <GroupCardSkeleton /><GroupCardSkeleton /><GroupCardSkeleton />
              </div>
            ) : section.groups?.length ? (
              <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
                {section.groups.map(group => <GroupCard key={group.id} kind={kind} group={group} now={now} />)}
              </div>
            ) : (
              <p className="text-muted-foreground">{term ? 'Nothing matches that search.' : section.empty}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
