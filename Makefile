.PHONY: build frontend wasm test test-backend test-frontend lint check clean

# Full build: compile the Vue frontend, then embed it and compile the wasm.
build: frontend wasm

frontend:
	cd frontend && npm ci && npm run build

wasm:
	npm ci
	npm run build

# Lint / type-check both halves without emitting artifacts.
lint: check
check:
	npm run check

test: test-backend test-frontend

test-backend:
	npm run test

test-frontend:
	cd frontend && npm test

clean:
	rm -f minecraft-modrinth.wasm minecraft-modrinth.wasm.asc
	rm -rf build frontend/dist
