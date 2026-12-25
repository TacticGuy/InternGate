/** A failure that every other posting would meet too, so the run should end. */
export class CannotRead extends Error {}

/** A free service has given all it will for now. Nothing is wrong: the postings left wait for the next run. */
export class UsedUp extends CannotRead {}

/** The service was too busy to answer. It says nothing about the posting. */
export class Busy extends Error {}

/** The posting does not say what the job is, as when an employer has only filled in the headings. */
export class NothingToRead extends Error {}
