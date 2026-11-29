import {expect, test, type Page} from '@playwright/test';
import {chooseWallet, installWallet, TEST_ACCOUNT} from '../fixtures/wallet';
import {balanceOf} from '../fixtures/contract';
import {useChainSnapshot} from '../fixtures/chain';

/**
 * The `/wallet` page, which renders one polling store per address
 * (`$derived(nftsOf(address))`) and reads both its value and its status.
 *
 * THE BUG THESE PIN (QA F33, F34). When the address changed (undefined, then
 * the one in the hash, or the account that just connected) the page left the
 * previous store from inside its render, that store's stop() reset its status
 * synchronously while the page still read it, and Svelte 5 threw
 * `state_unsafe_mutation`. The page then stopped updating for good:
 * `/wallet/#<address>` sat on "loading" with the tokens never shown (F33), and
 * connecting on `/wallet/` left the "Waiting for Wallet Connection..." modal
 * frozen on screen with a "Stop waiting" that rendered nothing (F34). Fixed in
 * jolly-roger's polling store (no emission from inside start/stop).
 */

useChainSnapshot();

function trackPageErrors(page: Page) {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(String(e)));
	return errors;
}

/** Mint one Mandala to the test account through the UI, as mint.spec.ts does. */
async function mintOne(page: Page) {
	const before = await balanceOf();
	await page.goto('/');
	await page.waitForSelector('img[alt]', {timeout: 60_000});
	await page
		.getByRole('button', {name: /Mint It/})
		.first()
		.click();
	await chooseWallet(page);
	const confirm = page.getByRole('button', {name: 'Confirm'});
	await expect(confirm).toBeVisible({timeout: 20_000});
	await confirm.click();
	await expect.poll(() => balanceOf(), {timeout: 60_000}).toBe(before + 1n);
}

test('/wallet/#<address> shows that address tokens', async ({
	page,
	browser,
}) => {
	await installWallet(page);
	await mintOne(page);

	// A visitor with no wallet at all, opening the address from a link: the
	// page reads the hash on mount, which swaps the store it renders.
	const context = await browser.newContext();
	const viewer = await context.newPage();
	const errors = trackPageErrors(viewer);
	try {
		await viewer.goto(`/wallet/#${TEST_ACCOUNT.address}`);
		await expect(
			viewer.getByText('Here are the Mandalas for wallet'),
		).toBeVisible({timeout: 30_000});
		await expect(viewer.locator('ul img[alt]').first()).toBeVisible({
			timeout: 30_000,
		});
		await expect(viewer.getByText('Loading Your Tokens...')).toHaveCount(0);
		await expect(viewer.getByText('Tokens not loaded')).toHaveCount(0);
		expect(errors).toEqual([]);
	} finally {
		await context.close();
	}
});

test('connecting on /wallet/ completes and the waiting modal closes', async ({
	page,
}) => {
	const errors = trackPageErrors(page);
	// The wallet has already granted the site (`eth_accounts` answers), as
	// MetaMask did in F34: connect resolves at once, and the connected account
	// becomes the address the page shows.
	await installWallet(page);
	await page.goto('/wallet/');
	await expect(
		page.getByText('Connect your wallet to see your Mandalas'),
	).toBeVisible({timeout: 30_000});

	await page.getByRole('button', {name: 'Connect'}).first().click();
	await chooseWallet(page);

	await expect(page).toHaveURL(
		new RegExp(`/wallet/#${TEST_ACCOUNT.address}`, 'i'),
		{timeout: 30_000},
	);
	await expect(
		page
			.getByText(/Here are your Mandalas|You do not have any Mandala yet/)
			.first(),
	).toBeVisible({timeout: 30_000});
	await expect(page.getByText('Waiting for Wallet Connection...')).toHaveCount(
		0,
		{timeout: 15_000},
	);
	await expect(page.getByText('Tokens not loaded')).toHaveCount(0);
	expect(errors).toEqual([]);
});
