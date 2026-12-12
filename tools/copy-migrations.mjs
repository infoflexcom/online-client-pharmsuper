import { cpSync, rmSync } from 'node:fs';

// tsc copies imported resources, but not the versioned SQL scripts.
const target = new URL('../dist/server/migrations/', import.meta.url);
rmSync(target, { recursive: true, force: true });
cpSync(new URL('../server/migrations/', import.meta.url), target, { recursive: true });
