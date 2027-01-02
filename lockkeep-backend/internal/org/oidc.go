package org

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rsa"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/golang-jwt/jwt/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
)

const (
	oidcTokenPrefix      = "lk_oidc_"
	defaultGitHubIssuer  = "https://token.actions.githubusercontent.com"
	defaultGitHubJWKSURL = "https://token.actions.githubusercontent.com/.well-known/jwks"
	defaultOIDCTTL       = 900 // 15 minutes
)

type CreateOIDCPolicyInput struct {
	Name          string            `json:"name"`
	Issuer        string            `json:"issuer"`
	Audience      string            `json:"audience"`
	Repository    string            `json:"repository"`
	RefPattern    string            `json:"refPattern"`
	Environment   string            `json:"environment"`
	Scope         domain.TokenScope `json:"scope"`
	PathPrefixes  []string          `json:"pathPrefixes"`
	MaxTTLSeconds int               `json:"maxTtlSeconds"`
}

type OIDCExchangeInput struct {
	Org     string `json:"org"`
	Project string `json:"project"`
	Token   string `json:"token"`
}

type OIDCExchangeResult struct {
	Token     string            `json:"token"`
	Scope     domain.TokenScope `json:"scope"`
	ExpiresAt time.Time         `json:"expiresAt"`
	PolicyID  string            `json:"policyId"`
}

type ephemeralCIClaims struct {
	Purpose      string            `json:"purpose"`
	OrgID        string            `json:"orgId"`
	ProjectID    string            `json:"projectId"`
	PolicyID     string            `json:"policyId"`
	Scope        domain.TokenScope `json:"scope"`
	PathPrefixes []string          `json:"pathPrefixes,omitempty"`
	jwt.RegisteredClaims
}

type githubOIDCClaims struct {
	Repository  string `json:"repository"`
	Ref         string `json:"ref"`
	Environment string `json:"environment"`
	jwt.RegisteredClaims
}

type jwkDoc struct {
	Kid string `json:"kid"`
	Kty string `json:"kty"`
	Alg string `json:"alg"`
	Use string `json:"use"`
	N   string `json:"n"`
	E   string `json:"e"`
	Crv string `json:"crv"`
	X   string `json:"x"`
	Y   string `json:"y"`
}

type jwksCache struct {
	mu        sync.Mutex
	keys      map[string]any
	fetchedAt time.Time
	client    *http.Client
}

func newJWKSCache() *jwksCache {
	return &jwksCache{
		keys:   make(map[string]any),
		client: &http.Client{Timeout: 10 * time.Second},
	}
}

