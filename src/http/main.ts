import { loadEnv } from '../config/env.ts';
import { buildApp, createDeps } from './app.ts';

const env = loadEnv();
const app = buildApp(createDeps(env), { logger: { level: env.LOG_LEVEL } });

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.log.info({ signal }, 'encerrando');
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ port: env.PORT, host: env.HOST });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
