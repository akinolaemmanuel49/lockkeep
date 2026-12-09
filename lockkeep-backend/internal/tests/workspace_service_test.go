// internal/tests/organization_service_test.go
package tests

import (
	"context"
	"testing"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/dto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/services"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/tests/mocks"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"go.mongodb.org/mongo-driver/v2/bson"
)

func newTestWorkspaceService() (*services.WorkspaceService, *mocks.MockWorkspaceRepository, *mocks.MockMembershipRepository) {
	workspaceRepo := new(mocks.MockWorkspaceRepository)
	membershipRepo := new(mocks.MockMembershipRepository)

	svc := services.NewWorkspaceService(workspaceRepo, membershipRepo)

	return svc, workspaceRepo, membershipRepo
}

func TestWorkspaceService_CreateWorkspace(t *testing.T) {

	t.Run("successful creation", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		name := "Test Workspace"
		slug := "test-workspace"

		workspaceRepo.On("FindBySlug", mock.Anything, slug).Return(nil, nil)
		workspaceRepo.On("FindByMember", mock.Anything, userID).Return([]domain.Workspace{}, nil)
		workspaceRepo.On("Create", mock.Anything, mock.AnythingOfType("*domain.Workspace")).Return(nil)
		membershipRepo.On("Create", mock.Anything, mock.AnythingOfType("*domain.Membership")).Return(nil)

		workspace, err := svc.CreateWorkspace(context.Background(), userID, name, slug, domain.WorkspaceTierPro)

		assert.NoError(t, err)
		assert.NotNil(t, workspace)
		assert.Equal(t, name, workspace.Name)
		assert.Equal(t, slug, workspace.Slug)
		assert.Equal(t, userID, workspace.OwnerID)
		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})

	t.Run("slug already taken", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		userID := bson.NewObjectID()
		slug := "taken-slug"

		existing := &domain.Workspace{ID: bson.NewObjectID(), Slug: slug}

		workspaceRepo.On("FindBySlug", mock.Anything, slug).Return(existing, nil)
		workspaceRepo.On("FindByMember", mock.Anything, userID).Return([]domain.Workspace{}, nil)

		_, err := svc.CreateWorkspace(context.Background(), userID, "Test", slug, domain.WorkspaceTierPro)

		assert.ErrorIs(t, err, services.ErrWorkspaceSlugTaken)
		workspaceRepo.AssertExpectations(t)
	})
}

func TestWorkspaceService_GetWorkspaceBySlug(t *testing.T) {

	t.Run("success", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		slug := "my-workspace"
		workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: slug, Name: "My Workspace"}

		workspaceRepo.On("FindBySlug", mock.Anything, slug).Return(workspace, nil)

		result, err := svc.GetWorkspaceBySlug(context.Background(), slug)

		assert.NoError(t, err)
		assert.Equal(t, workspace.ID, result.ID)
		workspaceRepo.AssertExpectations(t)
	})

	t.Run("not found", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		slug := "missing-workspace"
		workspaceRepo.On("FindBySlug", mock.Anything, slug).Return(nil, nil)

		_, err := svc.GetWorkspaceBySlug(context.Background(), slug)

		assert.ErrorIs(t, err, services.ErrWorkspaceNotFound)
		workspaceRepo.AssertExpectations(t)
	})
}

func TestWorkspaceService_ListWorkspacesByUser(t *testing.T) {
	t.Run("success", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaces := []domain.Workspace{
			{ID: bson.NewObjectID(), Name: "Workspace 1"},
			{ID: bson.NewObjectID(), Name: "Workspace 2"},
		}

		workspaceRepo.On("FindByMember", mock.Anything, userID).Return(workspaces, nil)

		result, err := svc.ListWorkspacesByUser(context.Background(), userID)

		assert.NoError(t, err)
		assert.Len(t, result, 2)
		workspaceRepo.AssertExpectations(t)
	})
}

