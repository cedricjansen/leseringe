import path from 'node:path';
import { ESLint, RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, expect, it } from 'vitest';
import { noSqlInterpolation } from './no-sql-interpolation.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.afterAll = afterAll;

const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } });

describe('NFR-SEC-005: database access uses parameterised queries only', () => {
  tester.run('no-sql-interpolation', noSqlInterpolation, {
    valid: [
      "db.query('SELECT * FROM users WHERE id = $1', [id]);",
      'db.query(`SELECT ${COLUMNS} FROM groups WHERE id = $1`, [id]);',
      "db.query({ text: 'SELECT 1', values: [] });",
      'db.query(SQL_CONSTANT, [id]);',
    ],
    invalid: [
      { code: 'db.query(`SELECT * FROM users WHERE id = ${id}`);', errors: [{ messageId: 'interpolated' }] },
      { code: "db.query('SELECT * FROM users WHERE id = ' + id);", errors: [{ messageId: 'interpolated' }] },
      { code: 'db.query(`SELECT ${columns.join(",")} FROM users`);', errors: [{ messageId: 'interpolated' }] },
      { code: "db.query({ text: 'DELETE FROM x WHERE id = ' + id });", errors: [{ messageId: 'interpolated' }] },
      { code: "client.query(['SELECT', name].join(' '));", errors: [{ messageId: 'interpolated' }] },
    ],
  });

  it('is part of the project lint that the build runs', async () => {
    const root = path.resolve(import.meta.dirname, '..');
    const eslint = new ESLint({ cwd: root });
    const [result] = await eslint.lintText('export const f = (db: { query: (s: string) => void }, id: string) => db.query(`SELECT ${id}`);\n', {
      filePath: path.join(root, 'src/server/modules/groups/db/x.ts'),
    });
    expect(result?.messages.map((m) => m.ruleId)).toContain('local/no-sql-interpolation');
  });
});
