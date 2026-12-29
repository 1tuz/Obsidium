import { readFileSync } from 'node:fs';
import { validateVersions } from './release-contract.mjs';

const { version } = JSON.parse(readFileSync('obsidium-app/package.json', 'utf8'));
const [major, minor] = version.split('.');
const number = `${major}.${minor.padStart(2, '0')}`;
validateVersions(process.cwd(), `v${number}`);
console.log(number);