func TestWorkspaceService_UpdateWorkspace(t *testing.T) {
	t.Run("successful name update by owner", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaceID := bson.NewObjectID()

		workspace := &domain.Workspace{
			ID:      workspaceID,
			Slug:    "my-workspace",
			Name:    "Old Name",
			OwnerID: userID,
		}

		membership := &domain.Membership{
			UserID: userID,
			RoleID: domain.RoleWorkspaceOwner,
		}

		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(workspace, nil)
		membershipRepo.On("FindByUserAndWorkspace", mock.Anything, userID, workspaceID).Return(membership, nil)
		workspaceRepo.On("Update", mock.Anything, workspaceID, mock.AnythingOfType("domain.Workspace")).Return(nil)

		updated, err := svc.UpdateWorkspace(context.Background(), userID, workspaceID, dto.UpdateWorkspaceDTO{
			Name: "Updated Workspace",
		})

		assert.NoError(t, err)
		assert.Equal(t, "Updated Workspace", updated.Name)
		assert.Equal(t, "my-workspace", updated.Slug)

		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})

	t.Run("successful slug change (unique)", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaceID := bson.NewObjectID()

		workspace := &domain.Workspace{
			ID:      workspaceID,
			Slug:    "old-slug",
			Name:    "My Workspace",
			OwnerID: userID,
		}

		membership := &domain.Membership{
			UserID: userID,
			RoleID: domain.RoleWorkspaceAdmin,
		}

		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(workspace, nil)
		workspaceRepo.On("FindBySlug", mock.Anything, "new-slug").Return(nil, nil)
		membershipRepo.On("FindByUserAndWorkspace", mock.Anything, userID, workspaceID).Return(membership, nil)
		workspaceRepo.On("Update", mock.Anything, workspaceID, mock.AnythingOfType("domain.Workspace")).Return(nil)

		updated, err := svc.UpdateWorkspace(context.Background(), userID, workspaceID, dto.UpdateWorkspaceDTO{
			Slug: "new-slug",
		})

		assert.NoError(t, err)
		assert.Equal(t, "new-slug", updated.Slug)
		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})

	t.Run("slug already taken", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaceID := bson.NewObjectID()

		workspace := &domain.Workspace{ID: workspaceID, Slug: "my-workspace", OwnerID: userID}
		existing := &domain.Workspace{ID: bson.NewObjectID(), Slug: "new-slug"}

		membership := &domain.Membership{
			UserID: userID,
			RoleID: domain.RoleWorkspaceOwner,
		}

		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(workspace, nil)
		workspaceRepo.On("FindBySlug", mock.Anything, "new-slug").Return(existing, nil)
		membershipRepo.On("FindByUserAndWorkspace", mock.Anything, userID, workspaceID).Return(membership, nil)

		_, err := svc.UpdateWorkspace(context.Background(), userID, workspaceID, dto.UpdateWorkspaceDTO{
			Slug: "new-slug",
		})

		assert.ErrorIs(t, err, services.ErrWorkspaceSlugTaken)
		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})

	t.Run("insufficient permissions", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaceID := bson.NewObjectID()

		workspace := &domain.Workspace{ID: workspaceID, Slug: "my-workspace"}

		membership := &domain.Membership{
			UserID: userID,
			RoleID: domain.RoleTeamUser,
		}

		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(workspace, nil)
		membershipRepo.On("FindByUserAndWorkspace", mock.Anything, userID, workspaceID).
			Return(membership, nil)

		_, err := svc.UpdateWorkspace(context.Background(), userID, workspaceID, dto.UpdateWorkspaceDTO{
			Name: "New Name",
		})

		assert.ErrorIs(t, err, services.ErrEntityHasInvalidRoles)

		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})

	t.Run("empty update rejected", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspaceID := bson.NewObjectID()

		workspace := &domain.Workspace{ID: workspaceID, Slug: "my-workspace", OwnerID: userID}
		membership := &domain.Membership{
			UserID: userID,
			RoleID: domain.RoleWorkspaceOwner,
		}

		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(workspace, nil)
		membershipRepo.On("FindByUserAndWorkspace", mock.Anything, userID, workspaceID).Return(membership, nil)

		_, err := svc.UpdateWorkspace(context.Background(), userID, workspaceID, dto.UpdateWorkspaceDTO{})

		assert.ErrorIs(t, err, services.ErrInvalidWorkspaceUpdate)
		workspaceRepo.AssertExpectations(t)
		membershipRepo.AssertExpectations(t)
	})
}

func TestWorkspaceService_DeleteWorkspaces(t *testing.T) {
	t.Run("successful delete by owner", func(t *testing.T) {
		svc, workspaceRepo, membershipRepo := newTestWorkspaceService()

		userID := bson.NewObjectID()
		workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: "my-workspace", OwnerID: userID}

		workspaceRepo.On("FindByID", mock.Anything, workspace.ID).Return(workspace, nil)
		workspaceRepo.On("Delete", mock.Anything, workspace.ID).Return(nil)
		membershipRepo.On("FindByWorkspace", mock.Anything, workspace.ID).Return([]domain.Membership{}, nil)

		err := svc.DeleteWorkspaces(context.Background(), userID, []bson.ObjectID{workspace.ID})

		assert.NoError(t, err)
		workspaceRepo.AssertExpectations(t)
	})

	t.Run("not owner", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		userID := bson.NewObjectID()
		ownerID := bson.NewObjectID()
		workspace := &domain.Workspace{ID: bson.NewObjectID(), Slug: "my-workspace", OwnerID: ownerID}

		workspaceRepo.On("FindByID", mock.Anything, workspace.ID).Return(workspace, nil)

		err := svc.DeleteWorkspaces(context.Background(), userID, []bson.ObjectID{workspace.ID})

		assert.ErrorIs(t, err, services.ErrNotWorkspaceOwner)
	})

	t.Run("not found", func(t *testing.T) {
		svc, workspaceRepo, _ := newTestWorkspaceService()

		workspaceID := bson.NewObjectID()
		workspaceRepo.On("FindByID", mock.Anything, workspaceID).Return(nil, nil)

		err := svc.DeleteWorkspaces(context.Background(), bson.NewObjectID(), []bson.ObjectID{workspaceID})

		assert.ErrorIs(t, err, services.ErrWorkspaceNotFound)
		workspaceRepo.AssertExpectations(t)
	})
}
