import type { EmploymentType, RawJob } from '@interngate/core';
import type { Listing } from './connectors/connector.ts';

export type Rejection =
  | 'not-india'
  | 'not-engineering'
  | 'too-senior'
  | 'too-much-experience'
  | 'not-fulltime'
  | 'too-old';

export type Verdict =
  | { keep: true; employmentType: EmploymentType; minYears: number | null }
  | { keep: false; reason: Rejection };

/** Full-time roles that require this many years, or more, are left out. */
export const TOO_MANY_YEARS = 3;
/** Employers forget to close postings. One this old is more likely to be dead than open. */
const MAX_AGE_DAYS = 365;
const DAY = 24 * 60 * 60 * 1000;

const INDIA =
  /\b(india|ind|bengaluru|bangalore|hyderabad|pune|mumbai|chennai|gurgaon|gurugram|noida|delhi|kolkata|ahmedabad|kochi|jaipur|coimbatore|indore|chandigarh|mohali|thiruvananthapuram|trivandrum|visakhapatnam|bhubaneswar|nagpur|vadodara|karnataka|telangana|maharashtra|tamil nadu|kerala|haryana|gujarat|uttar pradesh|andhra pradesh|west bengal|rajasthan)\b/i;
const NOT_INDIA = /\bpakistan\b/i;

const ENGINEERING =
  /\b(engineer(ing)?|developer|programmer|sde|sdet|swe|mts|software|front[- ]?end|back[- ]?end|full[- ]?stack|devops|sre|data (scientist|science|analyst|analytics)|applied scientist|machine learning|ml|ai|deep learning|nlp|computer vision|s?qa|quality assurance|test automation|security (analyst|researcher)|cyber ?security|firmware|embedded|vlsi|(ic|analog|digital|physical|circuit) design|(design|silicon|soc|system) (validation|verification)|asic|fpga|rtl|hardware|robotics|android|ios|database administrator|dba|cloud|infrastructure|network(ing)?|systems? administrator|technology|technical (intern|trainee)|electronics|mechatronics|mechanical design|image processing|ros|bms|v&v|php|python|java|react|flutter)\b/i;
const OTHER_WORK =
  /\b(sales|marketing|recruit(er|ing|ment)|talent|hr|human resources|people|account (executive|manager|development)|business development|bdr|sdr|finance|financial|accountant|accounting|legal|counsel|paralegal|content|copywriter|writer|customer success|partnerships?|procurement|payroll|collections?|office|executive assistant|product manager|program manager|project manager|ux|designer|relationship|growth|category|supply chain|technician|interviewer|market research)\b/i;

const SENIOR =
  /\b(senior|sr|snr|staff|principal|lead|leader|manager|mgr|director|head|a?vp|vice president|architect|chief|distinguished|fellow|expert|iii|iv|consulting engineer|(?<!&)v(?!&)|(engineer|developer|sde|sdet|swe|sre)[ -]*[3-9])\b/i;
/** Workable's label. Used only when the posting states no years, because employers often leave it wrong. */
const SENIOR_LABEL = /^Experience level: (mid-senior|director|executive)/i;
const NOT_FULLTIME = /contract|freelance|part[- ]?time|temporary/i;
/** Apprenticeships are fixed-term training, like internships. Graduate and diploma trainees are full-time staff. */
const INTERN = /\b(interns?|internships?|co-?op|apprentices?|apprenticeships?)\b/i;

/** Student titles often name no field: "Intern", "Apprentice", "Intern, India R&D". Their text then decides. */
const STUDENT = /\b(interns?|internships?|co-?op|apprentices?|apprenticeships?|trainees?)\b/i;
const OTHER_STUDENT_WORK =
  /\b(graphics?|visual|video|photo(graphy)?|seo|search engine|social media|brand|events?|admin(istration)?|business|management|operations?|wellness|communications?|agronomy|medical|clinical|pharma(cy|cist)?|nurs(e|ing)|law|tax|audit|actuarial|economics|journalism|editor(ial)?|fashion|interior|teach(er|ing)|train(er|ing)|sourcing|purchasing|planning|calling|customer|community|csr|ui|ui\/ux)\b/i;
