/**
 * NFR-SEC-005: SQL text passed to query() must be fixed text. Values go in the parameter
 * array ($1, $2, ...), never into the string. Interpolating constants (e.g. a column list)
 * is allowed only when every interpolated value is an identifier written in UPPER_CASE.
 */

const CONSTANT = /^[A-Z][A-Z0-9_]*$/;

/** @param {import('estree').Node} node */
function unsafe(node) {
  if (node.type === 'TemplateLiteral') {
    return node.expressions.some((e) => !(e.type === 'Identifier' && CONSTANT.test(e.name)));
  }
  if (node.type === 'BinaryExpression' && node.operator === '+') return true;
  if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression') {
    const property = node.callee.property;
    return property.type === 'Identifier' && (property.name === 'concat' || property.name === 'join' || property.name === 'replace');
  }
  return false;
}

/** @type {import('eslint').Rule.RuleModule} */
export const noSqlInterpolation = {
  meta: {
    type: 'problem',
    docs: { description: 'Only parameterised SQL queries' },
    schema: [],
    messages: {
      interpolated: 'Build SQL from fixed text only. Pass values as parameters ($1, $2, ...) (NFR-SEC-005).',
    },
  },
  create(context) {
    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== 'MemberExpression' || callee.property.type !== 'Identifier' || callee.property.name !== 'query') {
          return;
        }
        const first = node.arguments[0];
        if (!first) return;
        if (unsafe(first)) {
          context.report({ node: first, messageId: 'interpolated' });
          return;
        }
        if (first.type === 'ObjectExpression') {
          for (const prop of first.properties) {
            if (prop.type === 'Property' && prop.key.type === 'Identifier' && prop.key.name === 'text' && unsafe(prop.value)) {
              context.report({ node: prop.value, messageId: 'interpolated' });
            }
          }
        }
      },
    };
  },
};
