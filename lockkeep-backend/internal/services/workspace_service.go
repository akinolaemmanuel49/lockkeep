package services

import (
	"context"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/dto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/ports"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type WorkspaceService struct {
	workspaceRepo  ports.WorkspaceRepository
	membershipRepo ports.MembershipRepository
	teamRepo       ports.TeamRepository
}

func NewWorkspaceService(workspaceRepo ports.WorkspaceRepository, membershipRepo ports.MembershipRepository, teamRepo ...ports.TeamRepository) *WorkspaceService {
	svc := &WorkspaceService{
		workspaceRepo:  workspaceRepo,
		membershipRepo: membershipRepo,
	}
	if len(teamRepo) > 0 {
		svc.teamRepo = teamRepo[0]
	}
	return svc
}

func (s *WorkspaceService) CreateWorkspace(ctx context.Context, userID bson.ObjectID, name, slug string, tier domain.WorkspaceTier) (*domain.Workspace, error) {
	// Check tier limits for workspace count
	userWorkspaces, err := s.workspaceRepo.FindByMember(ctx, userID)
	if err != nil {
		return nil, err
	}
	// Get user's highest tier (for now, check if any workspace is pro/enterprise)
	var highestTier domain.WorkspaceTier = domain.WorkspaceTierFree
	for _, w := range userWorkspaces {
		if w.Tier == domain.WorkspaceTierEnterprise {
			highestTier = domain.WorkspaceTierEnterprise
			break
		}
		if w.Tier == domain.WorkspaceTierPro && highestTier == domain.WorkspaceTierFree {
			highestTier = domain.WorkspaceTierPro
		}
	}
	limits := GetTierLimits(highestTier)
	if err := limits.CheckWorkspaceLimit(len(userWorkspaces)); err != nil {
		return nil, err
	}

	// Check slug uniqueness
	existing, err := s.workspaceRepo.FindBySlug(ctx, slug)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrWorkspaceSlugTaken
	}

	// Default to Free if not specified
	if tier == "" {
		tier = domain.WorkspaceTierFree
	}

	workspace := &domain.Workspace{
		ID:      bson.NewObjectID(),
		Name:    name,
		Slug:    slug,
		OwnerID: userID,
		Settings: domain.WorkspaceSettings{
			DefaultTeamRole: domain.RoleTeamUser,
		},
		Tier:      tier,
		CreatedAt: time.Now(),
		UpdatedAt: time.Now(),
	}

	if err := s.workspaceRepo.Create(ctx, workspace); err != nil {
		return nil, err
	}

	// Creator becomes owner
	membership := &domain.Membership{
		ID:          bson.NewObjectID(),
		UserID:      userID,
		WorkspaceID: workspace.ID,
		RoleID:      domain.RoleWorkspaceOwner,
		JoinedAt:    time.Now(),
		UpdatedAt:   time.Now(),
	}

	if err := s.membershipRepo.Create(ctx, membership); err != nil {
		// Roll back workspace creation
		_ = s.workspaceRepo.Delete(ctx, workspace.ID)
		return nil, err
	}

	return workspace, nil
}

func (s *WorkspaceService) GetWorkspaceBySlug(ctx context.Context, slug string) (*domain.Workspace, error) {
	workspace, err := s.workspaceRepo.FindBySlug(ctx, slug)
	if err != nil {
		return nil, err
	}
	if workspace == nil {
		return nil, ErrWorkspaceNotFound
	}
	return workspace, nil
}

func (s *WorkspaceService) ListWorkspacesByUser(ctx context.Context, userID bson.ObjectID) ([]domain.Workspace, error) {
	return s.workspaceRepo.FindByMember(ctx, userID)
}

func (s *WorkspaceService) UpdateWorkspace(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, update dto.UpdateWorkspaceDTO) (*domain.Workspace, error) {
	workspace, err := s.workspaceRepo.FindByID(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	if workspace == nil {
		return nil, ErrWorkspaceNotFound
	}

	// Verify user is owner or admin
	membership, err := s.membershipRepo.FindByUserAndWorkspace(ctx, userID, workspace.ID)
	if err != nil {
		return nil, err
	}
	if membership == nil {
		return nil, ErrEntityHasNoRoles
	}
	if membership.RoleID != domain.RoleWorkspaceOwner && membership.RoleID != domain.RoleWorkspaceAdmin {
		return nil, ErrEntityHasInvalidRoles
	}

	if update.Name == "" && update.Slug == "" {
		return nil, ErrInvalidWorkspaceUpdate
	}

	// Slug change must be globally unique
	if update.Slug != "" && update.Slug != workspace.Slug {
		existing, err := s.workspaceRepo.FindBySlug(ctx, update.Slug)
		if err != nil {
			return nil, err
		}
		if existing != nil {
			return nil, ErrWorkspaceSlugTaken
		}
		workspace.Slug = update.Slug
	}

	if update.Name != "" {
		workspace.Name = update.Name
	}

	workspace.UpdatedAt = time.Now()

	if err := s.workspaceRepo.Update(ctx, workspace.ID, *workspace); err != nil {
		return nil, err
	}

	return workspace, nil
}

func (s *WorkspaceService) DeleteWorkspaces(ctx context.Context, userID bson.ObjectID, orgIDs []bson.ObjectID) error {
	for _, workspaceID := range orgIDs {
		workspace, err := s.workspaceRepo.FindByID(ctx, workspaceID)
		if err != nil {
			return err
		}
		if workspace == nil {
			return ErrWorkspaceNotFound
		}

		// Only owner can delete
		if workspace.OwnerID != userID {
			return ErrNotWorkspaceOwner
		}

		// Cascade delete teams, memberships, and shared secrets
		if s.teamRepo != nil {
			teams, _ := s.teamRepo.FindByWorkspace(ctx, workspace.ID)
			for _, t := range teams {
				_ = s.teamRepo.Delete(ctx, t.ID)
			}
		}
		memberships, _ := s.membershipRepo.FindByWorkspace(ctx, workspace.ID)
		for _, m := range memberships {
			_ = s.membershipRepo.Delete(ctx, m.UserID, m.WorkspaceID)
		}

		if err := s.workspaceRepo.Delete(ctx, workspace.ID); err != nil {
			return err
		}
	}

	return nil
}

func (s *WorkspaceService) UpdateWorkspaceTier(ctx context.Context, userID bson.ObjectID, workspaceID bson.ObjectID, tier domain.WorkspaceTier) (*domain.Workspace, error) {
	workspace, err := s.workspaceRepo.FindByID(ctx, workspaceID)
	if err != nil {
		return nil, err
	}
	if workspace == nil {
		return nil, ErrWorkspaceNotFound
	}

	// Only owner can change tier
	if workspace.OwnerID != userID {
		return nil, ErrNotWorkspaceOwner
	}

	workspace.Tier = tier
	workspace.UpdatedAt = time.Now()

	if err := s.workspaceRepo.Update(ctx, workspace.ID, *workspace); err != nil {
		return nil, err
	}

	return workspace, nil
}

func (s *WorkspaceService) GetWorkspaceTierLimits(ctx context.Context, workspaceID bson.ObjectID) (TierLimits, error) {
	workspace, err := s.workspaceRepo.FindByID(ctx, workspaceID)
	if err != nil {
		return TierLimits{}, err
	}
	if workspace == nil {
		return TierLimits{}, ErrWorkspaceNotFound
	}
	return GetTierLimits(workspace.Tier), nil
}
