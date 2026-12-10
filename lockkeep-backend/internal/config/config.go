package config

import (
	"os"
	"strings"
	"time"
)

type Config struct {
	Port             string
	AllowedOrigins   []string
	MongoURI         string
	JWTSecret        []byte
	JWTRefreshSecret []byte
	JWTExpiry        time.Duration
	RefreshExpiry    time.Duration
	KeyWrappingKey   string
}

func Load() *Config {
	return &Config{
		Port: getEnv("PORT", "8000"),
		AllowedOrigins: getEnvSlice("ALLOWED_ORIGINS", []string{
			"http://lockkeep.localhost",
			"http://localhost:5173",
			"http://localhost:5174",
			"chrome-extension://*",
			"moz-extension://*",
		}),
		MongoURI:         getEnv("MONGODB_URI", "mongodb://localhost:27017/lockkeep"),
		JWTSecret:        []byte(getEnv("JWT_SECRET", "change-me-in-production-min-32-characters-long")),
		JWTRefreshSecret: []byte(getEnv("JWT_REFRESH_SECRET", "different-change-me-in-production")),
		JWTExpiry:        5 * time.Minute,
		RefreshExpiry:    7 * 24 * time.Hour,
		KeyWrappingKey:   getEnv("LOCKKEEP_KEK", ""),
	}
}

func getEnv(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvSlice(key string, fallback []string) []string {
	if v := os.Getenv(key); len(v) > 0 {
		return strings.Split(v, ",")
	}
	return fallback
}
