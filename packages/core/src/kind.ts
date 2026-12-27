import { categoryOf } from './category.ts';

/** The kinds of work roles are grouped by on /roles/. `also` holds other names people search for. */
export const kinds = {
  'software-engineering': { name: 'Software engineering', also: 'sde swe developer programmer software developer' },
  'ai-machine-learning': { name: 'AI, machine learning and data science', also: 'ml aiml genai generative ai llm nlp deep learning data scientist computer vision' },
  'core-engineering': { name: 'Core engineering (mechanical, electrical, civil)', also: 'chemical manufacturing production quality eee mechatronics automotive aerospace design engineer' },
  'data-engineering-analytics': { name: 'Data engineering and data analyst', also: 'data analytics sql etl bi business intelligence power bi tableau database dba snowflake databricks' },
  'devops-cloud': { name: 'DevOps, cloud and site reliability', also: 'sre aws azure gcp kubernetes docker platform engineer infrastructure' },
  'qa-testing': { name: 'QA and software testing', also: 'sdet tester test engineer quality assurance automation testing selenium' },
  'it-support': { name: 'IT support and networking', also: 'helpdesk service desk technical support application support network engineer noc system administrator' },
  'vlsi-hardware': { name: 'VLSI, chip design and hardware', also: 'asic fpga rtl verilog design verification physical design analog rf semiconductor electronics ece' },
  cybersecurity: { name: 'Cybersecurity', also: 'cyber security infosec soc analyst penetration testing vapt iam siem ethical hacking' },
  'sap-salesforce': { name: 'SAP, Salesforce and enterprise software', also: 'abap servicenow oracle erp crm workday dynamics guidewire pega' },
  'backend-development': { name: 'Backend development', also: 'back end java spring boot python node golang dotnet .net c# php api' },
  'full-stack-development': { name: 'Full-stack development', also: 'fullstack mern mean' },
  'embedded-systems': { name: 'Embedded systems and firmware', also: 'microcontroller rtos iot embedded c device driver autosar' },
  research: { name: 'Research', also: 'researcher research engineer phd scientist r&d' },
  'frontend-development': { name: 'Frontend and web development', also: 'front end react angular ui developer javascript typescript' },
  'mobile-app-development': { name: 'Mobile app development', also: 'android ios flutter react native kotlin swift app developer' },
  other: { name: 'Other engineering roles', also: 'graduate engineer trainee apprentice consultant project engineer business analyst' },
} as const;
export type Kind = keyof typeof kinds;

const ENTERPRISE =
  /\b(sap|abap|salesforce|sfdc|servicenow|oracle (?!cloud|dba|database)|workday|peoplesoft|dynamics (365|crm|ax)|d365|guidewire|pega|appian|sharepoint|erp|crm|netsuite)\b/i;
const CORE =
  /\b(mechanical|civil|electrical|structur(al|es)|chemical|piping|hvac|plumbing|geotechnical|highways?|bridges?|rail(way)?|water|environmental|aerospace|propulsion|aircraft|automotive|vehicle|mechatronics|robotics|instrumentation|controls?|plc|scada|manufacturing|production engineer|process engineer(ing)?|industrial|tooling|cad|cae|cfd|fea|bim|revit|thermal|materials|welding|maintenance|commissioning|substation|power (systems?|electronics|engineer)|protection|(supplier|product|manufacturing) quality|quality (engineer|inspector|control)|product design|biomedical|medical devices?|(field|service) (service )?engineer|site engineer|design engineer|simulation|equipment|traffic|autocad|subsea|safety|field services?|quality(?= *$))\b/i;
const SUPPORT =
  /\b(support|help ?desk|service desk|desktop|network(s|ing)?|noc|administrat(or|ion)|admin|data ?cent(er|re)|it (operations|infrastructure|technician|engineer|analyst|specialist)|technician|managed services|ms engineer|telecom(munications)?|cross technology)\b/i;
const CODES = /\b(software|developer|sde|sdet|swe|devops|sre)\b/i;

// Read from top to bottom: the first that matches decides, so the more telling words come first.
const RULES: [Kind, RegExp][] = [
  ['cybersecurity', /\b(security|cyber|cybersecurity|soc|siem|vapt|iam|penetration|pen ?test(er|ing)?|infosec|vulnerability|threat|appsec|devsecops|sailpoint)\b/i],
  ['ai-machine-learning', /\b(ai|a\.i|aiml|ml|mlops|machine learning|artificial intelligence|gen ?ai|llms?|nlp|deep learning|computer vision|data scien(ce|tist)|agentic|copilot|prompt|applied scien(ce|tist))\b/i],
  ['qa-testing', /\b(qa|qe|sqa|sdet|quality assurance|quality engineering|test(ing|er|s)?|test automation|software (quality|verification|validation)|automation)\b/i],
  ['mobile-app-development', /\b(android|ios|flutter|mobile|react native|kotlin)\b/i],
  ['full-stack-development', /\b(full[- ]?stack|mern|mean stack)\b/i],
  ['frontend-development', /\b(front[- ]?end|ui(?! path)|react(js)?|angular|vue|web|javascript|typescript)\b/i],
  ['data-engineering-analytics', /\b(data(?! ?cent)|etl|analytics|bi|sql|database|dba|snowflake|databricks|tableau|business intel(ligence)?|big data)\b/i],
  ['devops-cloud', /\b(dev ?ops|sre|site reliability|reliability|cloud( ?ops)?|aws|azure|gcp|kubernetes|platform engineer(ing)?|infrastructure|linux)\b/i],
  ['backend-development', /(\b(back[- ]?end|java|spring|python|node(js)?|golang|php|apis?|microservices)\b|\.net\b|c#)/i],
  ['research', /\b(research(er)?|scientist|r&d|phd)\b/i],
];
const EMBEDDED = /\b(embedded|firmware|bsp|autosar|rtos|microcontrollers?|iot|device drivers?)\b/i;

/** The kind of work a role is, from its title. Its skills decide only when the title is general. */
export function kindOf({ title, skills = [] }: { title: string; skills?: string[] }): Kind {
  const text = title.replace(/_/g, ' ');
  if (EMBEDDED.test(text)) return 'embedded-systems';
  const category = categoryOf({ title, skills });
  if (category === 'hardware') return 'vlsi-hardware';
  if (ENTERPRISE.test(text)) return 'sap-salesforce';
  const codes = CODES.test(text);
  if (!codes && CORE.test(text)) return 'core-engineering';
  if (!codes && SUPPORT.test(text) && !/\bsecurity\b/i.test(text)) return 'it-support';
  const fits = RULES.filter(([, words]) => words.test(text)).map(([kind]) => kind);
  // "Software Engineer (Java + React)" is both halves of the stack.
  if (fits[0] === 'frontend-development' && fits.includes('backend-development')) return 'full-stack-development';
  if (fits[0]) return fits[0];
  return category === 'software' ? 'software-engineering' : 'other';
}
