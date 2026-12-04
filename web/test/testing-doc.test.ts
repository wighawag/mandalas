import {existsSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, it, expect} from 'vitest';

/**
 * `web/TESTING.md` describes only what this repo has.
 *
 * It came from jolly-roger `main`, whose copy documents runs this repo omits
 * (the real-wallet run, `pnpm test:e2e:wallets` over `e2e/wallets/`), so a
 * cascade that brings such a run back into the guide shows up here: every
 * `pnpm <script>` it names (also as `pnpm run <script>`) is a script of
 * `web/package.json` or of the root's (the guide names a few run from the
 * root, such as `pnpm start`), and every `e2e/`, `test/` or `scripts/` path it
 * names (also with a `web/` prefix) exists, under `web/` or at the root. pnpm's
 * own commands (`i`, `exec`, ...) and globs are not scripts or paths, so they
 * are skipped.
 */
const WEB = fileURLToPath(new URL('../', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

const guide = readFileSync(`${WEB}TESTING.md`, 'utf8');
const scriptsOf = (dir: string): string[] =>
	Object.keys(
		JSON.parse(readFileSync(`${dir}package.json`, 'utf8')).scripts ?? {},
	);
const PNPM_OWN = ['i', 'install', 'exec', 'dlx', 'add', 'remove', 'update'];

describe('web/TESTING.md', () => {
	it('names only scripts this repo has', () => {
		const known = new Set([...scriptsOf(WEB), ...scriptsOf(ROOT), ...PNPM_OWN]);
		const named = [
			...guide.matchAll(/\bpnpm (?:run )?([a-z][a-z0-9:-]*)/g),
		].map((m) => m[1]);
		expect(named.length).toBeGreaterThan(0);
		expect(named.filter((name) => !known.has(name))).toEqual([]);
	});

	it('names only paths this repo has', () => {
		const named = [
			...guide.matchAll(
				/`(?:web\/)?((?:e2e|test|scripts)\/[A-Za-z0-9./_*-]*)`/g,
			),
		]
			.map((m) => m[1])
			.filter((path) => !path.includes('*'));
		expect(named.length).toBeGreaterThan(0);
		expect(
			named.filter(
				(path) => !existsSync(`${WEB}${path}`) && !existsSync(`${ROOT}${path}`),
			),
		).toEqual([]);
	});
});
