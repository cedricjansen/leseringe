import path from 'node:path';

/**
 * Keeps feature modules self-contained (NFR-CORE-EXT, NFR-EXT-001, NFR-ARCH-001):
 * - code outside a module may import only its index.ts / index.tsx;
 * - the frontend (src/web) and the server (src/server) never import each other;
 * - in app code (src/), only a module's own db/ folder or src/server/core/db/ may use the database
 *   driver. Test set-up outside src/ may, to create and drop test databases.
 */

const AREAS = ['src/server', 'src/web'];
const DB_DRIVERS = new Set(['pg', 'postgres', 'pg-pool']);
const ENTRY = /^index\.tsx?$/;

/**
 * @param {string} file absolute path
 * @param {string} root absolute project root
 * @returns {{ area?: string, module?: string, rest?: string, relative: string }}
 */
function classify(file, root) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  for (const area of AREAS) {
    if (relative === area || relative.startsWith(`${area}/`)) {
      const inside = relative.slice(area.length + 1);
      const match = /^modules\/([^/]+)(?:\/(.*))?$/.exec(inside);
      if (match) return { area, module: match[1], rest: match[2] ?? '', relative };
      return { area, relative };
    }
  }
  return { relative };
}

/** @type {import('eslint').Rule.RuleModule} */
export const moduleBoundaries = {
  meta: {
    type: 'problem',
    docs: { description: 'Keep feature modules, frontend and server apart' },
    schema: [],
    messages: {
      internals:
        'Do not import the internals of module "{{module}}" ({{target}}). Import from its index.ts, or move shared code into core.',
      crossArea: '{{from}} must not import from {{to}}.',
      database:
        'The database driver "{{driver}}" may only be used in src/server/core/db/ or a module\'s own db/ folder.',
    },
  },
  create(context) {
    const root = context.cwd;
    const filename = context.filename;
    const source = classify(filename, root);

    /** @param {import('estree').Node} node @param {unknown} value */
    function check(node, value) {
      if (typeof value !== 'string') return;
      if (!value.startsWith('.') && !path.isAbsolute(value)) {
        const driver = value.split('/')[0];
        if (driver && DB_DRIVERS.has(driver) && source.relative.startsWith('src/')) {
          const allowed =
            source.relative.startsWith('src/server/core/db/') ||
            (source.area === 'src/server' && source.module !== undefined && source.rest?.startsWith('db/'));
          if (!allowed) context.report({ node, messageId: 'database', data: { driver } });
        }
        return;
      }
      const target = classify(path.resolve(path.dirname(filename), value), root);
      if (source.area && target.area && source.area !== target.area) {
        context.report({ node, messageId: 'crossArea', data: { from: source.area, to: target.area } });
        return;
      }
      if (!target.module) return;
      const sameModule = source.area === target.area && source.module === target.module;
      if (!sameModule && !ENTRY.test(target.rest ?? '')) {
        context.report({ node, messageId: 'internals', data: { module: target.module, target: target.relative } });
      }
    }

    return {
      ImportDeclaration(node) {
        check(node.source, node.source.value);
      },
      ExportNamedDeclaration(node) {
        if (node.source) check(node.source, node.source.value);
      },
      ExportAllDeclaration(node) {
        check(node.source, node.source.value);
      },
      ImportExpression(node) {
        if (node.source.type === 'Literal') check(node.source, node.source.value);
      },
    };
  },
};

