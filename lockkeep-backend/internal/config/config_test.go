package config

import (
	"strings"
	"testing"
)

func TestLoadDefaultsAndOverrides(t *testing.T) {
	t.Setenv("APP_ENV", "production")
	t.Setenv("PORT", "9090")
	t.Setenv("JWT_SECRET", "0123456789abcdef0123456789abcdef")
	t.Setenv("JWT_REFRESH_SECRET", "fedcba9876543210fedcba9876543210")
	t.Setenv("LOCKKEEP_KEKS", "1:kek-one, 2:kek-two")
	t.Setenv("LOCKKEEP_KEK_VERSION", "2")
	t.Setenv("TOTP_ENCRYPTION_KEY", "totp-secret-material")
	t.Setenv("ALLOWED_ORIGINS", "https://app.lockkeep.dev, https://org.lockkeep.dev")
	t.Setenv("ADMIN_EMAILS", "Admin@Example.com, Ops@Example.com")

	cfg := Load()
	if !cfg.IsProduction() {
		t.Fatal("expected IsProduction() to be true")
	}
	if cfg.Port != "9090" {
		t.Fatalf("expected port 9090, got %s", cfg.Port)
	}
	if cfg.CurrentKeyVersion != 2 || len(cfg.KeyRing) != 2 {
		t.Fatalf("unexpected keyring: ver=%d len=%d", cfg.CurrentKeyVersion, len(cfg.KeyRing))
	}
	if len(cfg.TOTPEncryptionKey) != 32 {
		t.Fatalf("expected 32-byte TOTP key, got %d", len(cfg.TOTPEncryptionKey))
	}
	if len(cfg.AllowedOrigins) != 2 {
		t.Fatalf("expected 2 allowed origins, got %v", cfg.AllowedOrigins)
	}
	if len(cfg.AdminEmails) != 2 || cfg.AdminEmails[0] != "admin@example.com" {
		t.Fatalf("expected lowercased admin emails, got %v", cfg.AdminEmails)
	}
	if err := cfg.Validate(true); err != nil {
		t.Fatalf("expected valid production config, got %v", err)
	}
	if !strings.Contains(cfg.String(), "env=production") {
		t.Fatalf("unexpected String(): %s", cfg.String())
	}
}

func TestValidateProductionRejectsWeakSecrets(t *testing.T) {
	cfg := &Config{
		AppEnv:           "production",
		JWTSecret:        []byte(defaultJWTSecret),
		JWTRefreshSecret: []byte(defaultJWTRefreshSecret),
	}
	if err := cfg.Validate(true); err == nil {
		t.Fatal("expected production validation error for weak secrets and missing KEK")
	}

	// Same weak secrets in development should only log warnings and return nil.
	cfg.AppEnv = "development"
	if err := cfg.Validate(true); err != nil {
		t.Fatalf("expected nil in development, got %v", err)
	}
}

func TestParseKeyRingEdgeCases(t *testing.T) {
	ring, ver := parseKeyRing("bad, 0:zero, -1:neg, 2:key2, 5:key5", "", "99")
	if len(ring) != 2 || ver != 5 {
		t.Fatalf("expected highest valid version 5 with 2 keys, got ver=%d len=%d", ver, len(ring))
	}

	ringFallback, verFallback := parseKeyRing("", "fallback-kek", "")
	if len(ringFallback) != 1 || verFallback != 1 {
		t.Fatalf("expected fallback v1 key, got ver=%d len=%d", verFallback, len(ringFallback))
	}
}
