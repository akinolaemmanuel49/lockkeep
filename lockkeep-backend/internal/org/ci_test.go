package org

import (
	"strings"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
)

func TestPathPrefixMatching(t *testing.T) {
	if !matchPathPrefix("prod/api", "") {
		t.Fatal("empty prefix should match all paths")
	}
	if !matchPathPrefix("prod", "prod") {
		t.Fatal("exact path should match prefix")
	}
	if !matchPathPrefix("prod/api", "prod") {
		t.Fatal("child path should match prefix")
	}
	if matchPathPrefix("production/api", "prod") {
		t.Fatal("prefix match must respect slash boundaries")
	}
	if !pathAllowed("prod/db", []string{"staging", "prod"}) {
		t.Fatal("path should be allowed when one prefix matches")
	}
	if pathAllowed("dev/db", []string{"staging", "prod"}) {
		t.Fatal("path should be rejected when no prefix matches")
	}
	if !pathAllowed("anything", nil) {
		t.Fatal("empty prefix list should allow all paths")
	}
}

func TestGenerateAndHashServiceToken(t *testing.T) {
	plain1, prefix1, hash1, err := generateServiceToken()
	if err != nil {
		t.Fatalf("generateServiceToken: %v", err)
	}
	plain2, _, hash2, err := generateServiceToken()
	if err != nil {
		t.Fatalf("generateServiceToken: %v", err)
	}
	if !strings.HasPrefix(plain1, serviceTokenPrefix) {
		t.Fatalf("expected prefix %s, got %s", serviceTokenPrefix, plain1)
	}
	if !strings.HasPrefix(plain1, prefix1) || len(prefix1) != len(serviceTokenPrefix)+8 {
		t.Fatalf("unexpected token prefix: %q", prefix1)
	}
	if plain1 == plain2 || hash1 == hash2 {
		t.Fatal("generated tokens must be unique")
	}
	if hashServiceToken(plain1) != hash1 {
		t.Fatal("hashServiceToken should be deterministic")
	}
}

func TestCIFormats(t *testing.T) {
	entries := []CIExportEntry{
		{Path: "prod", Key: "APP_ENV", Value: "production", Kind: domain.KeyKindEnv},
		{Path: "prod", Key: "DB_PASS", Value: "p'a$s\nline2", Kind: domain.KeyKindSecret},
	}

	dotenv := FormatDotenv(entries)
	if !strings.Contains(dotenv, "APP_ENV=production\n") {
		t.Fatalf("unexpected dotenv: %s", dotenv)
	}
	if !strings.Contains(dotenv, `DB_PASS="p'a$s\nline2"`+"\n") {
		t.Fatalf("unexpected quoted dotenv: %s", dotenv)
	}

	shell := FormatShell(entries)
	if !strings.Contains(shell, "export APP_ENV='production'\n") {
		t.Fatalf("unexpected shell output: %s", shell)
	}
	if !strings.Contains(shell, "export DB_PASS='p'\\''a$s\nline2'\n") {
		t.Fatalf("unexpected shell quoting: %s", shell)
	}

	gh := FormatGitHubEnv(entries)
	if !strings.Contains(gh, "APP_ENV=production\n") {
		t.Fatalf("unexpected github-env single line: %s", gh)
	}
	if !strings.Contains(gh, "DB_PASS<<__LOCKKEEP_EOF__\np'a$s\nline2\n__LOCKKEEP_EOF__\n") {
		t.Fatalf("unexpected github-env multiline: %s", gh)
	}
}
