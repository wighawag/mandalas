#!/usr/bin/env bash
#
# End-to-end tests against a real local chain.
#
#   node -> deploy -> export deployments -> build web (localhost) -> playwright
#
# The wallet is injected by the tests themselves (web/e2e/fixtures/wallet.ts),
# so no browser extension is involved and the app keeps no test-only
# dependency.
set -euo pipefail

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"

# NONE OF THE DEV STACK'S OWN VALUES (the stem's rule): a shell may carry one
# set by hand, and a process value outranks every file in ldenv. So the run
# starts without localup's variables and without any name dev/ports.env
# declares, read from the file: its values then apply, and this script's own
# ports where it passes them. Nor ldenv's own: LDENV_CONTEXT and MODE (set
# when this runs under an ldenv or ldrun with a mode, they would give that mode
# to every ldenv below) and LDENV_EXTRA_FILES (set in a shell, it replaces the
# packages' extra files).
unset DEV_NODE STATE_DIR DEV_SESSION LDENV_CONTEXT MODE LDENV_EXTRA_FILES
while IFS='=' read -r name _; do
	case "$name" in
		'' | \#*) ;;
		*) unset "$name" ;;
	esac
done < "$ROOT_DIR/dev/ports.env"

RPC_PORT="${E2E_RPC_PORT:-8545}"
RPC_URL="http://127.0.0.1:${RPC_PORT}"
# EXPORTED, not just local: the node, the deploy and the app build follow these,
# and so must the test process (e2e/fixtures/wallet.ts reads E2E_RPC_URL, and it
# defaults to 8545). Without the export, E2E_RPC_PORT=<other> moves everything
# EXCEPT the tests, which then snapshot/revert and read from whatever owns 8545 -
# i.e. exactly the node the override was meant to step aside from.
export E2E_RPC_PORT="$RPC_PORT"
export E2E_RPC_URL="$RPC_URL"

# The deploy account must be funded on the node. A developer's
# contracts/.env.local may point MNEMONIC_localhost at their own (unfunded)
# mnemonic, so pin it here: exported shell env outranks every .env file in
# ldenv, and this keeps the run identical on every machine.
TEST_MNEMONIC="test test test test test test test test test test test junk"
export MNEMONIC_localhost="$TEST_MNEMONIC"
# The node funds the accounts it derives from MNEMONIC (see the `local` network
# in hardhat.config.ts), while the deploy signs with MNEMONIC_localhost. Pin
# BOTH to the same phrase, otherwise a machine with MNEMONIC set in
# contracts/.env.local funds one set of accounts and deploys from another, and
# the run dies with "Sender doesn't have enough funds".
export MNEMONIC="$TEST_MNEMONIC"
# Point the deploy/export at that chain, and build the app against it. Exported
# shell env outranks every .env file in ldenv, so this beats the 8545 baked into
# web/.env.localhost without editing it.
export ETH_NODE_URI_localhost="$RPC_URL"
export PUBLIC_NODE_URL="$RPC_URL"
# And the node a stale wallet nonce is checked against when the app has no RPC of
# its own: unused here, but never another project's node.
export PUBLIC_DEV_NODE_URL="$RPC_URL"

# NO BURNER WALLET in the e2e build, while `pnpm start` keeps it.
#
# web/.env.localhost sets PUBLIC_USE_BURNER_WALLET (and the addresses it may
# impersonate), as the template's does, so the dev stack offers the burner. These
# suites inject ONE wallet of their own (web/e2e/fixtures/wallet.ts); a burner
# announces itself as a second EIP-6963 provider, the wallet picker then offers
# both and the connect flow stalls on "Loading Connect" (mint.spec.ts times out).
# Pinned EMPTY here because exported shell env outranks every .env file in ldenv,
# an empty value included, the same precedence the overrides above rely on.
export PUBLIC_USE_BURNER_WALLET=
export PUBLIC_IMPERSONATE_ADDRESSES=

# THE DEV CHAIN ID, pinned, for the same reason: a developer's
# contracts/.env.local may say DEV_CHAIN_ID=fresh (a new chain id on every node
# start), and exported shell env outranks it. Empty means 31337, so a default
# run is deterministic. E2E_DEV_CHAIN_ID runs on another id instead
# (`pnpm test:e2e:dev-chain-id`), and playwright.config.ts then runs only the
# suite written for it (e2e/tests/dev-chain-id.e2e.ts). That run, and only that
# one, builds WITH the burner wallet: the suite sends through the burner, and
# the mint and burn suites, whose injected wallet must be the only one, do not
# run in it.
export E2E_DEV_CHAIN_ID="${E2E_DEV_CHAIN_ID:-}"
export DEV_CHAIN_ID="$E2E_DEV_CHAIN_ID"
if [ -n "$E2E_DEV_CHAIN_ID" ]; then
	export PUBLIC_USE_BURNER_WALLET="$RPC_URL"
	export PUBLIC_CHAIN_INFO_NODE_URL="$RPC_URL"
