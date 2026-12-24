import { describe, expect, it } from 'vitest';
import { categoryOf, type Category } from './category.ts';

const examples: Record<Category, string[]> = {
  software: [
    'Software Engineer Intern',
    'SDE-2 (JAVA)',
    'Data Analyst',
    'C++ Engineer',
    'Interim Engineering Intern_2027_SW',
    'Salesforce Developer',
    'Automotive Software Engineer',
    'Software Verification Engineer',
    'Cyber Security Analyst',
  ],
  hardware: [
    'Embedded Software Engineer',
    'Firmware Engineer',
    'RTL Design Intern',
    'PCIe IP Verification Engineer',
    'Interim Engineering Intern_HW',
    'Signal and Power Integrity Engineer',
  ],
  misc: [
    'Mechanical Design Engineer - Data Centre',
    'Site Engineer - Nellore',
    'SAP Consultant',
    'Cloud Support Engineer',
    'SOC Engineer - L2',
    'Graduate Engineer Trainee',
  ],
};

describe('categoryOf', () => {
  for (const [category, titles] of Object.entries(examples))
    it.each(titles)(`puts %s in ${category}`, (title) => expect(categoryOf({ title })).toBe(category));

  it('uses the skills only when the title is general', () => {
    expect(categoryOf({ title: 'Engineering Intern', skills: ['Python', 'SQL'] })).toBe('software');
    expect(categoryOf({ title: 'Engineering Intern', skills: ['Verilog'] })).toBe('hardware');
    expect(categoryOf({ title: 'Engineering Intern', skills: ['Python'] })).toBe('misc');
    expect(categoryOf({ title: 'Civil Engineer', skills: ['Python', 'SQL'] })).toBe('misc');
  });
});
