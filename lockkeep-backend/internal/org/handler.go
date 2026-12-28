package org

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type Handler struct {
	svc *Service
}

func NewHandler(svc *Service) *Handler { return &Handler{svc: svc} }

func (h *Handler) ListOrgs(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	orgs, err := h.svc.ListOrgs(c.Request.Context(), profileID)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"organizations": orgs})
}

func (h *Handler) CreateOrg(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in CreateOrgInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	summary, err := h.svc.CreateOrg(c.Request.Context(), profileID, in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, summary)
}

func (h *Handler) GetOrg(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	summary, err := h.svc.GetOrg(c.Request.Context(), profileID, c.Param("orgSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, summary)
}

func (h *Handler) UpdateOrg(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in UpdateOrgInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	org, err := h.svc.UpdateOrg(c.Request.Context(), profileID, c.Param("orgSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, org)
}

func (h *Handler) DeleteOrg(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.DeleteOrg(c.Request.Context(), profileID, c.Param("orgSlug")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListMembers(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	members, err := h.svc.ListMembers(c.Request.Context(), profileID, c.Param("orgSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"members": members})
}

func (h *Handler) AddMember(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in AddMemberInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	member, err := h.svc.AddMember(c.Request.Context(), profileID, c.Param("orgSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, member)
}

func (h *Handler) UpdateMember(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in UpdateMemberInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.UpdateMemberRole(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("profileID"), in); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) RemoveMember(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.RemoveMember(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("profileID")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListProjects(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	projects, err := h.svc.ListProjects(c.Request.Context(), profileID, c.Param("orgSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"projects": projects})
}

func (h *Handler) CreateProject(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in CreateProjectInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	p, err := h.svc.CreateProject(c.Request.Context(), profileID, c.Param("orgSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, p)
}

func (h *Handler) GetProject(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	p, err := h.svc.GetProject(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, p)
}

func (h *Handler) UpdateProject(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in UpdateProjectInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	p, err := h.svc.UpdateProject(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, p)
}

func (h *Handler) DeleteProject(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.DeleteProject(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListSecrets(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	paths, err := h.svc.ListSecrets(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Query("prefix"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"secrets": paths})
}

func (h *Handler) CreateSecret(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in SecretInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CreateSecret(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) GetSecret(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	version, _ := strconv.Atoi(c.Query("version"))
	res, err := h.svc.GetSecret(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"), version)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) UpdateSecret(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in SecretInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.UpdateSecret(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) DeleteSecret(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.DeleteSecret(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListVersions(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	versions, err := h.svc.ListVersions(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"versions": versions})
}

func (h *Handler) RollbackSecret(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in struct {
		Version int `json:"version"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.RollbackSecret(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"), in.Version)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func (h *Handler) DestroySecretVersion(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	ver, err := strconv.Atoi(c.Param("version"))
	if err != nil || ver <= 0 {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid version")
		return
	}
	if err := h.svc.DestroySecretVersion(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"), ver); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) DiffSecretVersions(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	fromVer, _ := strconv.Atoi(c.Query("from"))
	toVer, _ := strconv.Atoi(c.Query("to"))
	diff, err := h.svc.DiffSecretVersions(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("projectSlug"), c.Param("pathID"), fromVer, toVer)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, diff)
}

func (h *Handler) ListAudit(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(c.Query("limit"))
	offset, _ := strconv.Atoi(c.Query("offset"))
	var actorFilter *bson.ObjectID
	if rawActor := strings.TrimSpace(c.Query("actorProfileId")); rawActor != "" {
		id, ok := auth.ObjectID(rawActor)
		if !ok {
			httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid actorProfileId")
			return
		}
		actorFilter = &id
	}
	var fromTime, toTime *time.Time
	if rawFrom := strings.TrimSpace(c.Query("from")); rawFrom != "" {
		t, err := time.Parse(time.RFC3339, rawFrom)
		if err != nil {
			httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid from timestamp")
			return
		}
		fromTime = &t
	}
	if rawTo := strings.TrimSpace(c.Query("to")); rawTo != "" {
		t, err := time.Parse(time.RFC3339, rawTo)
		if err != nil {
			httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid to timestamp")
			return
		}
		toTime = &t
	}
	page, err := h.svc.ListAuditPage(c.Request.Context(), profileID, c.Param("orgSlug"), store.AuditFilter{
		Action:         strings.TrimSpace(c.Query("action")),
		ResourceType:   strings.TrimSpace(c.Query("resourceType")),
		ActorProfileID: actorFilter,
		From:           fromTime,
		To:             toTime,
		Limit:          limit,
		Offset:         offset,
	})
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, page)
}

func (h *Handler) CreateInvite(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in CreateInviteInput
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	res, err := h.svc.CreateInvite(c.Request.Context(), profileID, c.Param("orgSlug"), in)
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (h *Handler) ListInvites(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	invites, err := h.svc.ListInvites(c.Request.Context(), profileID, c.Param("orgSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"invites": invites})
}

func (h *Handler) RevokeInvite(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.RevokeInvite(c.Request.Context(), profileID, c.Param("orgSlug"), c.Param("inviteID")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListPendingInvites(c *gin.Context) {
	_, ok := profile(c)
	if !ok {
		return
	}
	invites, err := h.svc.ListPendingInvites(c.Request.Context(), httpapi.Email(c))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"invites": invites})
}

func (h *Handler) AcceptInvite(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	summary, err := h.svc.AcceptInvite(c.Request.Context(), profileID, httpapi.Email(c), c.Param("token"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, summary)
}

func (h *Handler) DeclineInvite(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	if err := h.svc.DeclineInvite(c.Request.Context(), profileID, httpapi.Email(c), c.Param("token")); err != nil {
		fail(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) TransferOwnership(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	var in struct {
		ProfileID string `json:"profileId"`
	}
	if err := c.ShouldBindJSON(&in); err != nil {
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", "invalid request body")
		return
	}
	if err := h.svc.TransferOwnership(c.Request.Context(), profileID, c.Param("orgSlug"), in.ProfileID); err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"ok": true})
}

func (h *Handler) RewrapOrgSecrets(c *gin.Context) {
	profileID, ok := profile(c)
	if !ok {
		return
	}
	res, err := h.svc.RewrapOrgSecrets(c.Request.Context(), profileID, c.Param("orgSlug"))
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(http.StatusOK, res)
}

func profile(c *gin.Context) (bson.ObjectID, bool) {
	id, ok := auth.ObjectID(httpapi.ProfileID(c))
	if !ok {
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", "invalid profile")
		return bson.ObjectID{}, false
	}
	return id, true
}

func fail(c *gin.Context, err error) {
	switch {
	case errors.Is(err, ErrOrgNotFound), errors.Is(err, ErrProjectNotFound), errors.Is(err, ErrSecretNotFound), errors.Is(err, ErrProfileNotFound), errors.Is(err, ErrTokenNotFound), errors.Is(err, ErrSyncTargetNotFound), errors.Is(err, ErrInviteNotFound):
		httpapi.Fail(c, http.StatusNotFound, "not_found", err.Error())
	case errors.Is(err, ErrUnauthorizedToken):
		httpapi.Fail(c, http.StatusUnauthorized, "unauthorized", err.Error())
	case errors.Is(err, ErrForbidden):
		httpapi.Fail(c, http.StatusForbidden, "forbidden", err.Error())
	case errors.Is(err, ErrConflict):
		httpapi.Fail(c, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, ErrInvalidInput), errors.Is(err, ErrOwnerImmutable), errors.Is(err, ErrVersionDestroyed):
		httpapi.Fail(c, http.StatusBadRequest, "invalid_input", err.Error())
	default:
		log.Printf("org-api internal error: %v", err)
		httpapi.Fail(c, http.StatusInternalServerError, "internal_error", "internal server error")
	}
}
