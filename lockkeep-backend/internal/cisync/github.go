package cisync

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"golang.org/x/crypto/nacl/box"
)

const defaultGitHubBaseURL = "https://api.github.com"

type GitHubProvider struct {
	BaseURL    string
	HTTPClient *http.Client
}

func NewGitHubProvider() *GitHubProvider {
	return &GitHubProvider{
		BaseURL: defaultGitHubBaseURL,
		HTTPClient: &http.Client{
			Timeout: 30 * time.Second,
		},
	}
}

func (g *GitHubProvider) Name() string { return "github" }

type githubPublicKey struct {
	KeyID string `json:"key_id"`
	Key   string `json:"key"`
}

func (g *GitHubProvider) Sync(ctx context.Context, plan SyncPlan) (*SyncResult, error) {
	owner, repo, err := splitRepo(plan.Repo)
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(plan.Token) == "" {
		return nil, fmt.Errorf("github token is required")
	}

	secrets := make(map[string]string)
	vars := make(map[string]string)
	for _, entry := range plan.Entries {
		key := strings.TrimSpace(entry.Key)
		if key == "" {
			continue
		}
		if domain.NormalizeKeyKind(entry.Kind) == domain.KeyKindEnv {
			vars[key] = entry.Value
			delete(secrets, key)
		} else {
			secrets[key] = entry.Value
			delete(vars, key)
		}
	}

	secretKeys := sortedKeys(secrets)
	varKeys := sortedKeys(vars)
	res := &SyncResult{
		SyncedSecretKeys: secretKeys,
		SyncedVarKeys:    varKeys,
	}

	env := strings.TrimSpace(plan.Environment)
	if len(secretKeys) > 0 {
		pubKey, peerKey, err := g.fetchPublicKey(ctx, owner, repo, env, plan.Token)
		if err != nil {
			return nil, err
		}
		for _, k := range secretKeys {
			sealed, err := sealSecret(secrets[k], peerKey)
			if err != nil {
				return nil, fmt.Errorf("encrypt secret %s: %w", k, err)
			}
			if err := g.upsertSecret(ctx, owner, repo, env, plan.Token, k, sealed, pubKey.KeyID); err != nil {
				return nil, err
			}
			res.SecretsUpserted++
		}
	}

	for _, k := range varKeys {
		if err := g.upsertVariable(ctx, owner, repo, env, plan.Token, k, vars[k]); err != nil {
			return nil, err
		}
		res.VarsUpserted++
	}

	if plan.PruneRemoved {
		for _, prev := range plan.PrevSecretKeys {
			if _, keep := secrets[prev]; !keep {
				if err := g.deleteKey(ctx, g.secretURL(owner, repo, env, prev), plan.Token); err != nil {
					return nil, err
				}
				res.SecretsDeleted++
			}
		}
		for _, prev := range plan.PrevVarKeys {
			if _, keep := vars[prev]; !keep {
				if err := g.deleteKey(ctx, g.variableItemURL(owner, repo, env, prev), plan.Token); err != nil {
					return nil, err
				}
				res.VarsDeleted++
			}
		}
	}

	return res, nil
}

func (g *GitHubProvider) baseURL() string {
	if strings.TrimSpace(g.BaseURL) != "" {
		return strings.TrimRight(g.BaseURL, "/")
	}
	return defaultGitHubBaseURL
}

func (g *GitHubProvider) client() *http.Client {
	if g.HTTPClient != nil {
		return g.HTTPClient
	}
	return http.DefaultClient
}

func (g *GitHubProvider) scopePrefix(owner, repo, env string) string {
	base := fmt.Sprintf("%s/repos/%s/%s", g.baseURL(), url.PathEscape(owner), url.PathEscape(repo))
	if env != "" {
		return fmt.Sprintf("%s/environments/%s", base, url.PathEscape(env))
	}
	return fmt.Sprintf("%s/actions", base)
}

func (g *GitHubProvider) secretURL(owner, repo, env, name string) string {
	return fmt.Sprintf("%s/secrets/%s", g.scopePrefix(owner, repo, env), url.PathEscape(name))
}

func (g *GitHubProvider) variableListURL(owner, repo, env string) string {
	return fmt.Sprintf("%s/variables", g.scopePrefix(owner, repo, env))
}

