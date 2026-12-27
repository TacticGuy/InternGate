import { kindOf, kinds, type Kind, type SiteListing } from '@interngate/core';
import { newestFirst } from './board.ts';
import { siteData } from './site-data.ts';

/** What the work is, at the top of each kind's page. */
const about: Record<Kind, string> = {
  'software-engineering': 'Designing, writing and maintaining software. Postings mostly ask for one programming language known well, data structures and algorithms, databases and Git.',
  'ai-machine-learning': 'Building models and the products around them, from classic machine learning to generative AI. Postings mostly ask for Python, statistics, and a library such as PyTorch or scikit-learn.',
  'core-engineering': 'Designing, building and maintaining machines, structures and power systems. Postings mostly ask for a degree in that branch and its tools, such as AutoCAD, SolidWorks, Revit or PLCs.',
  'data-engineering-analytics': 'Moving data to where it is useful and finding answers in it. Postings mostly ask for SQL and Python, and either a data platform such as Spark or Snowflake or a reporting tool such as Power BI.',
  'devops-cloud': 'Keeping software running: release pipelines, cloud servers, monitoring and fixing outages. Postings mostly ask for Linux, a cloud such as AWS or Azure, Docker, Kubernetes and scripting.',
  'qa-testing': 'Finding faults before users do, by hand and with automated tests. Postings mostly ask for test design, a programming language and tools such as Selenium, Playwright or Postman.',
  'it-support': 'Keeping computers, networks and the people who use them working. Postings mostly ask for networking basics, Windows and Linux administration, clear communication and often shift work.',
  'vlsi-hardware': 'Designing and checking chips, circuit boards and other electronics. Postings mostly ask for digital or analog fundamentals, Verilog or SystemVerilog, and lab or design tools.',
  cybersecurity: 'Protecting systems and data: watching for attacks, testing defences and fixing weak spots. Postings mostly ask for networking, operating systems, scripting and knowledge of common attacks.',
  'sap-salesforce': 'Setting up and extending the products large companies run on, such as SAP, Salesforce, ServiceNow and Oracle. Postings mostly ask for experience with the product, and its certificates help.',
  'backend-development': 'Building the services and databases behind apps and websites. Postings mostly ask for Java, Python, .NET or Node.js, along with SQL and APIs.',
  'full-stack-development': 'Working on both the screens and the services behind them. Postings mostly ask for JavaScript with React or Angular, a backend language and SQL.',
  'embedded-systems': 'Writing the code inside devices, from cars to sensors. Postings mostly ask for C or C++, microcontrollers, communication protocols and debugging on real hardware.',
  research: 'Exploring new methods and products in a lab or research team. Many postings ask for a postgraduate degree or a strong project record in the subject.',
  'frontend-development': 'Building what people see and use in a browser. Postings mostly ask for HTML, CSS, JavaScript or TypeScript, and a framework such as React or Angular.',
  'mobile-app-development': 'Building apps for Android and iPhone. Postings mostly ask for Kotlin, Swift, Flutter or React Native, and often an app you have built.',
  other: 'Trainee, project and product roles whose titles fit no single group. The posting says which team or subject each one is for.',
};

export interface RoleGroup {
  kind: Kind;
  name: string;
  also: string;
  about: string;
  /** Newest first. */
  jobs: SiteListing[];
}

const byKind = Object.groupBy(siteData?.listings ?? [], (job) => kindOf({ title: job.title, skills: job.details?.skills }));

/** Every kind of work, the one with the most roles first and "Other" last. Some can be empty. */
export const roleGroups: RoleGroup[] = (Object.keys(kinds) as Kind[])
  .map((kind) => ({ kind, ...kinds[kind], about: about[kind], jobs: newestFirst(byKind[kind] ?? []) }))
  .sort((a, b) => Number(a.kind === 'other') - Number(b.kind === 'other') || b.jobs.length - a.jobs.length);

export const rolePath = (kind: Kind) => `/roles/${kind}/`;

/** The cities these roles are in, the busiest first. */
export function citiesOf(jobs: SiteListing[]) {
  const counts = new Map<string, number>();
  for (const city of jobs.flatMap((job) => job.cities)) counts.set(city, (counts.get(city) ?? 0) + 1);
  return [...counts].map(([value, count]) => ({ value, label: value, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

const number = new Intl.NumberFormat('en-IN');
export const amount = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n === 1 ? one : many}`;
