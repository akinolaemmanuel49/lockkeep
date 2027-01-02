package personal

import (
	"errors"
	"log"
	"net/http"
	"os"
	"strings"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

const refreshCookie = "lk_refresh"

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) Register(c *gin.Context) {
	var in RegisterInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.Register(c.Request.Context(), in)
	if err != nil {
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, res.RefreshToken)
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) Login(c *gin.Context) {
	var in LoginInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.Login(c.Request.Context(), in)
	if err != nil {
		fail(c, err)
		return
	}
	if !res.MFARequired && res.RefreshToken != "" {
		h.setRefreshCookie(c, res.RefreshToken)
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) LoginMFA(c *gin.Context) {
	var in MFALoginInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CompleteMFALogin(c.Request.Context(), in)
	if err != nil {
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, res.RefreshToken)
	c.JSON(http.StatusOK, res)
}

func (h *Handler) Refresh(c *gin.Context) {
	token := h.extractRefreshToken(c)
	if token == "" {
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", "missing refresh token")
		return
	}
	res, err := h.svc.Refresh(c.Request.Context(), token)
	if err != nil {
		fail(c, err)
		return
	}
	h.setRefreshCookie(c, res.RefreshToken)
	c.JSON(http.StatusOK, res)
}

func (h *Handler) Logout(c *gin.Context) {
	token := h.extractRefreshToken(c)
	if err := h.svc.Logout(c.Request.Context(), token); err != nil {
		fail(c, err)
		return
	}
	h.clearRefreshCookie(c)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) Me(c *gin.Context) {
	accountID, profileID, ok := ids(c)
	if !ok {
		return
	}
	res, err := h.svc.Me(c.Request.Context(), accountID, profileID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) UpdateMe(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	var in UpdateMeInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	profile, err := h.svc.UpdateMe(c.Request.Context(), profileID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"profile": profile})
}

func (h *Handler) ChangePassword(c *gin.Context) {
	accountID, _, ok := ids(c)
	if !ok {
		return
	}
	var in ChangePasswordInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.ChangePassword(c.Request.Context(), accountID, in); err != nil {
		fail(c, err)
		return
	}
	h.clearRefreshCookie(c)
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) SetupMFA(c *gin.Context) {
	accountID, _, ok := ids(c)
	if !ok {
		return
	}
	res, err := h.svc.SetupMFA(c.Request.Context(), accountID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) EnableMFA(c *gin.Context) {
	accountID, _, ok := ids(c)
	if !ok {
		return
	}
	var in EnableMFAInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.EnableMFA(c.Request.Context(), accountID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) DisableMFA(c *gin.Context) {
	accountID, _, ok := ids(c)
	if !ok {
		return
	}
	var in DisableMFAInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.DisableMFA(c.Request.Context(), accountID, in); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) RegenerateRecoveryCodes(c *gin.Context) {
	accountID, _, ok := ids(c)
	if !ok {
		return
	}
	var in DisableMFAInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	codes, err := h.svc.RegenerateRecoveryCodes(c.Request.Context(), accountID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"recoveryCodes": codes})
}

func (h *Handler) GetKDF(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	kdf, err := h.svc.GetKDF(c.Request.Context(), profileID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, kdf)
}

func (h *Handler) SetupVault(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	var in SetupVaultInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.SetupVault(c.Request.Context(), profileID, in); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) RotateVault(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	var in RotateVaultInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.RotateVault(c.Request.Context(), profileID, in); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) VerifyVault(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	var in struct {
		VerificationHash string `json:"verificationHash"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.VerifyVault(c.Request.Context(), profileID, in.VerificationHash)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) ListItems(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	items, err := h.svc.ListItems(c.Request.Context(), profileID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) CreateItem(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	var in ItemInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	item, err := h.svc.CreateItem(c.Request.Context(), profileID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"item": item})
}

func (h *Handler) GetItem(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	itemID, ok := auth.ObjectID(c.Param("itemID"))
	if !ok {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid item id")
		return
	}
	item, err := h.svc.GetItem(c.Request.Context(), profileID, itemID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"item": item})
}

func (h *Handler) UpdateItem(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	itemID, ok := auth.ObjectID(c.Param("itemID"))
	if !ok {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid item id")
		return
	}
	var in ItemInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	item, err := h.svc.UpdateItem(c.Request.Context(), profileID, itemID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"item": item})
}

func (h *Handler) DeleteItem(c *gin.Context) {
	_, profileID, ok := ids(c)
	if !ok {
		return
	}
	itemID, ok := auth.ObjectID(c.Param("itemID"))
	if !ok {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid item id")
		return
	}
	if err := h.svc.DeleteItem(c.Request.Context(), profileID, itemID); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// CryptoPolicy is public: clients need KDF defaults before they have a session.
func (h *Handler) CryptoPolicy(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"version": 1,
		"kdfParams": domain.KDFParams{
			Algorithm: "argon2id", Memory: 65536, Iterations: 3, Parallelism: 4,
		},
	})
}

func (h *Handler) extractRefreshToken(c *gin.Context) string {
	if token, err := c.Cookie(refreshCookie); err == nil && token != "" {
		return token
	}
	var body struct {
		RefreshToken string `json:"refresh_token"`
	}
	_ = c.ShouldBindJSON(&body)
	return strings.TrimSpace(body.RefreshToken)
}

func (h *Handler) setRefreshCookie(c *gin.Context, token string) {
	secure := os.Getenv("LOCKKEEP_ENV") == "production" || strings.HasPrefix(c.Request.Header.Get("X-Forwarded-Proto"), "https") || c.Request.TLS != nil
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(refreshCookie, token, 7*24*60*60, "/api/personal/v1/auth", "", secure, true)
}

func (h *Handler) clearRefreshCookie(c *gin.Context) {
	secure := os.Getenv("LOCKKEEP_ENV") == "production" || strings.HasPrefix(c.Request.Header.Get("X-Forwarded-Proto"), "https") || c.Request.TLS != nil
	c.SetSameSite(http.SameSiteLaxMode)
	c.SetCookie(refreshCookie, "", -1, "/api/personal/v1/auth", "", secure, true)
}

func ids(c *gin.Context) (bson.ObjectID, bson.ObjectID, bool) {
	accountID, ok := auth.ObjectID(httpapi.AccountID(c))
	if !ok {
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", "invalid account")
		return bson.ObjectID{}, bson.ObjectID{}, false
	}
	profileID, ok := auth.ObjectID(httpapi.ProfileID(c))
	if !ok {
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", "invalid profile")
		return bson.ObjectID{}, bson.ObjectID{}, false
	}
	return accountID, profileID, true
}

func fail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrEmailTaken):
		httpapi.Fail(c, http.StatusConflict, "email_taken", err.Error())
	case errors.Is(err, ErrInvalidCredentials):
		httpapi.Fail(c, http.StatusUnauthorized, "invalid_credentials", err.Error())
	case errors.Is(err, ErrInvalidVaultPass):
		httpapi.Fail(c, http.StatusUnauthorized, "invalid_vault_password", err.Error())
	case errors.Is(err, ErrInvalidMFACode):
		httpapi.Fail(c, http.StatusUnauthorized, "invalid_mfa_code", err.Error())
	case errors.Is(err, ErrUnauthorized):
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrNotFound):
		httpapi.Fail(c, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrVaultNotSetup):
		httpapi.Fail(c, http.StatusConflict, "vault_not_setup", err.Error())
	case errors.Is(err, ErrVaultAlreadyExists):
		httpapi.Fail(c, http.StatusConflict, "vault_already_exists", err.Error())
	case errors.Is(err, ErrMFAAlreadyEnabled):
		httpapi.Fail(c, http.StatusConflict, "mfa_already_enabled", err.Error())
	case errors.Is(err, ErrMFANotEnabled):
		httpapi.Fail(c, http.StatusConflict, "mfa_not_enabled", err.Error())
	case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrPasswordTooShort):
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", err.Error())
	default:
		log.Printf("personal-api internal error: %v", err)
		httpapi.Fail(c, http.StatusInternalServerError, "internal_error", "internal server error")
	}
}
