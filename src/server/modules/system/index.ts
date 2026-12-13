import { defineModule } from '../../core/module.ts';

/** Core module: health check for deployment and the facts the frontend needs to start. */
export const systemModule = defineModule({
  name: 'system',
  core: true,
  routes(scope, ctx) {
    // Used by the deploy command (T20): healthy only when the database answers.
    scope.get('/health', async (_request, reply) => {
      try {
        await ctx.db.query('SELECT 1');
        return { status: 'ok' };
      } catch {
        return reply.code(503).send({ status: 'unavailable' });
      }
    });
    scope.get('/info', async () => ({ version: ctx.app.version, modules: ctx.app.enabledModules }));
  },
});