func (g *GitHubProvider) variableItemURL(owner, repo, env, name string) string {
	return fmt.Sprintf("%s/variables/%s", g.scopePrefix(owner, repo, env), url.PathEscape(name))
}

func (g *GitHubProvider) fetchPublicKey(ctx context.Context, owner, repo, env, token string) (*githubPublicKey, *[32]byte, error) {
	endpoint := fmt.Sprintf("%s/secrets/public-key", g.scopePrefix(owner, repo, env))
	status, body, err := g.do(ctx, http.MethodGet, endpoint, token, nil)
	if err != nil {
		return nil, nil, err
	}
	if status < 200 || status >= 300 {
		return nil, nil, githubError("fetch public key", status, body)
	}
	var pk githubPublicKey
	if err := json.Unmarshal(body, &pk); err != nil {
		return nil, nil, fmt.Errorf("decode github public key: %w", err)
	}
	raw, err := base64.StdEncoding.DecodeString(pk.Key)
	if err != nil || len(raw) != 32 {
		return nil, nil, fmt.Errorf("invalid github public key")
	}
	var peer [32]byte
	copy(peer[:], raw)
	return &pk, &peer, nil
}

func (g *GitHubProvider) upsertSecret(ctx context.Context, owner, repo, env, token, name, encryptedValue, keyID string) error {
	payload := map[string]string{
		"encrypted_value": encryptedValue,
		"key_id":          keyID,
	}
	status, body, err := g.do(ctx, http.MethodPut, g.secretURL(owner, repo, env, name), token, payload)
	if err != nil {
		return err
	}
	if status < 200 || status >= 300 {
		return githubError("upsert secret "+name, status, body)
	}
	return nil
}

func (g *GitHubProvider) upsertVariable(ctx context.Context, owner, repo, env, token, name, value string) error {
	payload := map[string]string{
		"name":  name,
		"value": value,
	}
	status, body, err := g.do(ctx, http.MethodPatch, g.variableItemURL(owner, repo, env, name), token, payload)
	if err != nil {
		return err
	}
	if status == http.StatusNotFound {
		status, body, err = g.do(ctx, http.MethodPost, g.variableListURL(owner, repo, env), token, payload)
		if err != nil {
			return err
		}
	}
	if status < 200 || status >= 300 {
		return githubError("upsert variable "+name, status, body)
	}
	return nil
}

func (g *GitHubProvider) deleteKey(ctx context.Context, endpoint, token string) error {
	status, body, err := g.do(ctx, http.MethodDelete, endpoint, token, nil)
	if err != nil {
		return err
	}
	if status == http.StatusNotFound || (status >= 200 && status < 300) {
		return nil
	}
	return githubError("delete key", status, body)
}

func (g *GitHubProvider) do(ctx context.Context, method, endpoint, token string, payload any) (int, []byte, error) {
	var bodyReader io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return 0, nil, err
		}
		bodyReader = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, endpoint, bodyReader)
	if err != nil {
		return 0, nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if payload != nil {
		req.Header.Set("Content-Type", "application/json")
	}

	resp, err := g.client().Do(req)
	if err != nil {
		return 0, nil, err
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return resp.StatusCode, nil, err
	}
	return resp.StatusCode, respBody, nil
}

func sealSecret(plaintext string, peerKey *[32]byte) (string, error) {
	sealed, err := box.SealAnonymous(nil, []byte(plaintext), peerKey, rand.Reader)
	if err != nil {
		return "", err
	}
	return base64.StdEncoding.EncodeToString(sealed), nil
}

func splitRepo(repo string) (string, string, error) {
	parts := strings.Split(strings.TrimSpace(repo), "/")
	if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
		return "", "", fmt.Errorf("repo must be in owner/name format")
	}
	return parts[0], parts[1], nil
}

func sortedKeys(m map[string]string) []string {
	keys := make([]string, 0, len(m))
	for k := range m {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

func githubError(action string, status int, body []byte) error {
	var parsed struct {
		Message string `json:"message"`
	}
	if err := json.Unmarshal(body, &parsed); err == nil && parsed.Message != "" {
		return fmt.Errorf("github %s failed (%d): %s", action, status, parsed.Message)
	}
	return fmt.Errorf("github %s failed (%d)", action, status)
}
