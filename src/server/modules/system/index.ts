import { defineModule } from '../../core/module.ts';

/** Core module: health check for deployment and the facts the frontend needs to start. */
export const systemModule = defineModule({
  name: 'system',
  core: true,
  routes(scope, ctx) {
    scope.get('/health', async () => ({ status: 'ok' }));
    scope.get('/info', async () => ({ version: ctx.app.version, modules: ctx.app.enabledModules }));
  },
});
