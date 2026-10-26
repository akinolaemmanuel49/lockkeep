package repositories

import (
	"context"
	"errors"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/infrastructure/persistence/mongo"
	"go.mongodb.org/mongo-driver/v2/bson"
	driver "go.mongodb.org/mongo-driver/v2/mongo"
)

type workspaceRepository struct {
	coll mongo.Collection[domain.Workspace, bson.ObjectID]
}

func NewWorkspaceRepository(db *driver.Database) *workspaceRepository {
	return &workspaceRepository{
		coll: mongo.NewCollection[domain.Workspace, bson.ObjectID](db, "workspaces"),
	}
}

func (r *workspaceRepository) EnsureIndexes(ctx context.Context) error {
	return r.coll.EnsureIndex(ctx, []string{"slug"}, true)
}

func (r *workspaceRepository) Create(ctx context.Context, ws *domain.Workspace) error {
	return r.coll.Create(ctx, *ws)
}

func (r *workspaceRepository) FindByID(ctx context.Context, id bson.ObjectID) (*domain.Workspace, error) {
	ws, err := r.coll.FindByID(ctx, id)
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &ws, nil
}

func (r *workspaceRepository) FindBySlug(ctx context.Context, slug string) (*domain.Workspace, error) {
	ws, err := r.coll.FindOne(ctx, mongo.Query{Filter: map[string]any{"slug": slug}})
	if err != nil {
		if errors.Is(err, mongo.ErrNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &ws, nil
}

func (r *workspaceRepository) FindByMember(ctx context.Context, userID bson.ObjectID) ([]domain.Workspace, error) {
	result, err := r.coll.FindMany(ctx,
		mongo.Query{Filter: map[string]any{"owner_id": userID}},
		nil,
		mongo.Page{Limit: 100},
	)
	if err != nil {
		return nil, err
	}
	return result.Data, nil
}

func (r *workspaceRepository) Update(ctx context.Context, id bson.ObjectID, update domain.Workspace) error {
	_, err := r.coll.Replace(ctx, id, update)
	return err
}

func (r *workspaceRepository) Delete(ctx context.Context, id bson.ObjectID) error {
	return r.coll.DeleteByID(ctx, id)
}