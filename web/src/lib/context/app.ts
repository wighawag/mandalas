import {
	createOnchainState,
	type OnchainStateStore,
} from '#lib/onchain/state.js';
import {notFoundYetMs} from '#lib/account/not-found-yet.js';
import {createViewState, type ViewStateStore} from '#lib/view/index.js';
import {
	createPurchaseFlow,
	type PurchaseFlowStore,
} from '#lib/ui/purchase/purchase-flow.js';
import {RandomTokenStore} from '#lib/stores/randomTokens.js';
import {createNFTOfStore, type NFTOfStore} from '#lib/stores/nftsof.js';
import type {Component} from 'svelte';
import type {ConnectionFlowViews} from '#lib/core/connection/connection-flow-state.js';
import type {TypedDeployments} from '#lib/deployments-store.js';
import type {CoreServices} from './core.js';

/**
 * THIS APP'S HALF OF THE CONTEXT. The part a fork replaces.
 *
 * `./core.ts` composes everything that is true of any app built on the
 * jolly-roger template: the connection, the executor, balances, transaction
 * observation, navigation and overlays. This file is Mandalas, and it is the
 * only one of the two that diverges from upstream on purpose.
 *
 * WHY THE SPLIT EXISTS, which is not tidiness. `core.ts` is merged down from
 * jolly-roger forever, so it wants to differ as little as possible; this file is
 * REPLACED, so it wants to be separable. Under the old single function, the
 * Mandalas domain block sat in the middle of an 800-line composition and its
 * three members were appended to the same object literal upstream appends to,
 * which is the canonical shape git cannot merge.
 *
 * EVERY MEMBER HERE REACHES THE CONTEXT THROUGH `...appContext`, so adding
 * another one never means editing the literal in `core.ts`.
 *
 * CORE BUILDS THIS, not the other way round, and the order is the reason.
 * `core.ts` calls the factory partway through its own construction, because this
 * half needs the connection, the executor and the balance stores, and core's
 * refresh wiring and RPC health then need this half's `onchainState`. Two passes
 * in one direction, rather than a cycle. See the injection point in `core.ts`,
 * which also explains why the balance stores are hoisted above it here.
 *
 * REACHED THROUGH THE `#app-specific` IMPORT, never by path (see the `imports` of web/package.json).
 * The framework imports `#app-specific`, so an app whose half lives elsewhere (a
 * game keeps it beside its own code) points the alias there and no framework
 * file is edited. What the alias must provide is what this module exports:
 * `createAppContext`, `AppMembers`, `operationScope`, `MAIN_PAGE`,
 * `APP_OVERLAYS` and `CONNECTION_FLOW_VIEWS`. Beside it, `#app-specific/e2e`
 * names the module the e2e suites read this app's pages from
 * (`web/e2e/routes.ts` here).
 *
 * IT MAY ALSO EXPORT `TOASTS`, where the toasts go and which operations raise
 * one (`./toasts.ts`): the bottom right, and all of them, when absent, as here;
 * and, for a build that gives its players an account (`PUBLIC_AUTO_ACCOUNT`),
 * `AUTO_ACCOUNT` (`./auto-account.ts`) and `DEVICE_LINK` (`./device-link.ts`).
 */
