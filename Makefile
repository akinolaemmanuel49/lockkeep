SHELL := /bin/bash
.DEFAULT_GOAL := help

BACKEND_DIR := lockkeep-backend
PERSONAL_API_PORT ?= 8000
ORG_API_PORT ?= 8001
PERSONAL_APP_PORT ?= 5173
ORG_APP_PORT ?= 5174
ADMIN_APP_PORT ?= 5175

# ─── Setup ────────────────────────────────────────────────────────────────

.PHONY: help env install install-node install-go

help: ## Show this help
	@echo "LockKeep commands:"
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z0-9_.-]+:.*?## / {printf "  \033[36m%-24s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)

env: ## Create lockkeep-backend/.env from the example if it does not exist
	@if [ ! -f $(BACKEND_DIR)/.env ]; then \
		cp $(BACKEND_DIR)/.env.example $(BACKEND_DIR)/.env; \
		echo "Created $(BACKEND_DIR)/.env — edit it before starting the services."; \
	else \
		echo "$(BACKEND_DIR)/.env already exists."; \
	fi

install: install-node install-go ## Install Node and Go dependencies

install-node: ## Install npm workspace dependencies
	npm install

install-go: ## Download Go module dependencies
	cd $(BACKEND_DIR) && go mod download

# ─── Start individual services ────────────────────────────────────────────

.PHONY: start-personal-api start-org-api start-personal start-org start-admin start-extension

start-personal-api: ## Start the personal vault API
	cd $(BACKEND_DIR) && PORT=$(PERSONAL_API_PORT) go run ./cmd/personal-api

start-org-api: ## Start the organizations API
	cd $(BACKEND_DIR) && PORT=$(ORG_API_PORT) go run ./cmd/org-api

start-personal: ## Start the personal vault web app
	npm run dev -w @lockkeep/personal -- --port $(PERSONAL_APP_PORT)

start-org: ## Start the organizations web app
	npm run dev -w @lockkeep/org -- --port $(ORG_APP_PORT)

start-admin: ## Start the platform admin web app
	npm run dev -w @lockkeep/admin -- --port $(ADMIN_APP_PORT)

start-extension: ## Start the browser extension dev build
	npm run dev -w @lockkeep/extension

# ─── Start groups ─────────────────────────────────────────────────────────

.PHONY: start-backend start-apps start start-all

start-backend: ## Start both APIs together
	@set -eu; \
	pids=""; \
	( cd $(BACKEND_DIR) && PORT=$(PERSONAL_API_PORT) go run ./cmd/personal-api ) & pids="$$pids $$!"; \
	( cd $(BACKEND_DIR) && PORT=$(ORG_API_PORT) go run ./cmd/org-api ) & pids="$$pids $$!"; \
	trap 'kill $$pids 2>/dev/null || true' INT TERM EXIT; \
	wait

