package mocks

import (
	"context"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/dto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/ports"
	"github.com/stretchr/testify/mock"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type MockWorkspaceService struct {
	mock.Mock
}

var _ ports.WorkspaceService = (*MockWorkspaceService)(nil)

func (m *MockWorkspaceService) CreateWorkspace(ctx context.Context, userID bson.ObjectID, name, slug string, tier domain.WorkspaceTier) (*domain.Workspace, error) {
	args := m.Called(ctx, userID, name, slug, tier)
	if v := args.Get(0); v != nil {
		return v.(*domain.Workspace), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockWorkspaceService) GetWorkspaceBySlug(ctx context.Context, slug string) (*domain.Workspace, error) {
	args := m.Called(ctx, slug)
	if v := args.Get(0); v != nil {
		return v.(*domain.Workspace), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockWorkspaceService) ListWorkspacesByUser(ctx context.Context, userID bson.ObjectID) ([]domain.Workspace, error) {
	args := m.Called(ctx, userID)
	if v := args.Get(0); v != nil {
		return v.([]domain.Workspace), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockWorkspaceService) UpdateWorkspace(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, update dto.UpdateWorkspaceDTO) (*domain.Workspace, error) {
	args := m.Called(ctx, userID, workspaceID, update)
	if v := args.Get(0); v != nil {
		return v.(*domain.Workspace), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockWorkspaceService) DeleteWorkspaces(ctx context.Context, userID bson.ObjectID, orgIDs []bson.ObjectID) error {
	args := m.Called(ctx, userID, orgIDs)
	return args.Error(0)
}
