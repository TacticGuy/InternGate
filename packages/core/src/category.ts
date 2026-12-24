export const categories = ['software', 'hardware', 'misc'] as const;
export type Category = (typeof categories)[number];

// Read from top to bottom: the first list that matches decides. A title often fits several ("Embedded Software
// Engineer", "Mechanical Design Engineer - Data Centre"), so the more telling words come first.

/** Chips, boards and the code that runs right on them. */
const HARDWARE =
  /\b(hardware|hw|embedded|firmware|vlsi|asic|fpga|rtl|verilog|semiconductors?|silicon|pcb|dft|soc (design|verification|validation|functional)|bsp|dsp(?! analytics)|(analog|digital|ic|circuit|memory|physical|cpu|gpu|mixed[- ]signal|standard cell|board|layout) (mask )?(design|layout|verification)|design verification|(design|functional|power|cluster|platform|pmic systems?) validation|autosar|modem|(pre|post)[- ]silicon|(signal|power) integrity|pcie|(?<!software )verification (engineer|and validation)|rf|microwave|electronics?|device drivers?|emulation|serdes|eda)\b/i;
/** Named business products, and engineering that is not computing. */
const OTHER_FIELD =
  /\b(sap|abap|salesforce|servicenow|oracle (?!cloud|dba|database)|workday|peoplesoft|dynamics|guidewire|pega|appian|sharepoint|mechanical|civil|electrical|structur(al|es)|chemical|piping|hvac|plumbing|geotechnical|highways?|bridges?|rail(way)?|water|environmental|aerospace|propulsion|automotive|vehicle|mechatronics|robotics|instrumentation|controls?|plc|scada|manufacturing|production|process engineer(ing)?|industrial|tooling|cad|cae|cfd|fea|bim|revit|thermal|materials|welding|maintenance|commissioning|substation|power (systems?|electronics|engineer)|protection|geospatial|gis|(supplier|product|manufacturing) quality|quality (engineer|inspector|control)|product design|biomedical|medical devices?)\b/i;
const SOFTWARE =
  /\b(software|sw|developer|development engineer|apps? dev|cloud ?ops|vulnerability|programmer|sde|sdet|swe|mts|full[- ]?stack|front[- ]?end|back[- ]?end|web|mobile|android|ios|flutter|java|javascript|typescript|python|php|react|angular|node|golang|devops|sre|site reliability|data|database|dba|analytics engineer|machine learning|ml|mlops|ai|genai|llms?|nlp|deep learning|computer vision|cloud|aws|azure|gcp|kubernetes|platform|qa|sqa|artificial intelligence|agentic|copilot|prompt|power (bi|platform|apps)|business intelligence|bi|mainframe|snowflake|databricks|sql|etl|crm|ui|technical staff|applied scientist|forward deployed|computer science|applications?|integrations?|systems? (engineer|analyst|analysis)|security|iam|vapt|quality assurance|test(ing|er)?|automation|cyber ?security|(penetration|solutions?|api|rpa|game|blockchain|infrastructure|technology|it|cots) (engineer|analyst|intern|tester|consultant|development))\b/i;
/** Names that end or begin with a sign, which \b cannot see. */
const SIGNED = /(c\+\+|c#|\.net\b)/i;
/** Looking after computers rather than writing for them. Checked before SOFTWARE: "Cloud Support Engineer". */
const RUNNING_IT =
  /\b(support|help ?desk|service desk|service engineer|field engineer|desktop|network(ing)?|noc|soc|siem|administrat(or|ion)|admin|it (operations|infrastructure|technician|engineer)|technician|operator|implementation)\b/i;
const CODES = /\b(software|developer|sde|sdet|swe|devops|sre|security|vapt|iam)\b/i;

const SOFTWARE_SKILLS = /\b(python|java|javascript|typescript|react|node\.?js|c\+\+|c#|\.net|golang|sql|docker|kubernetes|aws|azure|gcp|git|machine learning|tensorflow|pytorch|rest|apis?)\b/i;
const HARDWARE_SKILLS = /\b(verilog|vhdl|systemverilog|uvm|fpga|pcb|rtl|embedded c|microcontrollers?|cadence|synopsys)\b/i;

/** Which part of engineering a role belongs to, from its title. Its skills decide only when the title is general. */
export function categoryOf({ title, skills = [] }: { title: string; skills?: string[] }): Category {
  const text = title.replace(/_/g, ' ');
  if (HARDWARE.test(text)) return 'hardware';
  if (OTHER_FIELD.test(text) && !/\b(software|developer)\b/i.test(text)) return 'misc';
  if (RUNNING_IT.test(text) && !CODES.test(text)) return 'misc';
  if (SOFTWARE.test(text) || SIGNED.test(text)) return 'software';
  if (skills.some((skill) => HARDWARE_SKILLS.test(skill))) return 'hardware';
  if (skills.filter((skill) => SOFTWARE_SKILLS.test(skill)).length >= 2) return 'software';
  return 'misc';
}
