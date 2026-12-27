import { describe, expect, it } from 'vitest';
import { kindOf, type Kind } from './kind.ts';

const examples: Partial<Record<Kind, string[]>> = {
  'software-engineering': ['Software Engineer I', 'SDE I Intern', 'Associate Developer Support Engineer'],
  'ai-machine-learning': ['Data Science Intern', 'AI/ML Engineer', 'AI Backend Engineer'],
  'core-engineering': ['Mechanical Design Engineer', 'Site Engineer - Guntur', 'Field Service Engineer 1', 'Design Engineer', 'Junior Engineer - Quality'],
  'data-engineering-analytics': ['Data Analyst', 'Associate ETL Developer', 'Software Engineer, Data'],
  'devops-cloud': ['DevOps Engineer', 'Software Engineer SRE', 'Cloud Engineer (Azure+ Terraform)'],
  'qa-testing': ['SDET 2', 'QA Automation Engineer (Mobile)', 'Software Test Engineer II'],
  'it-support': ['Technical Support Engineer 2', 'Network Engineer', 'Data Center System Administrator', 'Cloud Support Engineer'],
  'vlsi-hardware': ['Design Verification Engineer', 'PCB Design Engineer', 'RF Engineer'],
  cybersecurity: ['SOC Engineer - L2', 'Cyber Security Analyst', 'MS Engineer L2, Network Security'],
  'sap-salesforce': ['ServiceNow Developer', 'SAP Consultant', 'Salesforce DevOps Engineer'],
  'backend-development': ['Java Developer', '.NET Developer', 'Software Engineer (Backend)'],
  'full-stack-development': ['Java Fullstack Developer', 'Software Engineer (Java + React)'],
  'embedded-systems': ['Embedded Software Engineer', 'Firmware Test Engineer'],
  research: ['PhD Research Intern', 'R&D Engineer - Radiology'],
  'frontend-development': ['Frontend Engineer (React & Next.js)', 'Web Developer - Intern'],
  'mobile-app-development': ['Android - SDE 1', 'Flutter Developer Intern'],
  other: ['Graduate Engineer Trainee', 'College Intern'],
};

describe('kindOf', () => {
  for (const [kind, titles] of Object.entries(examples)) it.each(titles)(`puts %s in ${kind}`, (title) => expect(kindOf({ title })).toBe(kind));

  it('uses the skills when the title is general', () => {
    expect(kindOf({ title: 'Engineering Intern', skills: ['Python', 'SQL'] })).toBe('software-engineering');
    expect(kindOf({ title: 'Engineering Intern', skills: ['Verilog'] })).toBe('vlsi-hardware');
  });
});
