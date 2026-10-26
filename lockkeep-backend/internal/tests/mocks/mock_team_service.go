package mocks

import (
	"context"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/ports"
	"github.com/stretchr/testify/mock"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type MockTeamService struct {
	mock.Mock
}

var _ ports.TeamService = (*MockTeamService)(nil)

func (m *MockTeamService) CreateTeam(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, name, slug string) (*domain.Team, error) {
	args := m.Called(ctx, userID, workspaceID, name, slug)
	if v := args.Get(0); v != nil {
		return v.(*domain.Team), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockTeamService) GetTeamBySlug(ctx context.Context, workspaceID bson.ObjectID, slug string) (*domain.Team, error) {
	args := m.Called(ctx, workspaceID, slug)
	if v := args.Get(0); v != nil {
		return v.(*domain.Team), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockTeamService) ListTeamsByWorkspace(ctx context.Context, workspaceID bson.ObjectID) ([]domain.Team, error) {
	args := m.Called(ctx, workspaceID)
	if v := args.Get(0); v != nil {
		return v.([]domain.Team), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockTeamService) UpdateTeam(ctx context.Context, workspaceID bson.ObjectID, teamID bson.ObjectID) (*domain.Team, error) {
	args := m.Called(ctx, workspaceID, teamID)
	if v := args.Get(0); v != nil {
		return v.(*domain.Team), args.Error(1)
	}
	return nil, args.Error(1)
}

func (m *MockTeamService) DeleteTeams(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, teamIDs []bson.ObjectID) error {
	args := m.Called(ctx, userID, workspaceID, teamIDs)
	return args.Error(0)
}
