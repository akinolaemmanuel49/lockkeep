package config

import (
	"errors"
	"fmt"
	"log"
	"os"
	"sort"
	"strconv"
	"strings"
	"time"

	appcrypto "github.com/akinolaemmanuel49/lockkeep-backend/internal/crypto"
)

const (
	defaultJWTSecret        = "change-me-in-production-min-32-characters-long"
	defaultJWTRefreshSecret = "different-change-me-in-production"
	defaultOIDCJWKSURL      = "https://token.actions.githubusercontent.com/.well-known/jwks"
)

type Config struct {
	AppEnv            string
	Port              string
	AllowedOrigins    []string
	MongoURI          string
	JWTSecret         []byte
	JWTRefreshSecret  []byte
	JWTExpiry         time.Duration
	RefreshExpiry     time.Duration
	KeyWrappingKey    string
	KeyRing           map[int][]byte
	CurrentKeyVersion int
	TOTPEncryptionKey []byte
	OIDCJWKSURL       string
	AdminEmails       []string
}

func Load() *Config {
	jwtSecret := []byte(getEnv("JWT_SECRET", defaultJWTSecret))
	jwtRefresh := []byte(getEnv("JWT_REFRESH_SECRET", defaultJWTRefreshSecret))
	kek := getEnv("LOCKKEEP_KEK", "")
	ring, currentVer := parseKeyRing(getEnv("LOCKKEEP_KEKS", ""), kek, getEnv("LOCKKEEP_KEK_VERSION", ""))

	var totpKey []byte
	if rawTOTP := getEnv("TOTP_ENCRYPTION_KEY", ""); rawTOTP != "" {
		derived, err := appcrypto.DeriveKey([]byte(rawTOTP), nil, "lockkeep:totp:v1", 32)
		if err == nil {
			totpKey = derived
		}
	} else {
		derived, err := appcrypto.DeriveKey(jwtSecret, nil, "lockkeep:totp:v1", 32)
		if err == nil {
			totpKey = derived
		}
	}

	return &Config{
		AppEnv: strings.ToLower(getEnv("APP_ENV", "development")),
		Port:   getEnv("PORT", "8000"),
		AllowedOrigins: getEnvSlice("ALLOWED_ORIGINS", []string{
			"http://lockkeep.localhost",
			"http://localhost:5173",
			"http://localhost:5174",
			"http://localhost:5175",
			"chrome-extension://*",
			"moz-extension://*",
		}),
		MongoURI:          getEnv("MONGODB_URI", "mongodb://localhost:27017/lockkeep"),
		JWTSecret:         jwtSecret,
		JWTRefreshSecret:  jwtRefresh,
		JWTExpiry:         5 * time.Minute,
		RefreshExpiry:     7 * 24 * time.Hour,
		KeyWrappingKey:    kek,
		KeyRing:           ring,
		CurrentKeyVersion: currentVer,
		TOTPEncryptionKey: totpKey,
		OIDCJWKSURL:       getEnv("OIDC_JWKS_URL", defaultOIDCJWKSURL),
		AdminEmails:       parseLowerSlice(getEnv("ADMIN_EMAILS", "")),
	}
}

func parseLowerSlice(raw string) []string {
	if strings.TrimSpace(raw) == "" {
		return nil
	}
	var out []string
	for _, part := range strings.Split(raw, ",") {
		p := strings.ToLower(strings.TrimSpace(part))
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

// Validate checks security-critical configuration. In production, weak/default
// secrets or missing KEK fail startup; in development, warnings are logged.
func (c *Config) Validate(requireKEK bool) error {
	var problems []string
	if len(c.JWTSecret) < 32 || string(c.JWTSecret) == defaultJWTSecret {
		problems = append(problems, "JWT_SECRET must be set to a random value of at least 32 characters")
	}
	if len(c.JWTRefreshSecret) < 32 || string(c.JWTRefreshSecret) == defaultJWTRefreshSecret || string(c.JWTRefreshSecret) == string(c.JWTSecret) {
		problems = append(problems, "JWT_REFRESH_SECRET must be set to a distinct random value of at least 32 characters")
	}
	if requireKEK && len(c.KeyRing) == 0 {
		problems = append(problems, "LOCKKEEP_KEK or LOCKKEEP_KEKS must be configured")
	}

	if len(problems) == 0 {
		return nil
	}
	if c.AppEnv == "production" || c.AppEnv == "prod" {
		return errors.New("invalid production configuration: " + strings.Join(problems, "; "))
	}
	for _, p := range problems {
		log.Printf("WARNING (%s): %s", c.AppEnv, p)
	}
	return nil
}

func parseKeyRing(rawRing, fallbackKEK, rawCurrentVer string) (map[int][]byte, int) {
	ring := make(map[int][]byte)
	if strings.TrimSpace(rawRing) != "" {
		for _, entry := range strings.Split(rawRing, ",") {
			entry = strings.TrimSpace(entry)
			if entry == "" {
				continue
			}
			verStr, keyMat, ok := strings.Cut(entry, ":")
			if !ok {
				continue
			}
			ver, err := strconv.Atoi(strings.TrimSpace(verStr))
			if err != nil || ver <= 0 || strings.TrimSpace(keyMat) == "" {
				continue
			}
			ring[ver] = []byte(strings.TrimSpace(keyMat))
		}
	}
	if len(ring) == 0 && fallbackKEK != "" {
		ring[1] = []byte(fallbackKEK)
	}

	if len(ring) == 0 {
		return ring, 1
	}

	if rawCurrentVer != "" {
		if v, err := strconv.Atoi(strings.TrimSpace(rawCurrentVer)); err == nil {
			if _, ok := ring[v]; ok {
				return ring, v
			}
		}
	}

	versions := make([]int, 0, len(ring))
	for v := range ring {
		versions = append(versions, v)
	}
	sort.Ints(versions)
	return ring, versions[len(versions)-1]
}

func (c *Config) IsProduction() bool {
	return c.AppEnv == "production" || c.AppEnv == "prod"
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvSlice(key string, fallback []string) []string {
	if v := os.Getenv(key); len(v) > 0 {
		out := make([]string, 0)
		for _, part := range strings.Split(v, ",") {
			part = strings.TrimSpace(part)
			if part != "" {
				out = append(out, part)
			}
		}
		if len(out) > 0 {
			return out
		}
	}
	return fallback
}

func (c *Config) String() string {
	return fmt.Sprintf("Config{env=%s, port=%s, kekVersions=%d, currentKEK=%d}", c.AppEnv, c.Port, len(c.KeyRing), c.CurrentKeyVersion)
}
