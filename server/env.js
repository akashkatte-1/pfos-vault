import fs from 'fs';
import path from 'path';

export function loadLocalEnv() {
  const candidates = ['.env.local', '.env'];
  for (const name of candidates) {
    const file = path.join(process.cwd(), name);
    if (!fs.existsSync(file)) continue;
    try {
      const content = fs.readFileSync(file, 'utf8');
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith('#')) continue;
        const eqIdx = line.indexOf('=');
        if (eqIdx <= 0) continue;
        const key = line.slice(0, eqIdx).trim();
        let val = line.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!(key in process.env) || process.env[key] === '') {
          process.env[key] = val;
        }
      }
    } catch (_) {}
  }
}