export function createAppContext(core: CoreServices): AppMembers {
	const {
		connection,
		publicClient,
		deployments,
		account,
		accountData,
		accountExecutor,
		accountBalance,
		balanceCheck,
		errorDetails,
		chainFetchGate,
	} = core;

	// The bonding-curve parameters are fixed at deployment time and shared by the
	// onchain read (which derives the confirmed price) and the view (which
	// re-derives it for optimistic pending mints), so resolve them once here.
	const {initialPrice, linearCoefficient} =
		deployments.get().contracts.MandalaToken.linkedData;
	const config = {
		batchSize: core.appConfig.batchSize,
		initialPrice: BigInt(initialPrice),
		linearCoefficient: BigInt(linearCoefficient),
	};

	const onchainState = createOnchainState({
		publicClient,
		deployments: deployments.get(),
		config,
		fetchGate: chainFetchGate,
	});

	const viewState = createViewState({
		onchainState,
		operations: accountData.watchField('operations'),
		config: {
			...config,
			notFoundYetMs: notFoundYetMs(deployments.get().chain),
		},
	});

	// The browse grid generates candidate Mandalas locally (each id is a keypair)
	// and remembers which ones this browser already sent a mint for.
	const randomTokens = new RandomTokenStore(deployments.get());

	// One store per owner, cached so several components asking for the same
	// owner's tokens share a single set of chain reads. An undefined owner means
	// "the connected account", which is the `account` store itself: the poller
	// then rescopes (and refetches) when the user switches account.
	const nftsOfCache: {[owner: string]: NFTOfStore} = {};
	const nftsOf = (owner?: string): NFTOfStore =>
		(nftsOfCache[owner || ''] ??= createNFTOfStore({
			publicClient,
			deployments: deployments.get(),
			owner: owner ?? account,
		}));

	const purchaseFlow = createPurchaseFlow({
		connection,
		accountExecutor,
		accountBalance,
		deployments,
		balanceCheck,
		onchainState,
		errorDetails,
		// Mark the Mandala as claimed so the grid greys it out and stops offering
		// it. Persisted per chain+contract, so it survives a reload while the mint
		// is still pending.
		onMinted: (id, hash) => randomTokens.record(id, hash, 0),
	});

	// `config` is not returned: it is this half's own construction detail, and
	// core neither uses it nor puts it in the context.
	return {onchainState, viewState, randomTokens, nftsOf, purchaseFlow};
}

/**
 * THE APP'S MAIN PAGE, named once for the inherited chrome that links to it:
 * the navbar's link (`name`) and the home page's button (`homeLink`), both to
 * `route`. Here it is the page of one mandala; this app's navbar and home
 * page are its own and link to it from a mandala's card, so there is no
 * `homeLink`. A descendant renames or moves its main page HERE, in its own
 * `#app-specific` module, and edits no shared file. The e2e suites name the
 * same page in `MAIN_PAGE` of the module `#app-specific/e2e` names
 * (`web/e2e/routes.ts` here); a descendant sets both.
 */
export const MAIN_PAGE = {
	name: 'Mandala',
	route: '/mandala/',
} as const;

/**
 * THE APP'S OWN APP-WIDE COMPONENTS, mounted once for the whole session by
 * `./AcrossPages.svelte`, before its modals (so below them): a theme, a page
 * tag, a development panel, a trace started under `?debug`. Each takes no
 * props and reads what it needs from the app context. A descendant lists its
 * own HERE, in its own `#app-specific` module, and edits no shared file.
 * Mandalas has none.
 */
export const APP_OVERLAYS: Component[] = [];

/**
 * THE APP'S OWN VIEWS FOR THE CONNECTION FLOW, by modal: handed to the flow of
 * the app's connection by `./AcrossPages.svelte` (`views`, whose contract is
 * the prop's comment in `#lib/core/connection/ConnectionFlow.svelte`). A modal
 * with no view is core's; a second connection's flow (a payment rail) is
 * always core's. Mandalas has none, so every modal is core's.
 */
export const CONNECTION_FLOW_VIEWS: ConnectionFlowViews = {};

/**
 * What this app adds to the app context. `Context` (see `./types.ts`) is the
 * framework's members plus these, read through `#app-specific`, so the framework
 * names no type of this app's.
 *
 * Core reads `onchainState` for refreshes and RPC health, and states what it
 * needs of it as `AppContext`; a store that falls short is a compile error
 * where `./index.ts` hands this factory to core.
 */
export type AppMembers = {
	onchainState: OnchainStateStore;
	viewState: ViewStateStore;
	/** Locally-generated candidate Mandalas for the browse grid. */
	randomTokens: RandomTokenStore;
	/** Mandalas owned by an address (undefined = the connected account). */
	nftsOf: (owner?: string) => NFTOfStore;
	/** The mint dialog's state machine (price quote -> confirm -> submit). */
	purchaseFlow: PurchaseFlowStore;
};

/**
 * The address that scopes local operation data: which of this app's contracts
 * a browser's operation records belong to.
 *
 * A FUNCTION OF THE TYPED DEPLOYMENTS, not a contract name, so naming a
 * contract the deployment does not have is a compile error here, in the app,
 * rather than a lookup in the framework that answers `undefined`.
 *
 * The contract should be one whose address is stable for the deployment's
 * lifetime (e.g. the main proxy), not its implementation, which changes on
 * every hot contract replacement.
 */
export function operationScope(deployments: TypedDeployments): `0x${string}` {
	return deployments.contracts.MandalaToken.address;
}