func (c *jwksCache) getKey(ctx context.Context, jwksURL, kid string) (any, error) {
	c.mu.Lock()
	if time.Since(c.fetchedAt) < 5*time.Minute {
		if k, ok := c.keys[kid]; ok {
			c.mu.Unlock()
			return k, nil
		}
		if time.Since(c.fetchedAt) < 30*time.Second {
			c.mu.Unlock()
			return nil, fmt.Errorf("unknown OIDC signing key %q", kid)
		}
	}
	c.mu.Unlock()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, jwksURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := c.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("jwks fetch returned HTTP %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, err
	}
	var payload struct {
		Keys []jwkDoc `json:"keys"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, err
	}

	parsed := make(map[string]any, len(payload.Keys))
	for _, k := range payload.Keys {
		pub, err := parseJWK(k)
		if err == nil && k.Kid != "" {
			parsed[k.Kid] = pub
		}
	}

	c.mu.Lock()
	c.keys = parsed
	c.fetchedAt = time.Now()
	c.mu.Unlock()

	if pub, ok := parsed[kid]; ok {
		return pub, nil
	}
	return nil, errors.New("matching JWKS key not found")
}

func parseJWK(k jwkDoc) (any, error) {
	switch k.Kty {
	case "RSA":
		nb, err := base64.RawURLEncoding.DecodeString(k.N)
		if err != nil {
			return nil, err
		}
		eb, err := base64.RawURLEncoding.DecodeString(k.E)
		if err != nil {
			return nil, err
		}
		n := new(big.Int).SetBytes(nb)
		e := int(new(big.Int).SetBytes(eb).Int64())
		if e <= 0 {
			return nil, errors.New("invalid RSA exponent")
		}
		return &rsa.PublicKey{N: n, E: e}, nil
	case "EC":
		xb, err := base64.RawURLEncoding.DecodeString(k.X)
		if err != nil {
			return nil, err
		}
		yb, err := base64.RawURLEncoding.DecodeString(k.Y)
		if err != nil {
			return nil, err
		}
		var curve elliptic.Curve
		switch k.Crv {
		case "P-256":
			curve = elliptic.P256()
		case "P-384":
			curve = elliptic.P384()
		default:
			return nil, errors.New("unsupported EC curve")
		}
		return &ecdsa.PublicKey{
			Curve: curve,
			X:     new(big.Int).SetBytes(xb),
			Y:     new(big.Int).SetBytes(yb),
		}, nil
	default:
		return nil, errors.New("unsupported JWK type")
	}
}

func (s *Service) ListOIDCPolicies(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string) ([]domain.OIDCTrustPolicy, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	policies, err := s.store.ListOIDCPoliciesByProject(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	if policies == nil {
		policies = []domain.OIDCTrustPolicy{}
	}
	return policies, nil
}

func (s *Service) CreateOIDCPolicy(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug string, in CreateOIDCPolicyInput) (*domain.OIDCTrustPolicy, error) {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return nil, err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrProjectNotFound
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Repository = strings.TrimSpace(in.Repository)
	in.Audience = strings.TrimSpace(in.Audience)
	in.Issuer = strings.TrimSpace(in.Issuer)
	if in.Issuer == "" {
		in.Issuer = defaultGitHubIssuer
	}
	if in.Audience == "" {
		in.Audience = "lockkeep"
	}
	if in.Name == "" || !validOwnerRepo(in.Repository) {
		return nil, ErrInvalidInput
	}
	scope := in.Scope
	if scope == "" {
		scope = domain.TokenScopeRead
	}
	if !scope.Valid() {
		return nil, ErrInvalidInput
	}
	ttl := in.MaxTTLSeconds
	if ttl <= 0 {
		ttl = defaultOIDCTTL
	}
	if ttl > 3600 {
		ttl = 3600
	}

	policy := &domain.OIDCTrustPolicy{
		ID:             bson.NewObjectID(),
		OrganizationID: org.ID,
		ProjectID:      p.ID,
		Name:           in.Name,
		Issuer:         in.Issuer,
		Audience:       in.Audience,
		Repository:     in.Repository,
		RefPattern:     strings.TrimSpace(in.RefPattern),
		Environment:    strings.TrimSpace(in.Environment),
		Scope:          scope,
		PathPrefixes:   normalizePathPrefixes(in.PathPrefixes),
		MaxTTLSeconds:  ttl,
		CreatedBy:      profileID,
		CreatedAt:      time.Now(),
	}
	if err := s.store.CreateOIDCPolicy(ctx, policy); err != nil {
		return nil, err
	}
	s.audit(ctx, &org.ID, &profileID, "oidc_policy.create", "oidc_policy", policy.ID.Hex(), bson.M{
		"project":    p.Slug,
		"repository": policy.Repository,
	})
	return policy, nil
}

func (s *Service) DeleteOIDCPolicy(ctx context.Context, profileID bson.ObjectID, orgSlug, projectSlug, policyID string) error {
	org, _, err := s.actor(ctx, profileID, orgSlug, domain.PermProjectManage)
	if err != nil {
		return err
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return err
	}
	if p == nil {
		return ErrProjectNotFound
	}
	id, ok := objectID(policyID)
	if !ok {
		return ErrInvalidInput
	}
	policy, err := s.store.FindOIDCPolicyByID(ctx, id, p.ID)
	if err != nil {
		return err
	}
	if policy == nil {
		return ErrTokenNotFound
	}
	if err := s.store.DeleteOIDCPolicy(ctx, policy.ID); err != nil {
		return err
	}
	s.audit(ctx, &org.ID, &profileID, "oidc_policy.delete", "oidc_policy", policy.ID.Hex(), bson.M{
		"project":    p.Slug,
		"repository": policy.Repository,
	})
	return nil
}

func (s *Service) ExchangeOIDC(ctx context.Context, in OIDCExchangeInput) (*OIDCExchangeResult, error) {
	if len(s.jwtSecret) == 0 {
		return nil, ErrUnauthorizedToken
	}
	orgSlug := strings.ToLower(strings.TrimSpace(in.Org))
	projectSlug := strings.ToLower(strings.TrimSpace(in.Project))
	rawJWT := strings.TrimSpace(in.Token)
	if orgSlug == "" || projectSlug == "" || rawJWT == "" {
		return nil, ErrInvalidInput
	}

	org, err := s.store.FindOrganizationBySlug(ctx, orgSlug)
	if err != nil {
		return nil, err
	}
	if org == nil {
		return nil, ErrUnauthorizedToken
	}
	p, err := s.store.FindProjectBySlug(ctx, org.ID, projectSlug)
	if err != nil {
		return nil, err
	}
	if p == nil {
		return nil, ErrUnauthorizedToken
	}
	policies, err := s.store.ListOIDCPoliciesByProject(ctx, p.ID)
	if err != nil {
		return nil, err
	}
	if len(policies) == 0 {
		return nil, ErrUnauthorizedToken
	}

	var claims githubOIDCClaims
	token, err := jwt.ParseWithClaims(rawJWT, &claims, func(t *jwt.Token) (any, error) {
		switch t.Method.(type) {
		case *jwt.SigningMethodRSA, *jwt.SigningMethodECDSA:
		default:
			return nil, errors.New("unexpected OIDC signing method")
		}
		kid, _ := t.Header["kid"].(string)
		if kid == "" {
			return nil, errors.New("missing kid in OIDC token")
		}
		return s.jwks.getKey(ctx, s.jwksURL, kid)
	}, jwt.WithExpirationRequired(), jwt.WithValidMethods([]string{"RS256", "RS384", "RS512", "ES256", "ES384"}))
	if err != nil || !token.Valid {
		return nil, ErrUnauthorizedToken
	}

	var matched *domain.OIDCTrustPolicy
	for i := range policies {
		if matchOIDCPolicy(&policies[i], &claims) {
			matched = &policies[i]
			break
		}
	}
	if matched == nil {
		return nil, ErrForbidden
	}

	ttl := time.Duration(matched.MaxTTLSeconds) * time.Second
	if ttl <= 0 {
		ttl = defaultOIDCTTL * time.Second
	}
	now := time.Now()
	expiresAt := now.Add(ttl)
	ephemeral := ephemeralCIClaims{
		Purpose:      "ci_oidc",
		OrgID:        org.ID.Hex(),
		ProjectID:    p.ID.Hex(),
		PolicyID:     matched.ID.Hex(),
		Scope:        matched.Scope,
		PathPrefixes: matched.PathPrefixes,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   claims.Repository,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(expiresAt),
		},
	}
	signed, err := jwt.NewWithClaims(jwt.SigningMethodHS256, ephemeral).SignedString(s.jwtSecret)
	if err != nil {
		return nil, err
	}

	s.audit(ctx, &org.ID, nil, "ci.oidc_exchange", "oidc_policy", matched.ID.Hex(), bson.M{
		"project":    p.Slug,
		"repository": claims.Repository,
		"ref":        claims.Ref,
	})
	return &OIDCExchangeResult{
		Token:     oidcTokenPrefix + signed,
		Scope:     matched.Scope,
		ExpiresAt: expiresAt,
		PolicyID:  matched.ID.Hex(),
	}, nil
}

func matchOIDCPolicy(policy *domain.OIDCTrustPolicy, claims *githubOIDCClaims) bool {
	if !strings.EqualFold(strings.TrimSpace(claims.Issuer), strings.TrimSpace(policy.Issuer)) {
		return false
	}
	audOK := false
	for _, a := range claims.Audience {
		if a == policy.Audience {
			audOK = true
			break
		}
	}
	if !audOK {
		return false
	}
	if !strings.EqualFold(claims.Repository, policy.Repository) {
		return false
	}
	if policy.Environment != "" && !strings.EqualFold(claims.Environment, policy.Environment) {
		return false
	}
	if policy.RefPattern != "" && !matchGlob(policy.RefPattern, claims.Ref) {
		return false
	}
	return true
}

func matchGlob(pattern, value string) bool {
	if strings.HasSuffix(pattern, "*") {
		return strings.HasPrefix(value, strings.TrimSuffix(pattern, "*"))
	}
	return pattern == value
}

func (s *Service) validateEphemeralOIDCToken(ctx context.Context, rawToken string) (*domain.ServiceToken, *domain.Organization, *domain.Project, error) {
	rawJWT := strings.TrimPrefix(rawToken, oidcTokenPrefix)
	var claims ephemeralCIClaims
	token, err := jwt.ParseWithClaims(rawJWT, &claims, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return s.jwtSecret, nil
	})
	if err != nil || !token.Valid || claims.Purpose != "ci_oidc" {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	orgID, ok := objectID(claims.OrgID)
	if !ok {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	projectID, ok := objectID(claims.ProjectID)
	if !ok {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	org, err := s.store.FindOrganizationByID(ctx, orgID)
	if err != nil || org == nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	p, err := s.store.FindProjectByID(ctx, projectID, org.ID)
	if err != nil || p == nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	policyID, ok := objectID(claims.PolicyID)
	if !ok {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	policy, err := s.store.FindOIDCPolicyByID(ctx, policyID, p.ID)
	if err != nil || policy == nil {
		return nil, nil, nil, ErrUnauthorizedToken
	}
	tok := &domain.ServiceToken{
		ID:             policyID,
		OrganizationID: org.ID,
		ProjectID:      p.ID,
		Name:           "oidc:" + claims.Subject,
		Scope:          claims.Scope,
		PathPrefixes:   claims.PathPrefixes,
		CreatedBy:      org.CreatedByProfileID,
	}
	return tok, org, p, nil
}
