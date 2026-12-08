import { fileURLToPath } from 'node:url';
import express from 'express';

const app = express();
const port = Number(process.env.FRONTEND_PORT ?? 8080);
const backendUrl = process.env.MEMORY_BACKEND_URL;
const backendPort = Number(process.env.PORT ?? 3000);
const web = fileURLToPath(new URL('../web/', import.meta.url));

app.get('/connection.json', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ backendUrl, backendPort });
});
app.use(express.static(web));
app.listen(port, '0.0.0.0', () => {
  console.log(`MemoryChain frontend listening on port ${port}`);
});
