// internal/tests/organization_handler_test.go
package tests

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/dto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/handlers"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/services"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/tests/mocks"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"go.mongodb.org/mongo-driver/v2/bson"
)

func setupOrgRouter(mockSvc *mocks.MockWorkspaceService) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.Default()

	h := handlers.NewWorkspaceHandler(mockSvc)

	v2 := r.Group("/api/v2")
	workspaces := v2.Group("/workspaces")
	workspaces.Use(mocks.MockAuthMiddleware())

	{
		workspaces.GET("", h.List)
		workspaces.POST("", h.Create)

		workspace := workspaces.Group("/:workspaceSlug")
		workspace.Use(mocks.MockRequireOrgAccess())
		{
			workspace.GET("", h.Get)
			workspace.PATCH("", h.Update)
			workspace.DELETE("", h.Delete)
		}
	}

	return r
}

func TestWorkspaceHandler_Create(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	workspace := &domain.Workspace{
		ID:   bson.NewObjectID(),
		Name: "Test Org",
		Slug: "test-workspace",
	}

	// Use mock.Anything for userID since it's generated in middleware
	mockSvc.On("CreateWorkspace", mock.Anything, mock.AnythingOfType("bson.ObjectID"), "Test Org", "test-workspace", mock.AnythingOfType("domain.WorkspaceTier")).
		Return(workspace, nil)

	body := `{"name":"Test Org","slug":"test-workspace"}`
	req := httptest.NewRequest(http.MethodPost, "/api/v2/workspaces", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")

	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusCreated, w.Code)
	assert.Contains(t, w.Body.String(), "workspace created successfully")
	mockSvc.AssertExpectations(t)
}

func TestWorkspaceHandler_List(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	workspaces := []domain.Workspace{
		{ID: bson.NewObjectID(), Name: "Org 1"},
	}

	mockSvc.On("ListWorkspacesByUser", mock.Anything, mock.AnythingOfType("bson.ObjectID")).Return(workspaces, nil)

	req := httptest.NewRequest(http.MethodGet, "/api/v2/workspaces", nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "Org 1")
	mockSvc.AssertExpectations(t)
}

func TestWorkspaceHandler_Get(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	slug := "my-workspace"
	workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: slug, Name: "My Org"}

	mockSvc.On("GetWorkspaceBySlug", mock.Anything, slug).Return(workspace, nil)

	req := httptest.NewRequest(http.MethodGet, "/api/v2/workspaces/my-workspace", nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "My Org")
	mockSvc.AssertExpectations(t)
}

func TestWorkspaceHandler_Update(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	slug := "my-workspace"
	workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: slug, Name: "My Org"}

	mockSvc.On("GetWorkspaceBySlug", mock.Anything, slug).Return(workspace, nil)
	mockSvc.On("UpdateWorkspace", mock.Anything, mock.AnythingOfType("bson.ObjectID"), workspace.ID,
		mock.MatchedBy(func(d dto.UpdateWorkspaceDTO) bool { return d.Name == "Renamed Org" })).
		Return(&domain.Workspace{ID: workspace.ID, Slug: slug, Name: "Renamed Org"}, nil)

	body := `{"name":"Renamed Org"}`
	req := httptest.NewRequest(http.MethodPatch, "/api/v2/workspaces/my-workspace", bytes.NewBufferString(body))
	req.Header.Set("Content-Type", "application/json")

	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "workspace updated successfully")
	assert.Contains(t, w.Body.String(), "Renamed Org")
	mockSvc.AssertExpectations(t)
}

func TestWorkspaceHandler_Delete(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	slug := "my-workspace"
	workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: slug, Name: "My Org"}

	mockSvc.On("GetWorkspaceBySlug", mock.Anything, slug).Return(workspace, nil)
	mockSvc.On("DeleteWorkspaces", mock.Anything, mock.AnythingOfType("bson.ObjectID"), []bson.ObjectID{workspace.ID}).
		Return(nil)

	req := httptest.NewRequest(http.MethodDelete, "/api/v2/workspaces/my-workspace", nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusOK, w.Code)
	assert.Contains(t, w.Body.String(), "workspace deleted successfully")
	mockSvc.AssertExpectations(t)
}

func TestWorkspaceHandler_Delete_NotFound(t *testing.T) {
	mockSvc := new(mocks.MockWorkspaceService)
	router := setupOrgRouter(mockSvc)

	mockSvc.On("GetWorkspaceBySlug", mock.Anything, "missing").
		Return(nil, services.ErrWorkspaceNotFound)

	req := httptest.NewRequest(http.MethodDelete, "/api/v2/workspaces/missing", nil)
	w := httptest.NewRecorder()
	router.ServeHTTP(w, req)

	assert.Equal(t, http.StatusNotFound, w.Code)
	assert.True(t, strings.Contains(w.Body.String(), "workspace not found"))
	mockSvc.AssertExpectations(t)
}
