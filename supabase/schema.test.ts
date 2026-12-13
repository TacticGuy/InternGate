import { readdirSync, readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { atsType } from '@interngate/core';
import { afterAll, beforeAll, expect, test } from 'vitest';

// Runs the real migrations in an in-process Postgres, so no database server is needed.
const db = new PGlite();
const migrations = new URL('./migrations/', import.meta.url);

beforeAll(async () => {
  for (const file of readdirSync(migrations).sort()) {
    await db.exec(readFileSync(new URL(file, migrations), 'utf8'));
  }
  await db.exec(`
    insert into companies (id, name, slug)
      values ('00000000-0000-0000-0000-000000000001', 'Acme', 'acme');
    insert into sources (id, company_id, ats, board_token)
      values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'lever', 'acme');
  `);
  await addJob('first', 'acme-intern-000001');
}, 60_000);

afterAll(() => db.close());

function addJob(externalId: string, slug: string, applyUrl = 'https://example.com/apply') {
  return db.query(
    `insert into jobs (company_id, source_id, external_id, slug, title, employment_type, apply_url, description, fingerprint)
     values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002',
             $1, $2, 'Intern', 'internship', $3, 'Text', 'abc')`,
    [externalId, slug, applyUrl],
  );
}

test('a job slug can never change, but other fields can', async () => {
  await expect(db.query(`update jobs set slug = 'new-slug'`)).rejects.toThrow('permanent');
  await db.query(`update jobs set title = 'Software Intern'`);
});

test('the same posting cannot be stored twice', async () => {
  await expect(addJob('first', 'acme-intern-000002')).rejects.toThrow('unique');
});

test('an unsafe apply link is refused', async () => {
  await expect(addJob('second', 'acme-intern-000003', 'javascript:alert(1)')).rejects.toThrow('check');
});

test('a closed job needs a closing time', async () => {
  await expect(db.query(`update jobs set status = 'closed'`)).rejects.toThrow('check');
});

test('every table has row-level security', async () => {
  const { rows } = await db.query(
    `select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`,
  );
  expect(rows).toEqual([]);
});

test('the database accepts every ATS the code knows', async () => {
  for (const ats of atsType.options) {
    await db.query(
      `insert into sources (company_id, ats, board_token) values ('00000000-0000-0000-0000-000000000001', $1, 'ats-test')`,
      [ats],
    );
  }
});
