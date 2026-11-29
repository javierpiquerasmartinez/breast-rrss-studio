import { buildServer } from './app.js';

const host = process.env.HOST ?? '0.0.0.0';
const port = Number(process.env.PORT ?? 3000);
const rootDir = process.env.STUDIO_ROOT ?? process.cwd();

async function main() {
  const server = await buildServer({ rootDir, logger: true });
  try {
    await server.listen({ host, port });
    server.log.info(`Breast RRSS Studio escuchando en http://${host}:${port}`);
  } catch (error) {
    server.log.error(error);
    process.exit(1);
  }
}

void main();
