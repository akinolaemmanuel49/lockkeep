package cisync

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"golang.org/x/crypto/nacl/box"
)

func TestGitHubProviderSyncRepoAndPrune(t *testing.T) {
	pub, priv, err := box.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate keypair: %v", err)
	}

	var mu sync.Mutex
	secrets := map[string]string{
		"PREEXISTING_SECRET": "keep-me",
		"OLD_SYNCED_SECRET":  "remove-me",
	}
	vars := map[string]string{
		"PREEXISTING_VAR": "keep-me",
		"OLD_SYNCED_VAR":  "remove-me",
		"APP_ENV":         "old",
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()

		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/web/actions/secrets/public-key":
			_ = json.NewEncoder(w).Encode(map[string]string{
				"key_id": "kid-1",
				"key":    base64.StdEncoding.EncodeToString(pub[:]),
			})
		case r.Method == http.MethodPut && r.URL.Path == "/repos/acme/web/actions/secrets/API_KEY":
			var body struct {
				EncryptedValue string `json:"encrypted_value"`
				KeyID          string `json:"key_id"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode secret body: %v", err)
			}
			if body.KeyID != "kid-1" {
				t.Fatalf("unexpected key_id: %s", body.KeyID)
			}
			raw, err := base64.StdEncoding.DecodeString(body.EncryptedValue)
			if err != nil {
				t.Fatalf("decode encrypted_value: %v", err)
			}
			decrypted, ok := box.OpenAnonymous(nil, raw, pub, priv)
			if !ok {
				t.Fatalf("box.OpenAnonymous failed")
			}
			secrets["API_KEY"] = string(decrypted)
			w.WriteHeader(http.StatusCreated)
		case r.Method == http.MethodPatch && r.URL.Path == "/repos/acme/web/actions/variables/APP_ENV":
			var body map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			vars["APP_ENV"] = body["value"]
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPatch && r.URL.Path == "/repos/acme/web/actions/variables/NEW_VAR":
			w.WriteHeader(http.StatusNotFound)
		case r.Method == http.MethodPost && r.URL.Path == "/repos/acme/web/actions/variables":
			var body map[string]string
			_ = json.NewDecoder(r.Body).Decode(&body)
			vars[body["name"]] = body["value"]
			w.WriteHeader(http.StatusCreated)
		case r.Method == http.MethodDelete && r.URL.Path == "/repos/acme/web/actions/secrets/OLD_SYNCED_SECRET":
			delete(secrets, "OLD_SYNCED_SECRET")
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodDelete && r.URL.Path == "/repos/acme/web/actions/variables/OLD_SYNCED_VAR":
			delete(vars, "OLD_SYNCED_VAR")
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Fatalf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
	}))
	defer srv.Close()

	provider := &GitHubProvider{
		BaseURL:    srv.URL,
		HTTPClient: srv.Client(),
	}
	res, err := provider.Sync(context.Background(), SyncPlan{
		Repo:  "acme/web",
		Token: "ghp_test",
		Entries: []Entry{
			{Path: "prod/app", Key: "API_KEY", Value: "super-secret-value", Kind: domain.KeyKindSecret},
			{Path: "prod/app", Key: "APP_ENV", Value: "production", Kind: domain.KeyKindEnv},
			{Path: "prod/app", Key: "NEW_VAR", Value: "hello", Kind: domain.KeyKindEnv},
		},
		PruneRemoved:   true,
		PrevSecretKeys: []string{"OLD_SYNCED_SECRET"},
		PrevVarKeys:    []string{"OLD_SYNCED_VAR", "APP_ENV"},
	})
	if err != nil {
		t.Fatalf("Sync failed: %v", err)
	}

	if res.SecretsUpserted != 1 || res.VarsUpserted != 2 || res.SecretsDeleted != 1 || res.VarsDeleted != 1 {
		t.Fatalf("unexpected counts: %+v", res)
	}
	if secrets["API_KEY"] != "super-secret-value" {
		t.Fatalf("API_KEY not decrypted properly: %q", secrets["API_KEY"])
	}
	if secrets["PREEXISTING_SECRET"] != "keep-me" || vars["PREEXISTING_VAR"] != "keep-me" {
		t.Fatalf("pre-existing keys should never be deleted")
	}
	if _, ok := secrets["OLD_SYNCED_SECRET"]; ok {
		t.Fatalf("OLD_SYNCED_SECRET should have been pruned")
	}
	if _, ok := vars["OLD_SYNCED_VAR"]; ok {
		t.Fatalf("OLD_SYNCED_VAR should have been pruned")
	}
	if vars["APP_ENV"] != "production" || vars["NEW_VAR"] != "hello" {
		t.Fatalf("unexpected vars map: %+v", vars)
	}
}

func TestGitHubProviderSyncEnvironment(t *testing.T) {
	pub, priv, err := box.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("generate keypair: %v", err)
	}

	var seenPaths []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seenPaths = append(seenPaths, r.Method+" "+r.URL.Path)
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/repos/acme/web/environments/production/secrets/public-key":
			_ = json.NewEncoder(w).Encode(map[string]string{
				"key_id": "env-kid",
				"key":    base64.StdEncoding.EncodeToString(pub[:]),
			})
		case r.Method == http.MethodPut && r.URL.Path == "/repos/acme/web/environments/production/secrets/DB_PASS":
			var body struct {
				EncryptedValue string `json:"encrypted_value"`
			}
			_ = json.NewDecoder(r.Body).Decode(&body)
			raw, _ := base64.StdEncoding.DecodeString(body.EncryptedValue)
			plain, ok := box.OpenAnonymous(nil, raw, pub, priv)
			if !ok || string(plain) != "db-secret" {
				t.Fatalf("environment secret mismatch")
			}
			w.WriteHeader(http.StatusNoContent)
		case r.Method == http.MethodPatch && r.URL.Path == "/repos/acme/web/environments/production/variables/LOG_LEVEL":
			w.WriteHeader(http.StatusNoContent)
		default:
			t.Fatalf("unexpected request: %s %s", r.Method, r.URL.Path)
		}
	}))
	defer srv.Close()

	provider := &GitHubProvider{BaseURL: srv.URL, HTTPClient: srv.Client()}
	res, err := provider.Sync(context.Background(), SyncPlan{
		Repo:        "acme/web",
		Environment: "production",
		Token:       "ghp_test",
		Entries: []Entry{
			{Path: "prod", Key: "DB_PASS", Value: "db-secret", Kind: domain.KeyKindSecret},
			{Path: "prod", Key: "LOG_LEVEL", Value: "info", Kind: domain.KeyKindEnv},
		},
	})
	if err != nil {
		t.Fatalf("Sync failed: %v", err)
	}
	if res.SecretsUpserted != 1 || res.VarsUpserted != 1 {
		t.Fatalf("unexpected counts: %+v", res)
	}
	if len(seenPaths) != 3 {
		t.Fatalf("expected 3 requests, got %v", seenPaths)
	}
}
