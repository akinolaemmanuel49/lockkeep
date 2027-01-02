// Command lockkeep-ci pulls and sets LockKeep organization env vars and
// secrets in CI/CD pipelines or local shells.
package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"time"
)

const (
	defaultAPIURL = "http://localhost:8001/api/orgs/v1"
	cliVersion    = "0.2.0"
)

type exportEntry struct {
	Path  string `json:"path"`
	Key   string `json:"key"`
	Value string `json:"value"`
	Kind  string `json:"kind"`
}

type exportResponse struct {
	OrgSlug     string            `json:"orgSlug"`
	ProjectSlug string            `json:"projectSlug"`
	Entries     []exportEntry     `json:"entries"`
	Values      map[string]string `json:"values"`
	KeyTypes    map[string]string `json:"keyTypes"`
}

type stringList []string

func (s *stringList) String() string { return strings.Join(*s, ",") }
func (s *stringList) Set(v string) error {
	*s = append(*s, v)
	return nil
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}

	sub := os.Args[1]
	args := os.Args[2:]
	var err error
	switch sub {
	case "version", "--version", "-v":
		fmt.Printf("lockkeep-ci %s\n", cliVersion)
		return
	case "export":
		err = cmdExport(args)
	case "github-env":
		err = cmdGitHubEnv(args)
	case "run":
		err = cmdRun(args)
	case "set":
		err = cmdSet(args)
	case "-h", "--help", "help":
		usage()
		return
	default:
		fmt.Fprintf(os.Stderr, "unknown subcommand %q\n\n", sub)
		usage()
		os.Exit(2)
	}

	if err != nil {
		var exitErr *exec.ExitError
		if errors.As(err, &exitErr) {
			os.Exit(exitErr.ExitCode())
		}
		fmt.Fprintf(os.Stderr, "lockkeep-ci: %v\n", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, `lockkeep-ci — pull and set LockKeep org env vars & secrets

Usage:
  lockkeep-ci version
  lockkeep-ci export [--api-url URL] [--token TOKEN] [--oidc --org ORG --project PROJ] [--prefix PATH] [--format json|dotenv|shell|github-env] [--retry N]
  lockkeep-ci github-env [--api-url URL] [--token TOKEN] [--oidc --org ORG --project PROJ] [--prefix PATH] [--retry N]
  lockkeep-ci run [--api-url URL] [--token TOKEN] [--oidc --org ORG --project PROJ] [--prefix PATH] [--retry N] -- <command> [args...]
  lockkeep-ci set [--api-url URL] [--token TOKEN] --path PATH [--secret K=V]... [--env K=V]... [--env-file FILE] [--merge] [--retry N]

Environment:
  LOCKKEEP_API_URL   Base org API URL (default: http://localhost:8001/api/orgs/v1)
  LOCKKEEP_TOKEN     Project service token (lk_svc_...)`)
}

type authFlags struct {
	apiURL    *string
	token     *string
	oidc      *bool
	org       *string
	project   *string
	oidcToken *string
	audience  *string
	retries   *int
}

func registerAuthFlags(fs *flag.FlagSet) authFlags {
	return authFlags{
		apiURL:    fs.String("api-url", envOr("LOCKKEEP_API_URL", defaultAPIURL), "org API base URL"),
		token:     fs.String("token", os.Getenv("LOCKKEEP_TOKEN"), "service token"),
		oidc:      fs.Bool("oidc", false, "exchange GitHub Actions OIDC token for ephemeral CI token"),
		org:       fs.String("org", os.Getenv("LOCKKEEP_ORG"), "organization slug (for --oidc)"),
		project:   fs.String("project", os.Getenv("LOCKKEEP_PROJECT"), "project slug (for --oidc)"),
		oidcToken: fs.String("oidc-token", "", "explicit OIDC JWT (defaults to GitHub ACTIONS_ID_TOKEN_REQUEST_URL)"),
		audience:  fs.String("oidc-audience", "lockkeep", "OIDC audience when requesting GitHub Actions token"),
		retries:   fs.Int("retry", 3, "max HTTP retries on transient 429/5xx errors"),
	}
}

