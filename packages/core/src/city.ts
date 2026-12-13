/** Employers spell cities in many ways ("Banglore", "Bangalore North"), so each is matched by a pattern. */
const CITIES: [name: string, pattern: RegExp][] = [
  ['Bengaluru', /\bb[ae]n\w*l(oo?|u)r/i],
  ['Hyderabad', /\bhyd\w*bad|secunderabad/i],
  ['Pune', /\bpune\b|pimpri/i],
  ['Mumbai', /mumbai|bombay|\bthane\b/i],
  ['Delhi NCR', /delhi|noida|gurgaon|gurugram|faridabad|ghaziabad|\bncr\b/i],
  ['Chennai', /chennai/i],
  ['Kolkata', /kolkata|calcutta/i],
  ['Ahmedabad', /\bahm[ae]d[ae]bad|gandhinagar/i],
  ['Vadodara', /vadodara|baroda/i],
  ['Coimbatore', /coimbatore/i],
  ['Kochi', /\bkochi\b|cochin|ernakulam/i],
  ['Thiruvananthapuram', /thiruvananthapuram|trivandrum/i],
  ['Indore', /\bindore\b/i],
  ['Jaipur', /jaipur/i],
  ['Chandigarh', /chandigarh|mohali/i],
  ['Nagpur', /nagpur/i],
  ['Kanpur', /kanpur/i],
  ['Bhubaneswar', /bhubaneswar/i],
  ['Visakhapatnam', /visakhapatnam|vizag/i],
];

/** The cities a job can be filtered by. Empty when it names none we know. */
export function citiesIn(locations: string[]): string[] {
  return CITIES.filter(([, pattern]) => locations.some((l) => pattern.test(l))).map(([name]) => name);
}
