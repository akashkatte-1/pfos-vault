import fs from 'fs';
import path from 'path';
import express from 'express';
import { loadLocalEnv } from './env.js';
import { createApiApp } from './app.js';

loadLocalEnv();

const PORT = Number(process.env.PORT || 3001);
const app = createApiApp();

const distDir = path.join(process.cwd(), 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Kosh API server listening on http://localhost:${PORT}`);
});