const ENGINEERING_STUDENT =
  /\b(b\.? ?tech|m\.? ?tech|b\.e\b|computer science|computer engineering|information technology|(bachelor|master|degree|diploma|pursuing|studying|student|enrolled|graduate|background)[^.\n]{0,90}\bengineering|engineering[^.\n]{0,40}\b(students?|degree|graduates?|discipline|background))/i;

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const NUMBER = `(\\d{1,2}(?:\\.\\d)?|${WORDS.join('|')})`;
const YEARS = new RegExp(`\\b${NUMBER}\\s*(?:\\(\\d{1,2}\\)\\s*)?(?:\\+|plus|or more)?\\s*(?:(?:-|–|—|to)\\s*${NUMBER}\\s*\\+?\\s*)?(?:years?|yrs?)\\b`, 'gi');
const TOPIC = /\bexperienced?\b|\bexp\b/i;
/** "BE with 3 years in substation testing". */
const DEGREE_WITH = /\b(b\.?e|b\.?tech|m\.?e|m\.?tech|degree|diploma)\b[^.]{0,30}\bwith\s*$/i;
/** Years that describe the company or a person's age, not a requirement. */
const BACKGROUND_BEFORE = /\b(we have|we've|our|combin(es|ing))\b/i;
const BACKGROUND = /\b((in|over) (just )?the (last|past)|years? old|of age)\b/i;
const OPTIONAL = /\b(preferred|nice[- ]to[- ]have|good[- ]to[- ]have|bonus|a plus|desirable)\b/i;
const OPTIONAL_BEFORE = /\b(preferably|ideally)\b/i;

/** Text between two numbers that makes the second an alternative: "4 years, or 2 years with a master's". */
const ALTERNATIVE = /\bor\b[^,;]{0,30}$|\b(master'?s?|master’s|m\.?s|m\.?tech|ph\.?d|doctorate)\b/i;

const toNumber = (text: string) => {
  const word = WORDS.indexOf(text.toLowerCase());
  return word === -1 ? Number(text) : word;
};

/**
 * The fewest years of experience a posting requires, or null when it states none.
 * Alternatives ("4 years, or 2 years with a master's") count as the easiest of them.
 * Otherwise the highest wins, because each number is a separate requirement.
 */
export function requiredYears(text: string): number | null {
  let required: number | null = null;
  let optionalSection = false;

  // "6 months to 2 years" and "up to 2 years" both start below one year.
  const inYears = text.replace(/\b(?:\d{1,2}\s*months?\s*(?:-|–|to)|up to)\s*(?=\d{1,2}\s*(?:years?|yrs?)\b)/gi, '0-');
  for (const line of inYears.split('\n')) {
    if (!line.trim()) continue;
    // "(A master's degree is a plus.)" is a remark on the line above it, not a heading.
    const isHeading = line.length < 60 && !/^\s*[*•·(-]/.test(line) && line.search(YEARS) === -1;
    if (isHeading) optionalSection = OPTIONAL.test(line);
    if (optionalSection) continue;
    // Some sources lose all line breaks. "Preferred" could then belong to any neighbouring item, so it is
    // ignored: missing a suitable role is better than listing one that needs years of experience.
    const layoutLost = line.length > 800;

    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      const stated: number[] = [];
      let end = 0;
      for (const match of sentence.matchAll(YEARS)) {
        const before = sentence.slice(0, match.index).split(/[;,(]/).at(-1)!;
        const after = sentence.slice(match.index + match[0].length).split(/[;,()]/)[0]!;
        const clause = before + match[0] + after;
        if (BACKGROUND.test(clause) || BACKGROUND_BEFORE.test(before)) continue;
        if (!layoutLost && (OPTIONAL.test(clause) || OPTIONAL_BEFORE.test(before))) continue;

        const isRequirement =
          TOPIC.test(sentence) || /\+|plus|more|-|–|—|\bto\b/i.test(match[0]) || DEGREE_WITH.test(before) || /\b(minimum|at least)\b/i.test(before);
        const years = toNumber(match[1]!);
        if (!isRequirement || years > 20) continue;
        const isAlternative = stated.length > 0 && ALTERNATIVE.test(sentence.slice(end, match.index));
        stated.push(isAlternative ? Math.min(stated.pop()!, years) : years);
        end = match.index + match[0].length;
      }
      if (stated.length) required = Math.max(required ?? 0, ...stated);
    }
  }
  return required;
}

/** The role itself is named first: "Software Engineer, Financial Insights" is engineering, not finance. */
function isEngineering(title: string): boolean {
  const role = title.split(/\s[-–|]\s|[,(|]/)[0]!;
  return ENGINEERING.test(role) ? !OTHER_WORK.test(role) : ENGINEERING.test(title) && !OTHER_WORK.test(title);
}

/** An intern, apprentice or trainee title that says nothing about the kind of work. */
const isOpenStudentTitle = (title: string) =>
  STUDENT.test(title) && !isEngineering(title) && !OTHER_WORK.test(title) && !OTHER_STUDENT_WORK.test(title);

// "Member of Technical Staff" is an ordinary engineer title, not a staff-level one.
const cleanTitle = (title: string) =>
  title.replace(/[\s_]+/g, ' ').replace(/member,? (of )?(the )?technical staff/gi, 'MTS');

/** The checks that need only a title and a location. */
export function rejectListing({ title, locations, countryCode }: Listing): Rejection | null {
  const inIndia = countryCode === 'IN' || locations.some((l) => INDIA.test(l) && !NOT_INDIA.test(l));
  if (!inIndia) return 'not-india';
  if (!isEngineering(cleanTitle(title)) && !isOpenStudentTitle(cleanTitle(title))) return 'not-engineering';
  if (SENIOR.test(cleanTitle(title))) return 'too-senior';
  return null;
}

/** The job file lists only technical roles, so there a title such as "IT Associate" is enough. These still are not. */
const NOT_TECHNICAL =
  /\b(marketing|seo|search engine|recruit(er|ing|ment)|hiring|talent pipeline|pharm|(visual|industrial|graphic|product) design|artist|customer service|corporate planning|facility|^test\d*$)\b/i;

/** The fewest years the job file states for a role, or null. */
export const statedYears = (job: RawJob) => requiredYears(/^Experience: .*/.exec(job.description)?.[0] ?? '');

/**
 * `fromFile` is for roles from the job file (connectors/feed.ts), which has already sorted out the technical ones. The
 * years it states for a role count before those in its list of requirements.
 */
export function judge(job: RawJob, now = Date.now(), fromFile = false): Verdict {
  const reason = rejectListing(job);
  const trusted = fromFile && !NOT_TECHNICAL.test(job.title);
  if (reason && !(trusted && reason === 'not-engineering')) return { keep: false, reason };
  if (trusted && SENIOR.test(cleanTitle(job.title))) return { keep: false, reason: 'too-senior' };
  if (job.postedAt && now - Date.parse(job.postedAt) > MAX_AGE_DAYS * DAY) return { keep: false, reason: 'too-old' };

  const title = cleanTitle(job.title);
  if (!trusted && isOpenStudentTitle(title) && !ENGINEERING_STUDENT.test(job.description)) return { keep: false, reason: 'not-engineering' };

  const stated = fromFile ? statedYears(job) : null;
  const minYears = stated ?? requiredYears(`${title}\n${job.description}`);
  if (INTERN.test(title) || INTERN.test(job.commitment ?? '')) {
    return { keep: true, employmentType: 'internship', minYears };
  }
  const commitment = job.commitment ?? '';
  if (NOT_FULLTIME.test(commitment) && !/full/i.test(commitment)) return { keep: false, reason: 'not-fulltime' };
  if (minYears === null && SENIOR_LABEL.test(job.description)) return { keep: false, reason: 'too-senior' };
  if (minYears !== null && minYears >= TOO_MANY_YEARS) return { keep: false, reason: 'too-much-experience' };
  return { keep: true, employmentType: 'fulltime', minYears };
}
