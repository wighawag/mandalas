<!--- -------------------------------------------- -->

# Mandalas

Mandalas are procedurally generated bitmaps recorded as NFTs on Ethereum. There are millions of millions of them (2^160)-1 to be exact — all unique.

Their eight-fold symmetry ensures that a single difference is actually repeated. As such they are also great for identity icons, improving upon the classic [blockies](https://github.com/ethereum/blockies). Their number is actually equal to the number of Ethereum addresses, and so each address has a unique representation in the form of a Mandala.

## Key Features

- **Procedurally Generated**: Each Mandala is algorithmically generated on-chain
- **Fully On-Chain**: Bitmap and metadata are fully generated on-chain — the 8x8 bitmap is embedded in an SVG wrapper for scaling. No backend required
- **Unique Identity Icons**: Eight-fold symmetry creates unique visual representations tied to Ethereum addresses
- **Mint/Burn Mechanism**: Mint at a rising price, burn to get back 95% of the current price
- **No External Dependencies**: Uses `tokenURI` standard — images are embedded directly in the contract

## Technical Stack

This is a monorepo using pnpm workspaces with three packages:

- **[`common-lib`](common-lib/)**: Shared TypeScript library for mandala generation
- **[`contracts`](contracts/)**: Solidity smart contracts (v0.7.1) for Ethereum
- **[`web`](web/)**: SvelteKit web application for minting and viewing mandalas

### Smart Contract

The smart contract implements:

- **Linear Pricing Curve**: Price increases with supply (`initialPrice + supply * linearCoefficient`)
- **95% Refund on Burn**: Users receive 95% of the current price when burning
- **Creator Royalty**: Configurable cut (default <20%) goes to the contract creator
- **On-Chain Bitmap Generation**: Token metadata includes an 8x8 bitmap that is generated entirely on-chain and wrapped in SVG for scaling

**Contract Address**: [0xDaCa87395f3b1Bbc46F3FA187e996E03a5dCc985](https://etherscan.io/address/0xDaCa87395f3b1Bbc46F3FA187e996E03a5dCc985)

## Developers

### Prerequisites

- [Node.js](https://nodejs.org/) (v24+)
- [pnpm](https://pnpm.io/) (v11+)

### Installation

```bash
# Install dependencies
pnpm install
```

Installing also generates `web/src/lib/deployments.ts` from the deployment records committed to this repo, so that `pnpm web:check` and the web unit tests work before you have deployed anything. A repo with no committed records gets it from a throwaway deploy instead, onto a chain that exists only for the length of the install (`contracts/scripts/deploy-ephemeral.ts`): the app type-checks against the real ABIs and deploy parameters, and its addresses are on no chain. That file is gitignored (it names a chain and its addresses, so it belongs to whoever deployed rather than to the repo), and deploying overwrites it: an export for your own chain always wins, and nothing regenerates it while it exists. See `scripts/ensure-deployments.mjs`.

### Development

```bash
# Start local development environment
pnpm start
```

`pnpm start` needs [Zellij](https://zellij.dev/); the app is then at <http://localhost:5173>, and `pnpm stop` closes the session. [`dev/README.md`](dev/README.md) says more about the dev stack: the ports and how to move them, several checkouts side by side with `pnpm localup start`, and what to do when a browser wallet signs with a stale nonce after the local chain restarted.

### Testing

```bash
# Run smart contract tests
pnpm contracts:test

```

`pnpm verify` is what a green tree means (the web app's type check and unit tests, the contracts' types and tests). In a fresh clone, run `pnpm exec offshoot tree fetch-stems` once before it: one of its tests compares this repository with the template it grows from ([jolly-roger](https://github.com/wighawag/jolly-roger)), and fails until that has been fetched. [`TEMPLATE-TREE-NODE.md`](https://github.com/wighawag/template-svelte/blob/main/TEMPLATE-TREE-NODE.md) says how this repository takes an update from the template, and [`TEMPLATE-TREE.md`](TEMPLATE-TREE.md) what it inherits.

### Building

```bash
# Build contracts and web for production
pnpm build

# Serve the production build
pnpm serve
```

## Project Structure

```
mandalas/
├── common-lib/           # Shared library for mandala generation
├── contracts/            # Ethereum smart contracts
│   ├── src/
│   │   └── MandalaToken.sol  # Main NFT contract
│   ├── test/             # Contract tests
│   └── deployments/      # Contract deployment data
├── web/                  # SvelteKit web application
```

## Inspiration

This project was inspired by [Neolastics](https://neolastics.com/) by Simon de la Rouviere, which implements a similar mint/burn mechanism.

## License

See [LICENSE](LICENSE) for details.

---

Created by [Ronan Sandford](https://ronan.eth.limo) ([wighawag](https://twitter.com/wighawag)) as part of the [NFT Hack](https://nft.ethglobal.co/).