fi

STARTED_NODE=""
# The node's PROCESS GROUP, which is what cleanup kills. `pnpm contracts:node:local`
# is a chain of wrappers (pnpm -> pnpm -> ldenv -> hardhat), and killing the
# first of them left hardhat itself running on the port. The next run then
# found a node there and reused a chain full of this run's state.
STARTED_PGID=""

node_is_up() {
	curl -sf -m 2 -X POST "$RPC_URL" \
		-H 'content-type: application/json' \
		-d '{"jsonrpc":"2.0","method":"eth_chainId","params":[],"id":1}' >/dev/null 2>&1
}

cleanup() {
	# Only ever stop what this script started. Port 8545 may belong to a node
	# the developer is using for something else, and killing it would be rude.
	if [ -n "$STARTED_PGID" ]; then
		echo -e "\n${YELLOW}Stopping the hardhat node this run started (pgid $STARTED_PGID)${NC}"
		kill -- "-$STARTED_PGID" 2>/dev/null || true
		sleep 1
		kill -9 -- "-$STARTED_PGID" 2>/dev/null || true
	elif [ -n "$STARTED_NODE" ]; then
		echo -e "\n${YELLOW}Stopping the hardhat node this run started (pid $STARTED_NODE)${NC}"
		kill "$STARTED_NODE" 2>/dev/null || true
		sleep 1
		kill -9 "$STARTED_NODE" 2>/dev/null || true
	fi
}
trap cleanup EXIT

if node_is_up; then
	echo -e "${YELLOW}A node is already listening on ${RPC_URL}; reusing it.${NC}"
	echo -e "${YELLOW}It must be a dev chain with the standard test accounts funded.${NC}"
else
	echo -e "${GREEN}Starting hardhat node on ${RPC_URL}${NC}"
	# The port goes in as PORT_NODE, which node:local reads (@@PORT_NODE):
	# otherwise the node binds dev/ports.env's port while everything else
	# follows E2E_RPC_PORT. Not as an appended --port, which hardhat would get
	# twice.
	#
	# `setsid` puts the node in a group of its own, so cleanup can stop the whole
	# chain without the group ever containing this script.
	( cd "$ROOT_DIR" && PORT_NODE="$RPC_PORT" exec setsid pnpm contracts:node:local >/tmp/mandalas-e2e-node.log 2>&1 ) &
	STARTED_NODE=$!
	# Wait for a group that is NOT ours: until the child has run `setsid` it is
	# still in this script's group, and killing that would take the run down.
	OWN_PGID="$(ps -o pgid= -p $$ 2>/dev/null | tr -d ' ')"
	for _ in $(seq 1 25); do
		STARTED_PGID="$(ps -o pgid= -p "$STARTED_NODE" 2>/dev/null | tr -d ' ')"
		[ -n "$STARTED_PGID" ] && [ "$STARTED_PGID" != "$OWN_PGID" ] && break
		sleep 0.2
	done
	if [ -z "$STARTED_PGID" ] || [ "$STARTED_PGID" = "$OWN_PGID" ]; then
		STARTED_PGID=""
	fi
	for _ in $(seq 1 40); do
		node_is_up && break
		sleep 1
	done
	if ! node_is_up; then
		echo -e "${RED}Node failed to start. Log:${NC}"
		tail -30 /tmp/mandalas-e2e-node.log || true
		exit 1
	fi
	echo -e "${GREEN}Node is up${NC}"
fi

echo -e "\n${GREEN}Deploying contracts and exporting to the web app${NC}"
# Regenerates web/src/lib/deployments.ts (a generated, gitignored file) so the
# app talks to the freshly deployed contract. `pnpm build <mode>` regenerates
# it for that mode afterwards.
# `deploy` then `export`, the two PUBLIC scripts, rather than the internal
# `:deploy:dev+export`. That one is the dev-loop's composition: it takes its
# output path from whoever calls it (the zellij pane forwards `--ts`), so called
# from here with no arguments `rocketh-export` has no output file and fails.
# Upstream's e2e script does exactly this pair for the same reason.
#
# `--no-compile` because `deploy` otherwise recompiles with the production
# profile, which this run has already done.
( cd "$ROOT_DIR" && pnpm --filter ./contracts run deploy localhost --skip-prompts --no-compile )
( cd "$ROOT_DIR" && pnpm --filter ./contracts run export localhost --ts ../web/src/lib/deployments.ts )

echo -e "\n${GREEN}Building the web app for localhost${NC}"
( cd "$ROOT_DIR" && pnpm build localhost )

echo -e "\n${GREEN}Running Playwright${NC}"
cd "$WEB_DIR"
pnpm exec playwright test "$@"