start-apps: ## Start all web apps together
	@set -eu; \
	pids=""; \
	( npm run dev -w @lockkeep/personal -- --port $(PERSONAL_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/org -- --port $(ORG_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/admin -- --port $(ADMIN_APP_PORT) ) & pids="$$pids $$!"; \
	trap 'kill $$pids 2>/dev/null || true' INT TERM EXIT; \
	wait

start: ## Start both APIs and all web apps
	@set -eu; \
	pids=""; \
	( cd $(BACKEND_DIR) && PORT=$(PERSONAL_API_PORT) go run ./cmd/personal-api ) & pids="$$pids $$!"; \
	( cd $(BACKEND_DIR) && PORT=$(ORG_API_PORT) go run ./cmd/org-api ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/personal -- --port $(PERSONAL_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/org -- --port $(ORG_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/admin -- --port $(ADMIN_APP_PORT) ) & pids="$$pids $$!"; \
	trap 'kill $$pids 2>/dev/null || true' INT TERM EXIT; \
	wait

start-all: ## Start both APIs, all web apps, and the extension
	@set -eu; \
	pids=""; \
	( cd $(BACKEND_DIR) && PORT=$(PERSONAL_API_PORT) go run ./cmd/personal-api ) & pids="$$pids $$!"; \
	( cd $(BACKEND_DIR) && PORT=$(ORG_API_PORT) go run ./cmd/org-api ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/personal -- --port $(PERSONAL_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/org -- --port $(ORG_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/admin -- --port $(ADMIN_APP_PORT) ) & pids="$$pids $$!"; \
	( npm run dev -w @lockkeep/extension ) & pids="$$pids $$!"; \
	trap 'kill $$pids 2>/dev/null || true' INT TERM EXIT; \
	wait

# ─── Tests ────────────────────────────────────────────────────────────────

.PHONY: test test-backend test-personal-api test-org-api test-admin-api \
	test-auth test-domain test-seal test-apps test-core test-personal test-org test-admin test-extension

test: test-backend test-apps ## Run every backend and frontend check

test-backend: ## Run all Go tests with race detector
	cd $(BACKEND_DIR) && go test -race ./...

test-personal-api: ## Run tests for the personal API packages
	cd $(BACKEND_DIR) && go test ./internal/personal/...

test-org-api: ## Run tests for the organizations API packages
	cd $(BACKEND_DIR) && go test ./internal/org/...

test-admin-api: ## Run tests for the admin handler package
	cd $(BACKEND_DIR) && go test ./internal/admin/...

test-auth: ## Run JWT authentication tests
	cd $(BACKEND_DIR) && go test ./internal/auth

test-domain: ## Run domain model tests
	cd $(BACKEND_DIR) && go test ./internal/domain

test-seal: ## Run secret sealing tests
	cd $(BACKEND_DIR) && go test ./internal/seal

test-apps: ## Type-check all npm workspaces and run unit tests
	npm run typecheck && npm test

test-core: ## Run @lockkeep/core unit tests
	npm test

test-personal: ## Type-check the personal web app
	npm run typecheck -w @lockkeep/personal

test-org: ## Type-check the organizations web app
	npm run typecheck -w @lockkeep/org

test-admin: ## Type-check the admin web app
	npm run typecheck -w @lockkeep/admin

test-extension: ## Type-check the extension
	npm run typecheck -w @lockkeep/extension

# ─── Build and quality ────────────────────────────────────────────────────

.PHONY: build build-backend build-personal-api build-org-api build-ci-cli \
	build-apps build-personal build-org build-admin build-extension \
	fmt fmt-check vet check

build: build-backend build-apps ## Build every service and app

build-backend: ## Compile all Go packages
	cd $(BACKEND_DIR) && go build ./...

build-personal-api: ## Build the personal API binary
	cd $(BACKEND_DIR) && go build -o personal-api ./cmd/personal-api

build-org-api: ## Build the organizations API binary
	cd $(BACKEND_DIR) && go build -o org-api ./cmd/org-api

build-ci-cli: ## Build the lockkeep-ci CLI binary
	cd $(BACKEND_DIR) && go build -o lockkeep-ci ./cmd/lockkeep-ci

build-apps: ## Build all npm workspaces
	npm run build --workspaces --if-present

build-personal: ## Build the personal web app
	npm run build:personal

build-org: ## Build the organizations web app
	npm run build:org

build-admin: ## Build the platform admin web app
	npm run build:admin

build-extension: ## Build the browser extension
	npm run build:extension

fmt: ## Format Go sources
	cd $(BACKEND_DIR) && gofmt -w ./cmd ./internal

fmt-check: ## Fail if Go sources are not formatted
	@cd $(BACKEND_DIR) && \
	unformatted="$$(gofmt -l ./cmd ./internal)"; \
	if [ -n "$$unformatted" ]; then \
		echo "Unformatted Go files:"; echo "$$unformatted"; \
		echo "Run 'make fmt' to fix them."; \
		exit 1; \
	fi

vet: ## Run go vet
	cd $(BACKEND_DIR) && go vet ./...

check: fmt-check vet test ## Format check, vet, and all tests

# ─── Docker ───────────────────────────────────────────────────────────────

.PHONY: docker-build-personal docker-build-org docker-build-backend \
	docker-up docker-down docker-logs

docker-build-personal: ## Build the personal API image
	docker build -f $(BACKEND_DIR)/Dockerfile \
		--build-arg SERVICE=personal-api \
		-t lockkeep/personal-api $(BACKEND_DIR)

docker-build-org: ## Build the organizations API image
	docker build -f $(BACKEND_DIR)/Dockerfile \
		--build-arg SERVICE=org-api \
		-t lockkeep/org-api $(BACKEND_DIR)

docker-build-backend: docker-build-personal docker-build-org ## Build both API images

docker-up: ## Start the APIs with Docker Compose
	docker compose -f infra/docker-compose.yml up -d

docker-down: ## Stop the Docker Compose services
	docker compose -f infra/docker-compose.yml down

docker-logs: ## Follow Docker Compose logs
	docker compose -f infra/docker-compose.yml logs -f

# ─── Cleanup ──────────────────────────────────────────────────────────────

.PHONY: clean clean-backend clean-apps clean-all

clean: clean-backend clean-apps ## Remove build artifacts

clean-backend: ## Remove Go build artifacts
	cd $(BACKEND_DIR) && go clean ./... && rm -f personal-api org-api lockkeep-ci

clean-apps: ## Remove frontend build artifacts
	rm -rf apps/personal/dist apps/org/dist apps/admin/dist \
		apps/personal-extension/.output apps/personal-extension/.wxt

clean-all: clean ## Remove build artifacts and node_modules
	rm -rf node_modules
