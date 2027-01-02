package personal

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
)

func newTestPersonalRouter() (*gin.Engine, *Service) {
	gin.SetMode(gin.TestMode)
	svc, _ := newTestPersonalService()
	h := NewHandler(svc)
	r := gin.New()
	v1 := r.Group("/api/personal/v1")
	v1.POST("/auth/register", h.Register)
	v1.POST("/auth/login", h.Login)
	v1.POST("/auth/refresh", h.Refresh)
	v1.POST("/auth/logout", h.Logout)
	v1.GET("/crypto-policy", h.CryptoPolicy)

	authGroup := v1.Group("")
	authGroup.Use(httpapi.Auth(svc.jwt))
	authGroup.GET("/me", h.Me)
	authGroup.PATCH("/me", h.UpdateMe)
	authGroup.POST("/me/password", h.ChangePassword)
	authGroup.GET("/me/vault/kdf", h.GetKDF)
	authGroup.POST("/me/vault/setup", h.SetupVault)
	authGroup.POST("/me/vault/verify", h.VerifyVault)
	authGroup.GET("/me/vault/items", h.ListItems)
	authGroup.POST("/me/vault/items", h.CreateItem)
	authGroup.PUT("/me/vault/items/:itemID", h.UpdateItem)
	authGroup.DELETE("/me/vault/items/:itemID", h.DeleteItem)
	return r, svc
}

func doJSONReq(r http.Handler, method, path, bearer string, body any) *httptest.ResponseRecorder {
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

func TestPersonalHTTPFlow(t *testing.T) {
	r, _ := newTestPersonalRouter()

	// CryptoPolicy
	if rec := doJSONReq(r, http.MethodGet, "/api/personal/v1/crypto-policy", "", nil); rec.Code != http.StatusOK {
		t.Fatalf("crypto-policy: expected 200, got %d", rec.Code)
	}

	// Register
	rec := doJSONReq(r, http.MethodPost, "/api/personal/v1/auth/register", "", map[string]any{
		"email": "jane@example.com", "password": "password123", "displayName": "Jane",
	})
	if rec.Code != http.StatusCreated {
		t.Fatalf("register: expected 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var authRes AuthResult
	_ = json.Unmarshal(rec.Body.Bytes(), &authRes)
	if authRes.AccessToken == "" {
		t.Fatal("expected access token")
	}

	// Cookie scoped to /api/personal/v1/auth
	setCookie := rec.Header().Get("Set-Cookie")
	if !strings.Contains(setCookie, "Path=/api/personal/v1/auth") {
		t.Fatalf("expected scoped refresh cookie path, got %q", setCookie)
	}

	// Setup vault & verify
	recSetup := doJSONReq(r, http.MethodPost, "/api/personal/v1/me/vault/setup", authRes.AccessToken, map[string]any{
		"verificationHash": "hash-123",
		"kdfParams":        domain.KDFParams{Algorithm: "argon2id", Salt: "abcd", Memory: 65536, Iterations: 3, Parallelism: 4},
	})
	if recSetup.Code != http.StatusOK {
		t.Fatalf("setup vault: expected 200, got %d: %s", recSetup.Code, recSetup.Body.String())
	}

	recVerify := doJSONReq(r, http.MethodPost, "/api/personal/v1/me/vault/verify", authRes.AccessToken, map[string]any{
		"verificationHash": "hash-123",
	})
	if recVerify.Code != http.StatusOK {
		t.Fatalf("verify vault: expected 200, got %d", recVerify.Code)
	}

	// Create, list, update, delete item
	recCreate := doJSONReq(r, http.MethodPost, "/api/personal/v1/me/vault/items", authRes.AccessToken, map[string]any{
		"type":   "api_key",
		"name":   "Stripe",
		"secret": domain.Secret{Ciphertext: "ct", IV: "iv", Tag: "tag", Version: 2},
	})
	if recCreate.Code != http.StatusCreated {
		t.Fatalf("create item: expected 201, got %d: %s", recCreate.Code, recCreate.Body.String())
	}
	var createdResp struct {
		Item domain.VaultItem `json:"item"`
	}
	_ = json.Unmarshal(recCreate.Body.Bytes(), &createdResp)
	itemID := createdResp.Item.ID.Hex()

	if recList := doJSONReq(r, http.MethodGet, "/api/personal/v1/me/vault/items", authRes.AccessToken, nil); recList.Code != http.StatusOK {
		t.Fatalf("list items: expected 200, got %d", recList.Code)
	}
	if recUpd := doJSONReq(r, http.MethodPut, "/api/personal/v1/me/vault/items/"+itemID, authRes.AccessToken, map[string]any{
		"type": "api_key", "name": "Stripe Live", "secret": domain.Secret{Ciphertext: "ct2", IV: "iv2", Tag: "tag2", Version: 2},
	}); recUpd.Code != http.StatusOK {
		t.Fatalf("update item: expected 200, got %d", recUpd.Code)
	}
	if recDel := doJSONReq(r, http.MethodDelete, "/api/personal/v1/me/vault/items/"+itemID, authRes.AccessToken, nil); recDel.Code != http.StatusNoContent {
		t.Fatalf("delete item: expected 204, got %d", recDel.Code)
	}

	// UpdateMe rejects javascript: avatar URL
	if recBadAvatar := doJSONReq(r, http.MethodPatch, "/api/personal/v1/me", authRes.AccessToken, map[string]any{
		"avatarUrl": "javascript:alert(1)",
	}); recBadAvatar.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for javascript avatarUrl, got %d", recBadAvatar.Code)
	}

	// Logout
	if recOut := doJSONReq(r, http.MethodPost, "/api/personal/v1/auth/logout", "", map[string]any{"refresh_token": authRes.RefreshToken}); recOut.Code != http.StatusOK {
		t.Fatalf("logout: expected 200, got %d", recOut.Code)
	}
}
