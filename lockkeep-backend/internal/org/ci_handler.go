package org

import (
	"net/http"
	"strings"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/gin-gonic/gin"
)

func (h *Handler) ListServiceTokens(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	tokens, err := h.svc.ListServiceTokens(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"tokens": tokens})
}

func (h *Handler) CreateServiceToken(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in CreateServiceTokenInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CreateServiceToken(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) RevokeServiceToken(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.RevokeServiceToken(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("tokenID")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListSyncTargets(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	targets, err := h.svc.ListSyncTargets(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"targets": targets})
}

func (h *Handler) CreateSyncTarget(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in CreateSyncTargetInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CreateSyncTarget(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) UpdateSyncTarget(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in UpdateSyncTargetInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.UpdateSyncTarget(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("targetID"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) DeleteSyncTarget(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.DeleteSyncTarget(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("targetID")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) RunSyncTarget(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	res, err := h.svc.RunSyncTarget(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("targetID"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) CIExportSecrets(c *gin.Context) {
	token, ok := bearerToken(c)
	if !ok {
		return
	}
	res, err := h.svc.CIExportSecrets(c.Request.Context(), token, c.Query("prefix"))
	if err != nil {
		fail(c, err)
		return
	}
	switch strings.ToLower(strings.TrimSpace(c.Query("format"))) {
	case "", "json":
		c.JSON(http.StatusOK, res)
	case "dotenv":
		c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(FormatDotenv(res.Entries)))
	case "shell":
		c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(FormatShell(res.Entries)))
	case "github-env":
		c.Data(http.StatusOK, "text/plain; charset=utf-8", []byte(FormatGitHubEnv(res.Entries)))
	default:
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "unsupported format")
	}
}

func (h *Handler) CISetSecret(c *gin.Context) {
	token, ok := bearerToken(c)
	if !ok {
		return
	}
	var in CISetSecretInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CISetSecret(c.Request.Context(), token, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func bearerToken(c *gin.Context) (string, bool) {
	h := c.GetHeader("Authorization")
	const prefix = "Bearer "
	if !strings.HasPrefix(h, prefix) || len(h) <= len(prefix) {
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", "missing service token")
		return "", false
	}
	return strings.TrimSpace(h[len(prefix):]), true
}
