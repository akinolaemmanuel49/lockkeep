package services

import (
	"context"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/ports"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/utils"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type TeamService struct {
	teamRepo       ports.TeamRepository
	membershipRepo ports.MembershipRepository
}

func NewTeamService(teamRepo ports.TeamRepository, membershipRepo ports.MembershipRepository) *TeamService {
	return &TeamService{
		teamRepo:       teamRepo,
		membershipRepo: membershipRepo,
	}
}

func (s *TeamService) CreateTeam(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, name, slug string) (*domain.Team, error) {
	// Verify user is workspace member with team manage permission
	membership, err := s.membershipRepo.FindByUserAndWorkspace(ctx, userID, workspaceID)
	if err != nil {
		return nil, err
	}
	if membership == nil {
		return nil, ErrEntityHasNoRoles
	}
	if !utils.HasPermission(membership.RoleID, domain.PermTeamManage) {
		return nil, ErrEntityHasInvalidRoles
	}

	// Check slug uniqueness within workspace
	existing, err := s.teamRepo.FindBySlug(ctx, workspaceID, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrTeamSlugTaken
	}

	team := &domain.Team{
		ID:          bson.NewObjectID(),
		WorkspaceID: workspaceID,
		Name:        name,
		Slug:        slug,
		CreatedAt:   time.Now(),
		UpdatedAt:   time.Now(),
	}

	if err := s.teamRepo.Create(ctx, team); err != nil {
		return nil, err
	}

	return team, nil
}

func (s *TeamService) GetTeamBySlug(ctx context.Context, workspaceID bson.ObjectID, slug string) (*domain.Team, error) {
	team, err := s.teamRepo.FindBySlug(ctx, workspaceID, slug)
	if err != nil {
		return nil, err
	}
	if team == nil {
		return nil, ErrTeamNotFound
	}
	return team, nil
}

func (s *TeamService) ListTeamsByWorkspace(ctx context.Context, workspaceID bson.ObjectID) ([]domain.Team, error) {
	return s.teamRepo.FindByWorkspace(ctx, workspaceID)
}

// UpdateTeam is a scoped lookup placeholder: there is no team-update DTO yet,
// so the method validates the team exists within the workspace and returns
// it for callers (e.g. profile views) without mutating anything.
func (s *TeamService) UpdateTeam(ctx context.Context, workspaceID bson.ObjectID, teamID bson.ObjectID) (*domain.Team, error) {
	team, err := s.teamRepo.FindByID(ctx, teamID)
	if err != nil {
		return nil, err
	}
	if team == nil || team.WorkspaceID != workspaceID {
		return nil, ErrTeamNotFound
	}
	return team, nil
}

func (s *TeamService) DeleteTeams(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, teamIDs []bson.ObjectID) error {
	// Verify permissions
	membership, err := s.membershipRepo.FindByUserAndWorkspace(ctx, userID, workspaceID)
	if err != nil {
		return err
	}
	if membership == nil {
		return ErrEntityHasNoRoles
	}
	if !utils.HasPermission(membership.RoleID, domain.PermTeamManage) {
		return ErrEntityHasInvalidRoles
	}

	for _, teamID := range teamIDs {
		if err := s.teamRepo.Delete(ctx, teamID); err != nil {
			return err
		}
	}

	return nil
}
