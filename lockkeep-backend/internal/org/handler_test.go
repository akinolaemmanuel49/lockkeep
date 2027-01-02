package org

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/seal"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

func newTestOrgHTTP() (*gin.Engine, *memOrgRepo, *auth.Manager, bson.ObjectID, bson.ObjectID, string) {
	gin.SetMode(gin.TestMode)
	repo := newMemOrgRepo()
	acc, prof := repo.seedUser("owner@example.com", "Owner")
	ring, _ := seal.New([]byte("0123456789abcdef0123456789abcdef"))
	svc := NewService(repo, ring)
	h := NewHandler(svc)
	jwtMgr := auth.NewManager([]byte("0123456789abcdef0123456789abcdef"), []byte("fedcba9876543210fedcba9876543210"), time.Minute, time.Hour)
	tok, _, _ := jwtMgr.GeneratePair(auth.Claims{AccountID: acc.ID.Hex(), ProfileID: prof.ID.Hex(), Email: acc.Email})

	r := gin.New()
	v1 := r.Group("/api/orgs/v1")
	v1.Use(httpapi.Auth(jwtMgr))
	v1.GET("/invites/pending", h.ListPendingInvites)
	v1.POST("/invites/:token/accept", h.AcceptInvite)
	v1.POST("/invites/:token/decline", h.DeclineInvite)
	v1.GET("/orgs", h.ListOrgs)
	v1.POST("/orgs", h.CreateOrg)
	v1.GET("/orgs/:orgSlug", h.GetOrg)
	v1.PATCH("/orgs/:orgSlug", h.UpdateOrg)
	v1.DELETE("/orgs/:orgSlug", h.DeleteOrg)
	v1.GET("/orgs/:orgSlug/members", h.ListMembers)
	v1.POST("/orgs/:orgSlug/invites", h.CreateInvite)
	v1.GET("/orgs/:orgSlug/invites", h.ListInvites)
	v1.DELETE("/orgs/:orgSlug/invites/:inviteID", h.RevokeInvite)
	v1.GET("/orgs/:orgSlug/projects", h.ListProjects)
	v1.POST("/orgs/:orgSlug/projects", h.CreateProject)
	v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets", h.ListSecrets)
	v1.POST("/orgs/:orgSlug/projects/:projectSlug/secrets", h.CreateSecret)
	v1.PUT("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID", h.UpdateSecret)
	v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/diff", h.DiffSecretVersions)
	v1.POST("/orgs/:orgSlug/projects/:projectSlug/tokens", h.CreateServiceToken)
	v1.GET("/orgs/:orgSlug/projects/:projectSlug/tokens", h.ListServiceTokens)
	v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/tokens/:tokenID", h.RevokeServiceToken)
	v1.GET("/orgs/:orgSlug/audit", h.ListAudit)

	ci := r.Group("/api/orgs/v1/ci")
	ci.GET("/secrets", h.CIExportSecrets)
	ci.PUT("/secrets", h.CISetSecret)

	return r, repo, jwtMgr, acc.ID, prof.ID, tok
}

