import 'dotenv/config';
import path from 'node:path';
import { buildCloudServerFromEnv } from './cloud-env.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const staticDir = path.join(process.cwd(), 'dist', 'web');

const app = await buildCloudServerFromEnv({ logger: true, staticDir });
await app.listen({ port, host });
