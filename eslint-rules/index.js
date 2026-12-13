import { moduleBoundaries } from './module-boundaries.js';
import { noSqlInterpolation } from './no-sql-interpolation.js';

export default {
  meta: { name: 'olympic-reading' },
  rules: { 'module-boundaries': moduleBoundaries, 'no-sql-interpolation': noSqlInterpolation },
};