func orgReq(r http.Handler, method, path, bearer string, body any) *httptest.ResponseRecorder {
	var buf bytes.Buffer
	if body != nil {
		_ = json.NewEncoder(&buf).Encode(body)
	}
	req := httptest.NewRequest(method, path, &buf)
	req.Header.Set("Content-Type", "application/json")
	if bearer != "" {
		req.Header.Set("Authorization", "Bearer "+bearer)
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestOrgHTTPHandlersAndSecurityGuards(t *testing.T) {
	r, repo, jwtMgr, _, _, tok := newTestOrgHTTP()

	// Create org & project
	recOrg := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs", tok, map[string]any{"name": "Acme Corp"})
	if recOrg.Code != http.StatusCreated {
		t.Fatalf("create org: %d %s", recOrg.Code, recOrg.Body.String())
	}
	recProj := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs/acme-corp/projects", tok, map[string]any{"name": "Backend"})
	if recProj.Code != http.StatusCreated {
		t.Fatalf("create project: %d %s", recProj.Code, recProj.Body.String())
	}

	// Reject .. in secret path
	recBadPath := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs/acme-corp/projects/backend/secrets", tok, map[string]any{
		"path": "prod/../secret", "data": map[string]any{"A": "1"},
	})
	if recBadPath.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for '..' path, got %d", recBadPath.Code)
	}

	// Create secret v1, update v2, diff -> triggers secret.diff audit event
	recSec := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs/acme-corp/projects/backend/secrets", tok, map[string]any{
		"path": "prod/api", "data": map[string]any{"API_KEY": "v1"},
	})
	if recSec.Code != http.StatusCreated {
		t.Fatalf("create secret: %d %s", recSec.Code, recSec.Body.String())
	}
	var secView SecretView
	_ = json.Unmarshal(recSec.Body.Bytes(), &secView)

	recUpd := orgReq(r, http.MethodPut, "/api/orgs/v1/orgs/acme-corp/projects/backend/secrets/"+secView.ID, tok, map[string]any{
		"data": map[string]any{"API_KEY": "v2"},
	})
	if recUpd.Code != http.StatusOK {
		t.Fatalf("update secret: %d", recUpd.Code)
	}
	recDiff := orgReq(r, http.MethodGet, "/api/orgs/v1/orgs/acme-corp/projects/backend/secrets/"+secView.ID+"/diff?from=1&to=2", tok, nil)
	if recDiff.Code != http.StatusOK {
		t.Fatalf("diff secret: %d %s", recDiff.Code, recDiff.Body.String())
	}

	// Audit log must record secret.diff
	recAudit := orgReq(r, http.MethodGet, "/api/orgs/v1/orgs/acme-corp/audit?action=secret.diff", tok, nil)
	if recAudit.Code != http.StatusOK || !strings.Contains(recAudit.Body.String(), "secret.diff") {
		t.Fatalf("expected secret.diff in audit log: %d %s", recAudit.Code, recAudit.Body.String())
	}

	// Open invite cannot be declined by random user (403)
	recInv := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs/acme-corp/invites", tok, map[string]any{"role": "developer"})
	if recInv.Code != http.StatusCreated {
		t.Fatalf("create invite: %d %s", recInv.Code, recInv.Body.String())
	}
	var invRes struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(recInv.Body.Bytes(), &invRes)
	otherAcc, otherProf := repo.seedUser("other@example.com", "Other")
	otherTok, _, _ := jwtMgr.GeneratePair(auth.Claims{AccountID: otherAcc.ID.Hex(), ProfileID: otherProf.ID.Hex(), Email: otherAcc.Email})
	recDecline := orgReq(r, http.MethodPost, "/api/orgs/v1/invites/"+invRes.Token+"/decline", otherTok, nil)
	if recDecline.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when declining open invite, got %d", recDecline.Code)
	}

	// Service token + CI export/set
	recSvcTok := orgReq(r, http.MethodPost, "/api/orgs/v1/orgs/acme-corp/projects/backend/tokens", tok, map[string]any{
		"name": "gh-ci", "scope": domain.TokenScopeWrite,
	})
	if recSvcTok.Code != http.StatusCreated {
		t.Fatalf("create token: %d %s", recSvcTok.Code, recSvcTok.Body.String())
	}
	var svcTokRes struct {
		Plaintext string `json:"plaintext"`
	}
	_ = json.Unmarshal(recSvcTok.Body.Bytes(), &svcTokRes)

	recCIExport := orgReq(r, http.MethodGet, "/api/orgs/v1/ci/secrets?format=json", svcTokRes.Plaintext, nil)
	if recCIExport.Code != http.StatusOK || !strings.Contains(recCIExport.Body.String(), "API_KEY") {
		t.Fatalf("ci export: %d %s", recCIExport.Code, recCIExport.Body.String())
	}
}
