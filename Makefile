# Convenience wrappers over the package.json scripts (cross-platform source of truth).
# On Windows without `make`, run the pnpm scripts directly, e.g. `pnpm lint`.
.PHONY: setup dev lint format test typecheck

setup:
	pnpm install

dev:
	pnpm dev

lint:
	pnpm lint

format:
	pnpm format

typecheck:
	pnpm typecheck

test:
	pnpm test
