// Command org-api is the shared-vault service: organizations, roles, projects,
// and versioned HashiCorp-KV-style secret paths. It validates tokens issued by
// personal-api but owns its own schema and deployable.
package main

import (
	"context"
	"log"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/config"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/httpapi"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/infrastructure/persistence/mongo"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/org"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/seal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/server"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"github.com/joho/godotenv"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found")
	}
	cfg := config.Load()
	ctx := context.Background()

	db, err := mongo.Connect(ctx, cfg.MongoURI, "lockkeep")
	if err != nil {
		log.Fatal(err)
	}
	defer db.Disconnect(ctx)

	st := store.New(db.Raw())
	if err := st.EnsureIndexes(ctx); err != nil {
		log.Fatalf("ensure indexes: %v", err)
	}

	jwtManager := auth.NewManager(cfg.JWTSecret, cfg.JWTRefreshSecret, cfg.JWTExpiry, cfg.RefreshExpiry)
	sealer, err := seal.New([]byte(cfg.KeyWrappingKey))
	if err != nil {
		log.Fatalf("initialise sealer: %v", err)
	}
	if cfg.KeyWrappingKey == "" {
		log.Println("WARNING: LOCKKEEP_KEK is not set; organization secrets will be unreadable after restart")
	}

	handler := org.NewHandler(org.NewService(st, sealer))

	r := server.New(cfg.AllowedOrigins)

	v1 := r.Group("/api/orgs/v1")
	v1.Use(httpapi.Auth(jwtManager))
	{
		v1.GET("/orgs", handler.ListOrgs)
		v1.POST("/orgs", handler.CreateOrg)
		v1.GET("/orgs/:orgSlug", handler.GetOrg)
		v1.PATCH("/orgs/:orgSlug", handler.UpdateOrg)
		v1.DELETE("/orgs/:orgSlug", handler.DeleteOrg)

		v1.GET("/orgs/:orgSlug/members", handler.ListMembers)
		v1.POST("/orgs/:orgSlug/members", handler.AddMember)
		v1.PATCH("/orgs/:orgSlug/members/:profileID", handler.UpdateMember)
		v1.DELETE("/orgs/:orgSlug/members/:profileID", handler.RemoveMember)

		v1.GET("/orgs/:orgSlug/projects", handler.ListProjects)
		v1.POST("/orgs/:orgSlug/projects", handler.CreateProject)
		v1.GET("/orgs/:orgSlug/projects/:projectSlug", handler.GetProject)
		v1.PATCH("/orgs/:orgSlug/projects/:projectSlug", handler.UpdateProject)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug", handler.DeleteProject)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets", handler.ListSecrets)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/secrets", handler.CreateSecret)
		v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID", handler.GetSecret)
		v1.PUT("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID", handler.UpdateSecret)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID", handler.DeleteSecret)
		v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions", handler.ListVersions)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/tokens", handler.ListServiceTokens)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/tokens", handler.CreateServiceToken)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/tokens/:tokenID", handler.RevokeServiceToken)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/sync-targets", handler.ListSyncTargets)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/sync-targets", handler.CreateSyncTarget)
		v1.PATCH("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID", handler.UpdateSyncTarget)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID", handler.DeleteSyncTarget)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID/sync", handler.RunSyncTarget)

		v1.GET("/orgs/:orgSlug/audit", handler.ListAudit)
	}

	ci := r.Group("/api/orgs/v1/ci")
	{
		ci.GET("/secrets", handler.CIExportSecrets)
		ci.PUT("/secrets", handler.CISetSecret)
	}

	log.Printf("org-api listening on :%s", cfg.Port)
	if err := r.Run(":" + cfg.Port); err != nil {
		log.Fatal(err)
	}
}
