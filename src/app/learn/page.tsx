import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { ChevronRight, Link2 } from "lucide-react";
import Link from "next/link";
import { programmingTheoryResources, webLearningResources, mobileLearningResources, backendLearningResources, databaseResources, cloudPlatformResources, cybersecurityResources, aiMachineLearningResources, web3LearningResources, systemsLearningResources, digitalMarketingResources, bookmarkResources } from "@/lib/learning-resources";
import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/site-pages';
import { STUDY_TOPICS, studyGroupsHref } from '@/lib/study-topics';

export const metadata: Metadata = pageMetadata('/learn');

interface LearningResource {
    topic: string;
    description: string;
    links: { title: string; url: string; }[];
}

const LearningSection = ({ title, description, resources }: { title: string, description: string, resources: LearningResource[] }) => (
    <Card>
        <CardHeader>
            <CardTitle as="h2" className="font-headline text-3xl">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
            <Accordion type="single" collapsible className="w-full">
                {resources.map((resource) => (
                    <AccordionItem value={resource.topic} key={resource.topic}>
                        <AccordionTrigger className="text-xl font-semibold">{resource.topic}</AccordionTrigger>
                        <AccordionContent className="space-y-4 pt-2">
                          <p className="text-muted-foreground">{resource.description}</p>
                          <ul className="space-y-3">
                              {resource.links.map((link) => (
                                  <li key={link.url}>
                                      <Link href={link.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-2 rounded-md hover:bg-accent transition-colors">
                                         <Link2 className="h-4 w-4 shrink-0" />
                                         <span className="font-medium underline-offset-4 hover:underline">{link.title}</span>
                                      </Link>
                                  </li>
                              ))}
                          </ul>
                        </AccordionContent>
                    </AccordionItem>
                ))}
            </Accordion>
        </CardContent>
    </Card>
);

export default function LearnPage() {
    return (
        <div className="max-w-4xl mx-auto p-4 md:p-10 space-y-8">
            <section aria-labelledby="learn-heading" className="space-y-4">
                <div className="space-y-2">
                    <h1 id="learn-heading" className="font-headline text-3xl font-bold">
                        Learn with a study group
                    </h1>
                    <p>
                        Pick a topic to find a group or{' '}
                        <a className="underline underline-offset-4" href="#resources">
                            jump to courses and guides
                        </a>.
                    </p>
                </div>
                <ul className="divide-y overflow-hidden rounded-lg border bg-card">
                    {STUDY_TOPICS.map(topic => (
                        <li key={topic.id}>
                            <Link
                                href={studyGroupsHref(topic)}
                                prefetch={false}
                                className="group flex items-center gap-4 px-5 py-4 hover:bg-primary/10 focus-visible:outline-2 focus-visible:-outline-offset-2"
                            >
                                <span className="grid grow gap-1 sm:grid-cols-[12rem_1fr] sm:items-center">
                                    <span className="font-semibold group-hover:underline">
                                        {topic.name}
                                    </span>
                                    <span className="text-sm text-foreground/75">{topic.activity}</span>
                                </span>
                                <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
                            </Link>
                        </li>
                    ))}
                </ul>
            </section>
            <div id="resources" tabIndex={-1} className="scroll-mt-20">
                <LearningSection
                    title="Programming Theory"
                    description="Start here to learn the fundamental concepts of programming that apply to any language."
                    resources={programmingTheoryResources}
                />
            </div>

            <LearningSection 
                title="Learn Web Development"
                description="Curated resources to help you learn and master essential web development skills, from frontend to backend."
                resources={webLearningResources}
            />

            <LearningSection 
                title="Digital Marketing"
                description="Explore resources to learn about digital marketing strategies and tools."
                resources={digitalMarketingResources}
            />

            <LearningSection 
                title="Learn Mobile Development"
                description="Resources for building mobile applications for iOS and Android."
                resources={mobileLearningResources}
            />

            <LearningSection 
                title="Learn Backend"
                description="Explore languages and frameworks for server-side logic and systems programming."
                resources={backendLearningResources}
            />

            <LearningSection 
                title="Learn Systems"
                description="Explore languages for systems programming."
                resources={systemsLearningResources}
            />

            <LearningSection 
                title="Learn Databases"
                description="Curated resources for learning about different types of databases and data management."
                resources={databaseResources}
            />

            <LearningSection
                title="Learn Cloud Platforms"
                description="Official courses and docs for the cloud services developers build and deploy on."
                resources={cloudPlatformResources}
            />

            <LearningSection 
                title="Learn Blockchain & Web3"
                description="Curated resources to help you learn and master essential Web3 skills for the decentralized web."
                resources={web3LearningResources}
            />

            <LearningSection 
                title="Learn AI & Machine Learning"
                description="Dive into the world of AI and ML with these community-curated resources."
                resources={aiMachineLearningResources}
            />
            
            <LearningSection 
                title="Learn Cybersecurity"
                description="Curated resources to help you learn and master essential cybersecurity skills."
                resources={cybersecurityResources}
            />

            <Card>
                <CardHeader>
                    <CardTitle as="h2" className="font-headline text-3xl">Bookmark These</CardTitle>
                    <CardDescription>Official documentation worth keeping open while you build.</CardDescription>
                </CardHeader>
                <CardContent>
                    <ul className="grid gap-1 sm:grid-cols-2">
                        {bookmarkResources.map((link) => (
                            <li key={link.url}>
                                <Link href={link.url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-3 p-2 rounded-md hover:bg-accent transition-colors">
                                    <Link2 className="h-4 w-4 shrink-0" />
                                    <span className="font-medium underline-offset-4 hover:underline">{link.title}</span>
                                </Link>
                            </li>
                        ))}
                    </ul>
                </CardContent>
            </Card>
        </div>
    );
}
