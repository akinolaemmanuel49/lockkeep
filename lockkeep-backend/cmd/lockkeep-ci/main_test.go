package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidCIKeyName(t *testing.T) {
	if !validCIKeyName("API_KEY_1") {
		t.Fatal("expected API_KEY_1 to be valid")
	}
	for _, bad := range []string{"", "1ABC", "BAD-KEY", "BAD=KEY", "BAD\nKEY"} {
		if validCIKeyName(bad) {
			t.Fatalf("expected %q to be invalid", bad)
		}
	}
}

func TestWriteGitHubEnvEntry(t *testing.T) {
	var buf strings.Builder
	writeGitHubEnvEntry(&buf, "SIMPLE", "abc123")
	writeGitHubEnvEntry(&buf, "MULTI", "line1\nline2")
	got := buf.String()
	if !strings.Contains(got, "SIMPLE=abc123\n") {
		t.Fatalf("missing single-line entry: %q", got)
	}
	if !strings.Contains(got, "MULTI<<__LOCKKEEP_EOF__\nline1\nline2\n__LOCKKEEP_EOF__\n") {
		t.Fatalf("missing heredoc entry: %q", got)
	}
}

func TestParseDotenvFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, ".env")
	largeVal := strings.Repeat("a", 80*1024)
	content := "# comment\nexport FOO=\"bar\"\nBAZ='qux'\nBIG=" + largeVal + "\n"
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	parsed, err := parseDotenvFile(path)
	if err != nil {
		t.Fatalf("parseDotenvFile: %v", err)
	}
	if parsed["FOO"] != "bar" || parsed["BAZ"] != "qux" || len(parsed["BIG"]) != 80*1024 {
		t.Fatalf("unexpected parsed dotenv: %v", len(parsed))
	}
}

func TestDoHTTPWithRetryAndFetchSecrets(t *testing.T) {
	attempts := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		if attempts == 1 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		if r.Header.Get("Authorization") != "Bearer tok-123" {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		_ = json.NewEncoder(w).Encode(exportResponse{
			OrgSlug:     "acme",
			ProjectSlug: "api",
			Entries: []exportEntry{
				{Path: "prod/api", Key: "DB_URL", Value: "postgres://", Kind: "secret"},
			},
			Values: map[string]string{"DB_URL": "postgres://"},
		})
	}))
	defer srv.Close()

	res, err := fetchSecretsJSON(srv.URL, "tok-123", "prod", 1)
	if err != nil {
		t.Fatalf("fetchSecretsJSON: %v", err)
	}
	if res.OrgSlug != "acme" || len(res.Entries) != 1 || attempts != 2 {
		t.Fatalf("unexpected response: %+v (attempts=%d)", res, attempts)
	}
}
