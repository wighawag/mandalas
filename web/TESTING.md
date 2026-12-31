# Testing Guide

This document describes how to run and write tests for the web application.

## Test Types

### Unit Tests (Vitest)

Unit tests run in isolation and test individual functions, stores, and components.

- **Location**: `test/` directory
- **Pattern**: `**/*.{test,spec}.{js,ts}` (server-side), `**/*.svelte.{test,spec}.{js,ts}` (browser)
- **Framework**: [Vitest](https://vitest.dev/) with [@vitest/browser-playwright](https://vitest.dev/guide/browser/) for component tests

### E2E Tests (Playwright)

End-to-end tests run against the full application with a real Ethereum node.

- **Location**: `e2e/tests/` directory
- **Pattern**: `**/*.spec.ts` and `**/*.e2e.ts` (this repo's own suites use either; the ones inherited from the template are `*.e2e.ts`)
- **Framework**: [Playwright](https://playwright.dev/)

## Running Tests

### Quick Commands

```bash
# Run all tests (unit + e2e)
pnpm test

# Run only unit tests
pnpm test:unit

# Run only e2e tests
pnpm test:e2e

# Run the suite of a build that gives players an account (PUBLIC_AUTO_ACCOUNT)
pnpm test:e2e:auto-account

# Run e2e tests with UI
pnpm test:e2e:ui

# Run e2e tests in debug mode
pnpm test:e2e:debug

# Run e2e tests in headed mode (visible browser)
pnpm test:e2e:headed
```

### On a fresh dev chain id

```bash
pnpm test:e2e:dev-chain-id
```

This runs on an in-range dev chain id (`313370000000001`) instead of 31337: the node starts on that id, the app is built WITH the burner wallet, and only `e2e/tests/dev-chain-id.e2e.ts` runs, sending through the burner over EIP-6963. The default run leaves that suite out.

This repo has no real-wallet run: the template's MetaMask suite (`test:e2e:wallets`) is not carried, since this repo's e2e script and Playwright config are its own.

### Unit Tests in Watch Mode

During development, you can run tests in watch mode:

```bash
pnpm test:unit:watch
```

This will re-run tests when files change.

### Why `test:unit` is two commands

`pnpm test:unit` runs the `server` project and then the `client` project, rather
than letting vitest start both at once. The `client` project drives a real
headless chromium through playwright and the `server` project fans a large
module graph across worker processes, and they compete badly for the machine.

Splitting them is faster even when you have the machine to yourself (25s rather
than 43s here), and it is the difference between finishing and hanging when you
do not: three of these repos running the projects together never completed,
while the same three with them split finish in under two minutes. The reasoning
and the measurements are in `vite.config.ts`.

Watch mode keeps the single-process behaviour on purpose, because that is one
developer on one machine.

## E2E Test Architecture

### What `pnpm test:e2e` does

`scripts/run-e2e-tests.sh` (this repo's own) runs in the checkout itself:

1. **Node**: if a node already answers on `E2E_RPC_PORT` (default 8545), it is reused (it must be a dev chain with the standard test accounts funded); otherwise `pnpm contracts:node:local` starts in a process group of its own
2. **Contract Deployment**: MandalaToken is deployed to `localhost` from the artifacts already compiled (`--no-compile`)
3. **Export Deployments**: its address and ABI are exported to `web/src/lib/deployments.ts`
4. **Build Web App**: the app is built for `localhost` with NO burner wallet (`PUBLIC_USE_BURNER_WALLET` emptied for the run, while `pnpm start` keeps it): the suites inject one wallet of their own
5. **Playwright**: the suites run, one worker, since they share the chain
6. **Cleanup**: only a node this run started is stopped (its whole process group); a reused one is left alone

Because it runs in the checkout, it writes the same files a running `pnpm start` session uses (`contracts/deployments/localhost`, `web/src/lib/deployments.ts`, `web/build`): do not run both at once.

### Test Fixtures

This repo's own suites (the mint and burn flows, `*.spec.ts`, and `wallet-page.e2e.ts`) are plain Playwright over three fixtures:

- `e2e/fixtures/wallet.ts`: `installWallet(page)` injects one EIP-1193 wallet (announced over EIP-6963) that signs with a funded test account on the node; `chooseWallet(page)` picks it; `walletCalls(page)` and `setRejectTransaction(page, true)` observe and steer it
- `e2e/fixtures/chain.ts`: `useChainSnapshot()` snapshots the chain before each test and reverts after it, so every test starts from the same freshly deployed chain
- `e2e/fixtures/contract.ts`: reads of the deployed MandalaToken (`totalSupply`)

```typescript
import {expect, test} from '@playwright/test';
import {chooseWallet, installWallet} from '../fixtures/wallet';
import {totalSupply} from '../fixtures/contract';
import {useChainSnapshot} from '../fixtures/chain';

useChainSnapshot();

test('mint', async ({page}) => {
	await installWallet(page);
	await page.goto('/');
	// ... start the mint, then:
	await chooseWallet(page);
	// ... and assert on the chain:
	expect(await totalSupply()).toBeGreaterThan(0n);
});
```

Most suites inherited from the template (`*.e2e.ts`) are plain Playwright too (`overlays.e2e.ts` over `e2e/fixtures/wallet.ts`); `account-panel.e2e.ts` and `wallet-unresponsive.e2e.ts` keep the template's `e2e/fixtures/test.ts`.

## Writing Tests

### Unit Test Example

```typescript
// test/lib/mymodule.test.ts
import {describe, it, expect, vi} from 'vitest';
import {myFunction} from '#lib/mymodule.js';

describe('myFunction', () => {
	it('should do something', () => {
		expect(myFunction()).toBe(true);
	});
});
```

### Component Test Example

Component tests run in a real browser (the `client` project). Name them
`*.svelte.test.ts` so Vitest routes them to the browser project. Prefer
components with deterministic, prop-driven rendering (display components);
leave wallet-connect / tx-submission / funds-modal flows to E2E.

```typescript
// test/lib/core/ui/ethereum/Address.svelte.test.ts
import {describe, it, expect} from 'vitest';
import {render} from 'vitest-browser-svelte';

// The public environment needs no stub: the `client` project resolves
// `$app/env/public` to `test/lib/kit/env-public.ts`, the values a dev build
// reads from the same `.env` files (see vite.config.ts).
// What the app root provides (the route, ENS, the block explorer) is a
// capability: a test renders the component without it, or under a wrapper
// that provides it (see `WithBlockExplorer.svelte` beside this test).

import Address from '#lib/core/ui/ethereum/Address.svelte';

describe('Address.svelte', () => {
	it('truncates the address by default', async () => {
		const screen = render(Address, {
			value: '0x1234567890abcdef1234567890abcdef12345678',
		});
		await expect.element(screen.getByText('0x1234...5678')).toBeInTheDocument();
	});
});
```

### E2E Test Example

```typescript
// e2e/tests/mypage.spec.ts
import {expect, test} from '@playwright/test';
import {installWallet} from '../fixtures/wallet';
import {useChainSnapshot} from '../fixtures/chain';

useChainSnapshot();

test('should display title', async ({page}) => {
	await page.goto('/mypage');
	await expect(page.getByRole('heading')).toContainText('My Title');
});

test('should interact with wallet', async ({page}) => {
	await installWallet(page); // before page.goto
	await page.goto('/');
	// ...
});
```

### Best Practices

1. **Use semantic selectors**: Prefer `getByRole`, `getByText`, `getByPlaceholder` over CSS selectors
2. **Avoid arbitrary waits**: Use `waitFor` with conditions instead of `waitForTimeout`
3. **Test user flows**: E2E tests should mimic real user behavior
4. **Isolate tests**: Each test should be independent
5. **Generate unique data**: Use timestamps for unique test data

## Test Configuration

### Playwright Config

See `playwright.config.ts` for full configuration including:

- Test directory and patterns
- Browser settings (Chromium by default)
- Timeouts (120s for tests, 15s for assertions, 30s for an action)
- Retry configuration
- Report generation

### Vitest Config

See `vite.config.ts` for test configuration including:

- Browser vs server test projects
- Require assertions mode
- Include/exclude patterns

## CI/CD

Tests run automatically on GitHub Actions:

- **Push to main**: All tests run
- **Pull requests**: All tests run

The workflow includes:

1. **Unit Tests**: Fast, run in parallel
2. **E2E Tests**: Starts Hardhat node, deploys contracts, runs browser tests
3. **Contract Tests**: Solidity tests via Hardhat

### Artifacts

- The `web/playwright-report/` folder is uploaded for all runs, though CI runs Playwright with the `list` reporter, which writes no HTML report there
- `web/test-results/` (traces, videos) is uploaded on failure for debugging

## Troubleshooting

### E2E tests failing to start node

If the Hardhat node fails to start:

1. Check what is on the port: `lsof -i :8545`. It may be a chain you (or another
   project) are using - the run reuses an existing node rather than taking it
   down, and neither should you.
2. Move the run instead: `E2E_RPC_PORT=21545 E2E_PORT=21473 pnpm test:e2e`.
3. Try running the node manually: `pnpm contracts:node:local`

### Tests timing out

Blockchain operations can be slow. If tests time out:

1. Increase timeout in `playwright.config.ts`
2. Check if the node is responding: `curl -X POST http://localhost:8545`
3. Check logs in CI artifacts

### Wallet connection failing

If wallet connection fails in tests:

1. Ensure the app is built for localhost: `pnpm build localhost`
2. Check that the test calls `installWallet(page)` before `page.goto`, so the wallet is announced before the app looks for one
3. A reused node must have hardhat account #0 of the standard test mnemonic funded (the injected wallet signs with it)

### Reads returning `0x`

The app is holding a contract address that has no code on the chain it is talking to, typically a reused node that is not the chain the run deployed to. Compare:

1. The address in `web/src/lib/deployments.ts` (what the build shipped).
2. The address in `contracts/deployments/localhost/MandalaToken.json` (what the deploy recorded).
3. `eth_getCode` for it on `E2E_RPC_URL` (what the chain has).