func resolveToken(a authFlags) (string, error) {
	if t := strings.TrimSpace(*a.token); t != "" {
		return t, nil
	}
	if !*a.oidc {
		return "", fmt.Errorf("LOCKKEEP_TOKEN or --token is required (or pass --oidc --org ... --project ...)")
	}
	orgSlug := strings.TrimSpace(*a.org)
	projSlug := strings.TrimSpace(*a.project)
	if orgSlug == "" || projSlug == "" {
		return "", fmt.Errorf("--org and --project are required with --oidc")
	}
	rawOIDC := strings.TrimSpace(*a.oidcToken)
	if rawOIDC == "" {
		var err error
		rawOIDC, err = fetchGitHubOIDCToken(*a.audience)
		if err != nil {
			return "", err
		}
	}
	payload, err := json.Marshal(map[string]string{
		"org":     orgSlug,
		"project": projSlug,
		"token":   rawOIDC,
	})
	if err != nil {
		return "", err
	}
	endpoint := strings.TrimRight(*a.apiURL, "/") + "/ci/oidc/exchange"
	body, err := doHTTPWithRetry(http.MethodPost, endpoint, "", payload, *a.retries)
	if err != nil {
		return "", fmt.Errorf("oidc exchange: %w", err)
	}
	var out struct {
		Token string `json:"token"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Token == "" {
		return "", fmt.Errorf("invalid OIDC exchange response")
	}
	return out.Token, nil
}

func fetchGitHubOIDCToken(audience string) (string, error) {
	reqURL := strings.TrimSpace(os.Getenv("ACTIONS_ID_TOKEN_REQUEST_URL"))
	reqToken := strings.TrimSpace(os.Getenv("ACTIONS_ID_TOKEN_REQUEST_TOKEN"))
	if reqURL == "" || reqToken == "" {
		return "", fmt.Errorf("ACTIONS_ID_TOKEN_REQUEST_URL/TOKEN not set; pass --oidc-token or enable id-token: write")
	}
	u, err := url.Parse(reqURL)
	if err != nil {
		return "", err
	}
	q := u.Query()
	if audience != "" {
		q.Set("audience", audience)
	}
	u.RawQuery = q.Encode()

	req, err := http.NewRequest(http.MethodGet, u.String(), nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+reqToken)
	req.Header.Set("Accept", "application/json")
	resp, err := (&http.Client{Timeout: 15 * time.Second}).Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", fmt.Errorf("github oidc HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	var out struct {
		Value string `json:"value"`
	}
	if err := json.Unmarshal(body, &out); err != nil || out.Value == "" {
		return "", fmt.Errorf("invalid github oidc response")
	}
	return out.Value, nil
}

func cmdExport(args []string) error {
	fs := flag.NewFlagSet("export", flag.ExitOnError)
	af := registerAuthFlags(fs)
	prefix := fs.String("prefix", "", "path prefix filter")
	format := fs.String("format", "dotenv", "output format (json, dotenv, shell, github-env)")
	_ = fs.Parse(args)

	tok, err := resolveToken(af)
	if err != nil {
		return err
	}
	raw, err := fetchSecretsRaw(*af.apiURL, tok, *prefix, *format, *af.retries)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(raw)
	return err
}

func cmdGitHubEnv(args []string) error {
	fs := flag.NewFlagSet("github-env", flag.ExitOnError)
	af := registerAuthFlags(fs)
	prefix := fs.String("prefix", "", "path prefix filter")
	_ = fs.Parse(args)

	tok, err := resolveToken(af)
	if err != nil {
		return err
	}
	res, err := fetchSecretsJSON(*af.apiURL, tok, *prefix, *af.retries)
	if err != nil {
		return err
	}

	var buf strings.Builder
	for _, entry := range res.Entries {
		if entry.Kind == "secret" && entry.Value != "" {
			for _, line := range strings.Split(strings.ReplaceAll(entry.Value, "\r\n", "\n"), "\n") {
				if line != "" {
					fmt.Printf("::add-mask::%s\n", line)
				}
			}
		}
		writeGitHubEnvEntry(&buf, entry.Key, entry.Value)
		if !validCIKeyName(entry.Key) {
			return fmt.Errorf("invalid secret key name %q for GITHUB_ENV", entry.Key)
		}
	}

	envFile := os.Getenv("GITHUB_ENV")
	if envFile == "" {
		_, err = io.WriteString(os.Stdout, buf.String())
		return err
	}
	f, err := os.OpenFile(envFile, os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.WriteString(f, buf.String())
	return err
}

func cmdRun(args []string) error {
	fs := flag.NewFlagSet("run", flag.ExitOnError)
	af := registerAuthFlags(fs)
	prefix := fs.String("prefix", "", "path prefix filter")
	_ = fs.Parse(args)

	cmdArgs := fs.Args()
	if len(cmdArgs) == 0 {
		return fmt.Errorf("missing command after --")
	}

	tok, err := resolveToken(af)
	if err != nil {
		return err
	}
	res, err := fetchSecretsJSON(*af.apiURL, tok, *prefix, *af.retries)
	if err != nil {
		return err
	}

	envMap := make(map[string]string)
	for _, kv := range os.Environ() {
		if k, v, ok := strings.Cut(kv, "="); ok {
			envMap[k] = v
		}
	}
	for k, v := range res.Values {
		envMap[k] = v
	}
	env := make([]string, 0, len(envMap))
	for k, v := range envMap {
		env = append(env, k+"="+v)
	}

	cmd := exec.Command(cmdArgs[0], cmdArgs[1:]...)
	cmd.Env = env
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func cmdSet(args []string) error {
	fs := flag.NewFlagSet("set", flag.ExitOnError)
	af := registerAuthFlags(fs)
	path := fs.String("path", "", "target secret path")
	merge := fs.Bool("merge", false, "merge keys into existing path version")
	envFile := fs.String("env-file", "", "read KEY=VALUE pairs from a .env file")
	envFileKind := fs.String("env-file-kind", "secret", "default kind for --env-file entries (secret or env)")
	var secrets, envs stringList
	fs.Var(&secrets, "secret", "secret key=value pair (repeatable)")
	fs.Var(&envs, "env", "plain env key=value pair (repeatable)")
	_ = fs.Parse(args)

	if strings.TrimSpace(*path) == "" {
		return fmt.Errorf("--path is required")
	}
	tok, err := resolveToken(af)
	if err != nil {
		return err
	}

	data := make(map[string]any)
	keyTypes := make(map[string]string)
	if strings.TrimSpace(*envFile) != "" {
		kind := "secret"
		if strings.ToLower(strings.TrimSpace(*envFileKind)) == "env" {
			kind = "env"
		}
		parsed, err := parseDotenvFile(*envFile)
		if err != nil {
			return err
		}
		for k, v := range parsed {
			data[k] = v
			keyTypes[k] = kind
		}
	}
	for _, kv := range envs {
		k, v, ok := strings.Cut(kv, "=")
		if !ok || strings.TrimSpace(k) == "" {
			return fmt.Errorf("invalid --env pair %q (expected KEY=VALUE)", kv)
		}
		k = strings.TrimSpace(k)
		data[k] = v
		keyTypes[k] = "env"
	}
	for _, kv := range secrets {
		k, v, ok := strings.Cut(kv, "=")
		if !ok || strings.TrimSpace(k) == "" {
			return fmt.Errorf("invalid --secret pair %q (expected KEY=VALUE)", kv)
		}
		k = strings.TrimSpace(k)
		data[k] = v
		keyTypes[k] = "secret"
	}
	if len(data) == 0 {
		return fmt.Errorf("at least one --secret, --env, or --env-file entry is required")
	}

	payload, err := json.Marshal(map[string]any{
		"path":     strings.TrimSpace(*path),
		"data":     data,
		"keyTypes": keyTypes,
		"merge":    *merge,
	})
	if err != nil {
		return err
	}

	endpoint := strings.TrimRight(*af.apiURL, "/") + "/ci/secrets"
	body, err := doHTTPWithRetry(http.MethodPut, endpoint, tok, payload, *af.retries)
	if err != nil {
		return err
	}
	fmt.Println(string(body))
	return nil
}

func parseDotenvFile(path string) (map[string]string, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	out := make(map[string]string)
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), 1<<20)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimPrefix(line, "export ")
		k, v, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		k = strings.TrimSpace(k)
		v = strings.TrimSpace(v)
		if len(v) >= 2 && ((v[0] == '"' && v[len(v)-1] == '"') || (v[0] == '\'' && v[len(v)-1] == '\'')) {
			v = v[1 : len(v)-1]
		}
		if k != "" {
			out[k] = v
		}
	}
	return out, scanner.Err()
}

func fetchSecretsJSON(apiURL, token, prefix string, retries int) (*exportResponse, error) {
	raw, err := fetchSecretsRaw(apiURL, token, prefix, "json", retries)
	if err != nil {
		return nil, err
	}
	var res exportResponse
	if err := json.Unmarshal(raw, &res); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}
	return &res, nil
}

func fetchSecretsRaw(apiURL, token, prefix, format string, retries int) ([]byte, error) {
	u, err := url.Parse(strings.TrimRight(apiURL, "/") + "/ci/secrets")
	if err != nil {
		return nil, err
	}
	q := u.Query()
	if prefix != "" {
		q.Set("prefix", prefix)
	}
	if format != "" {
		q.Set("format", format)
	}
	u.RawQuery = q.Encode()
	return doHTTPWithRetry(http.MethodGet, u.String(), token, nil, retries)
}

func doHTTPWithRetry(method, endpoint, bearer string, payload []byte, retries int) ([]byte, error) {
	if retries < 0 {
		retries = 0
	}
	client := &http.Client{Timeout: 30 * time.Second}
	var lastErr error
	for attempt := 0; attempt <= retries; attempt++ {
		var bodyReader io.Reader
		if payload != nil {
			bodyReader = bytes.NewReader(payload)
		}
		req, err := http.NewRequest(method, endpoint, bodyReader)
		if err != nil {
			return nil, err
		}
		if bearer != "" {
			req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(bearer))
		}
		if payload != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		req.Header.Set("Accept", "application/json")

		resp, err := client.Do(req)
		if err != nil {
			lastErr = err
		} else {
			body, readErr := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
			resp.Body.Close()
			if readErr != nil {
				lastErr = readErr
			} else if resp.StatusCode >= 200 && resp.StatusCode < 300 {
				return body, nil
			} else {
				lastErr = fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
				if resp.StatusCode != http.StatusTooManyRequests && resp.StatusCode < 500 {
					return nil, lastErr
				}
			}
		}
		if attempt < retries {
			time.Sleep(time.Duration(250*(1<<attempt)) * time.Millisecond)
		}
	}
	return nil, lastErr
}

func validCIKeyName(key string) bool {
	if key == "" {
		return false
	}
	for i := 0; i < len(key); i++ {
		c := key[i]
		isLetter := (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || c == '_'
		isDigit := c >= '0' && c <= '9'
		if i == 0 && !isLetter {
			return false
		}
		if i > 0 && !isLetter && !isDigit {
			return false
		}
	}
	return true
}

func writeGitHubEnvEntry(buf *strings.Builder, key, value string) {
	if strings.ContainsAny(value, "\r\n") {
		delim := "__LOCKKEEP_EOF__"
		for i := 1; strings.Contains(value, delim); i++ {
			delim = fmt.Sprintf("__LOCKKEEP_EOF_%d__", i)
		}
		buf.WriteString(key)
		buf.WriteString("<<")
		buf.WriteString(delim)
		buf.WriteByte('\n')
		buf.WriteString(value)
		if !strings.HasSuffix(value, "\n") {
			buf.WriteByte('\n')
		}
		buf.WriteString(delim)
		buf.WriteByte('\n')
		return
	}
	buf.WriteString(key)
	buf.WriteByte('=')
	buf.WriteString(value)
	buf.WriteByte('\n')
}

func envOr(key, fallback string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return fallback
}
