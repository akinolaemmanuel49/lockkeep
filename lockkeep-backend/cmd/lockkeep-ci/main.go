// Command lockkeep-ci pulls and sets LockKeep organization env vars and
// secrets in CI/CD pipelines or local shells.
package main

import (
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

const defaultAPIURL = "http://localhost:8001/api/orgs/v1"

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
  lockkeep-ci export [--api-url URL] [--token TOKEN] [--prefix PATH] [--format json|dotenv|shell|github-env]
  lockkeep-ci github-env [--api-url URL] [--token TOKEN] [--prefix PATH]
  lockkeep-ci run [--api-url URL] [--token TOKEN] [--prefix PATH] -- <command> [args...]
  lockkeep-ci set [--api-url URL] [--token TOKEN] --path PATH [--secret K=V]... [--env K=V]... [--merge]

Environment:
  LOCKKEEP_API_URL   Base org API URL (default: http://localhost:8001/api/orgs/v1)
  LOCKKEEP_TOKEN     Project service token (lk_svc_...)`)
}

func cmdExport(args []string) error {
	fs := flag.NewFlagSet("export", flag.ExitOnError)
	apiURL := fs.String("api-url", envOr("LOCKKEEP_API_URL", defaultAPIURL), "org API base URL")
	token := fs.String("token", os.Getenv("LOCKKEEP_TOKEN"), "service token")
	prefix := fs.String("prefix", "", "path prefix filter")
	format := fs.String("format", "dotenv", "output format (json, dotenv, shell, github-env)")
	_ = fs.Parse(args)

	raw, err := fetchSecretsRaw(*apiURL, *token, *prefix, *format)
	if err != nil {
		return err
	}
	_, err = os.Stdout.Write(raw)
	return err
}

func cmdGitHubEnv(args []string) error {
	fs := flag.NewFlagSet("github-env", flag.ExitOnError)
	apiURL := fs.String("api-url", envOr("LOCKKEEP_API_URL", defaultAPIURL), "org API base URL")
	token := fs.String("token", os.Getenv("LOCKKEEP_TOKEN"), "service token")
	prefix := fs.String("prefix", "", "path prefix filter")
	_ = fs.Parse(args)

	res, err := fetchSecretsJSON(*apiURL, *token, *prefix)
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
	apiURL := fs.String("api-url", envOr("LOCKKEEP_API_URL", defaultAPIURL), "org API base URL")
	token := fs.String("token", os.Getenv("LOCKKEEP_TOKEN"), "service token")
	prefix := fs.String("prefix", "", "path prefix filter")
	_ = fs.Parse(args)

	cmdArgs := fs.Args()
	if len(cmdArgs) == 0 {
		return fmt.Errorf("missing command after --")
	}

	res, err := fetchSecretsJSON(*apiURL, *token, *prefix)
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
	apiURL := fs.String("api-url", envOr("LOCKKEEP_API_URL", defaultAPIURL), "org API base URL")
	token := fs.String("token", os.Getenv("LOCKKEEP_TOKEN"), "service token")
	path := fs.String("path", "", "target secret path")
	merge := fs.Bool("merge", false, "merge keys into existing path version")
	var secrets, envs stringList
	fs.Var(&secrets, "secret", "secret key=value pair (repeatable)")
	fs.Var(&envs, "env", "plain env key=value pair (repeatable)")
	_ = fs.Parse(args)

	if strings.TrimSpace(*path) == "" {
		return fmt.Errorf("--path is required")
	}
	if strings.TrimSpace(*token) == "" {
		return fmt.Errorf("LOCKKEEP_TOKEN or --token is required")
	}

	data := make(map[string]any)
	keyTypes := make(map[string]string)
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
		return fmt.Errorf("at least one --secret or --env pair is required")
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

	endpoint := strings.TrimRight(*apiURL, "/") + "/ci/secrets"
	req, err := http.NewRequest(http.MethodPut, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(*token))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	fmt.Println(string(body))
	return nil
}

func fetchSecretsJSON(apiURL, token, prefix string) (*exportResponse, error) {
	raw, err := fetchSecretsRaw(apiURL, token, prefix, "json")
	if err != nil {
		return nil, err
	}
	var res exportResponse
	if err := json.Unmarshal(raw, &res); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}
	return &res, nil
}

func fetchSecretsRaw(apiURL, token, prefix, format string) ([]byte, error) {
	if strings.TrimSpace(token) == "" {
		return nil, fmt.Errorf("LOCKKEEP_TOKEN or --token is required")
	}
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

	req, err := http.NewRequest(http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(token))

	client := &http.Client{Timeout: 30 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return body, nil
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
