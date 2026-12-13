import path from 'node:path';
import { ESLint, RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';
import { expect } from 'vitest';
import { moduleBoundaries } from './module-boundaries.js';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.afterAll = afterAll;

const root = path.resolve(import.meta.dirname, '..');
const file = (relative) => path.join(root, relative);
const tester = new RuleTester({ languageOptions: { parser: tseslint.parser } });

describe('NFR-CORE-EXT / NFR-EXT-001: modules do not import each other\'s internals', () => {
  tester.run('module-boundaries', moduleBoundaries, {
    valid: [
      { filename: file('src/server/modules/books/routes.ts'), code: "import { x } from './db/repo.ts';" },
      { filename: file('src/server/modules/books/routes.ts'), code: "import { groups } from '../groups/index.ts';" },
      { filename: file('src/server/registry.ts'), code: "import { books } from './modules/books/index.ts';" },
      { filename: file('src/server/modules/books/routes.ts'), code: "import { defineModule } from '../../core/module.ts';" },
      { filename: file('src/web/modules/board/Board.tsx'), code: "import { Map } from '../map/index.tsx';" },
      { filename: file('src/web/registry.ts'), code: "export { board } from './modules/board/index.ts';" },
      { filename: file('src/server/modules/books/index.ts'), code: "import Fastify from 'fastify';" },
    ],
    invalid: [
      {
        filename: file('src/server/modules/books/routes.ts'),
        code: "import { members } from '../groups/db/repo.ts';",
        errors: [{ messageId: 'internals' }],
      },
      {
        filename: file('src/server/core/app.ts'),
        code: "import { x } from '../modules/books/routes.ts';",
        errors: [{ messageId: 'internals' }],
      },
      {
        filename: file('src/web/modules/board/Board.tsx'),
        code: "export * from '../map/Pins.tsx';",
        errors: [{ messageId: 'internals' }],
      },
      {
        filename: file('src/server/modules/books/routes.ts'),
        code: "const m = await import('../groups/service.ts');",
        errors: [{ messageId: 'internals' }],
      },
      {
        filename: file('src/web/App.tsx'),
        code: "import { registry } from '../server/registry.ts';",
        errors: [{ messageId: 'crossArea' }],
      },
      {
        filename: file('src/server/modules/books/routes.ts'),
        code: "import { App } from '../../../web/App.tsx';",
        errors: [{ messageId: 'crossArea' }],
      },
    ],
  });
});

describe('NFR-ARCH-001: database access only through each module\'s own layer', () => {
  tester.run('module-boundaries', moduleBoundaries, {
    valid: [
      { filename: file('src/server/core/db/pool.ts'), code: "import pg from 'pg';" },
      { filename: file('src/server/modules/books/db/books.ts'), code: "import type { Pool } from 'pg';" },
      { filename: file('tests/db.ts'), code: "import pg from 'pg';" },
    ],
    invalid: [
      { filename: file('src/server/modules/books/routes.ts'), code: "import pg from 'pg';", errors: [{ messageId: 'database' }] },
      { filename: file('src/web/App.tsx'), code: "import postgres from 'postgres';", errors: [{ messageId: 'database' }] },
    ],
  });
});

describe('NFR-CORE-EXT: the rule is part of the project lint that the build runs', () => {
  it('fails the project lint for an import of another module\'s internals', async () => {
    const eslint = new ESLint({ cwd: root });
    const [result] = await eslint.lintText("import { members } from '../groups/db/repo.ts';\nexport const x = members;\n", {
      filePath: file('src/server/modules/books/routes.ts'),
    });
    expect(result?.messages.map((m) => m.ruleId)).toContain('local/module-boundaries');
    expect(result?.errorCount).toBeGreaterThan(0);
  });
});
