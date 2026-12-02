// Plain Playwright, not the template's `fixtures/test`: its `connectedPage`
// connects through the template's /demo page, which this app does not have.
import {randomBytes} from 'node:crypto';
import {test, expect, type Page} from '@playwright/test';
import {fundAddressViaHardhat} from '../fixtures/test';

/**
 * A DEV CHAIN ON A FRESH CHAIN ID, end to end (F32's opt-in,
 * `DEV_CHAIN_ID=fresh`): nothing in the stack may assume 31337.
 *
 * Runs only as its own project, when the run sets `E2E_DEV_CHAIN_ID` (see
 * playwright.config.ts and `pnpm test:e2e:dev-chain-id`): the script then starts
 * its node on that id, deploys, exports and builds against it, and builds WITH
 * the burner wallet (scripts/run-e2e-tests.sh), which the default run leaves
 * out. The default run pins `DEV_CHAIN_ID` empty (31337) and never sees this
 * file.
 *
 * The template's suite connects the app through its /demo page. This one asks
 * the burner itself (over EIP-6963, as the app does) and the app's context
 * (`globalThis.context`), so it needs no page of the app's.
 */

const CHAIN_ID = Number(process.env.E2E_DEV_CHAIN_ID);
const FAUCET_URL = process.env.E2E_FAUCET_URL;
const BURNER_RDNS = 'app.etherplay.burner-wallet';

type Facts = {
	exportedChainId: number;
	walletChainId: number;
	walletFacingUrls: readonly string[];
	account: `0x${string}`;
};

async function readFacts(page: Page): Promise<Facts> {
	await page.goto('/');
	await page.waitForFunction(() => !!(globalThis as any).context, undefined, {
		timeout: 30_000,
	});
	return page.evaluate(async (rdns) => {
		const context = (globalThis as any).context;
		let deployments: {chain: {id: number}} | undefined;
		context.deployments.subscribe(
			(v: typeof deployments) => (deployments = v),
		)();
		const announced: {info: {rdns: string}; provider: any}[] = [];
		const listener = (e: Event) => announced.push((e as CustomEvent).detail);
		window.addEventListener('eip6963:announceProvider', listener);
		window.dispatchEvent(new Event('eip6963:requestProvider'));
		await new Promise((r) => setTimeout(r, 500));
		window.removeEventListener('eip6963:announceProvider', listener);
		const burner = announced.find((p) => p.info.rdns === rdns);
		if (!burner) throw new Error('no burner wallet announced');
		const [account] = await burner.provider.request({
			method: 'eth_requestAccounts',
		});
		(globalThis as any).__burner = burner.provider;
		return {
			exportedChainId: deployments!.chain.id,
			walletChainId: Number(
				await burner.provider.request({method: 'eth_chainId'}),
			),
			walletFacingUrls: context.publicClient.chain.rpcUrls.default.http,
			account,
		};
	}, BURNER_RDNS);
}

test.describe('a dev chain on a fresh chain id', () => {
	test.beforeAll(() => {
		if (!Number.isSafeInteger(CHAIN_ID) || CHAIN_ID === 31337) {
			throw new Error(
				`E2E_DEV_CHAIN_ID must be a fresh dev chain id, got ${process.env.E2E_DEV_CHAIN_ID}`,
			);
		}
	});

	test('the app, its wallet and the wallet-facing URL are on the id, and a send mines', async ({
		page,
	}) => {
		const facts = await readFacts(page);

		expect(facts.exportedChainId).toBe(CHAIN_ID);
		expect(facts.walletChainId).toBe(CHAIN_ID);
		// One RPC URL per id, so MetaMask can add each fresh id as its own network.
		for (const url of facts.walletFacingUrls) {
			expect(new URL(url).searchParams.get('chainId')).toBe(String(CHAIN_ID));
		}
		await fundAddressViaHardhat(facts.account, '1');

		const status = await page.evaluate(async (from) => {
			const context = (globalThis as any).context;
			const hash = await (globalThis as any).__burner.request({
				method: 'eth_sendTransaction',
				params: [{from, to: from, value: '0x1'}],
			});
			const r = await context.publicClient.waitForTransactionReceipt({hash});
			return r.status as string;
		}, facts.account);
		expect(status).toBe('success');
	});

	test('the faucet pays on the id', async ({page}) => {
		test.skip(!FAUCET_URL, 'this e2e runs no faucet (no E2E_FAUCET_URL)');
		await readFacts(page);
		// A fresh, empty address: the faucet pays only accounts that hold nothing.
		const account = `0x${randomBytes(20).toString('hex')}`;
		const response = await fetch(new URL('/api/claim', FAUCET_URL), {
			method: 'POST',
			headers: {'Content-Type': 'application/json'},
			body: JSON.stringify({
				token: 'direct-api-call',
				chainId: String(CHAIN_ID),
				address: account,
			}),
		});
		const body = await response.json();
		expect(response.ok, JSON.stringify(body)).toBe(true);
		const status = await page.evaluate(async (hash) => {
			const context = (globalThis as any).context;
			const r = await context.publicClient.waitForTransactionReceipt({hash});
			return r.status as string;
		}, body.txHash as `0x${string}`);
		expect(status).toBe('success');
	});
});
