// Command org-api is the shared-vault service: organizations, roles, projects,
// and versioned HashiCorp-KV-style secret paths. It validates tokens issued by
// personal-api but owns its own schema and deployable.
package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/admin"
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
	if err := cfg.Validate(true); err != nil {
		log.Fatal(err)
	}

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
	sealer, err := seal.NewRing(cfg.KeyRing, cfg.CurrentKeyVersion)
	if err != nil {
		log.Fatalf("initialise sealer: %v", err)
	}
	if len(cfg.KeyRing) == 0 {
		log.Println("WARNING: LOCKKEEP_KEK is not set; organization secrets will be unreadable after restart")
	}

	orgSvc := org.NewService(st, sealer).WithOIDC(cfg.JWTSecret, cfg.OIDCJWKSURL)
	handler := org.NewHandler(orgSvc)

	r, metrics := server.NewWithMetrics(cfg.AllowedOrigins, st.Ping)
	ciRateLimit := httpapi.RateLimit(120, 40)

	v1 := r.Group("/api/orgs/v1")
	v1.Use(httpapi.Auth(jwtManager))
	{
		v1.GET("/invites/pending", handler.ListPendingInvites)
		v1.POST("/invites/:token/accept", handler.AcceptInvite)
		v1.POST("/invites/:token/decline", handler.DeclineInvite)

		v1.GET("/orgs", handler.ListOrgs)
		v1.POST("/orgs", handler.CreateOrg)
		v1.GET("/orgs/:orgSlug", handler.GetOrg)
		v1.PATCH("/orgs/:orgSlug", handler.UpdateOrg)
		v1.DELETE("/orgs/:orgSlug", handler.DeleteOrg)
		v1.POST("/orgs/:orgSlug/transfer-ownership", handler.TransferOwnership)
		v1.POST("/orgs/:orgSlug/rewrap", handler.RewrapOrgSecrets)

		v1.GET("/orgs/:orgSlug/members", handler.ListMembers)
		v1.POST("/orgs/:orgSlug/members", handler.AddMember)
		v1.PATCH("/orgs/:orgSlug/members/:profileID", handler.UpdateMember)
		v1.DELETE("/orgs/:orgSlug/members/:profileID", handler.RemoveMember)

		v1.GET("/orgs/:orgSlug/invites", handler.ListInvites)
		v1.POST("/orgs/:orgSlug/invites", handler.CreateInvite)
		v1.DELETE("/orgs/:orgSlug/invites/:inviteID", handler.RevokeInvite)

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
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/rollback", handler.RollbackSecret)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/versions/:version/destroy", handler.DestroySecretVersion)
		v1.GET("/orgs/:orgSlug/projects/:projectSlug/secrets/:pathID/diff", handler.DiffSecretVersions)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/tokens", handler.ListServiceTokens)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/tokens", handler.CreateServiceToken)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/tokens/:tokenID", handler.RevokeServiceToken)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/sync-targets", handler.ListSyncTargets)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/sync-targets", handler.CreateSyncTarget)
		v1.PATCH("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID", handler.UpdateSyncTarget)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID", handler.DeleteSyncTarget)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/sync-targets/:targetID/sync", handler.RunSyncTarget)

		v1.GET("/orgs/:orgSlug/projects/:projectSlug/oidc-policies", handler.ListOIDCPolicies)
		v1.POST("/orgs/:orgSlug/projects/:projectSlug/oidc-policies", handler.CreateOIDCPolicy)
		v1.DELETE("/orgs/:orgSlug/projects/:projectSlug/oidc-policies/:policyID", handler.DeleteOIDCPolicy)

		v1.GET("/orgs/:orgSlug/audit", handler.ListAudit)

		adminGroup := v1.Group("/admin")
		adminGroup.Use(httpapi.RequireAdmin(cfg.AdminEmails))
		{
			adminGroup.GET("/metrics", admin.MetricsHandler("org-api", metrics, st.StorageStats))
		}
	}

	ci := r.Group("/api/orgs/v1/ci")
	ci.Use(ciRateLimit)
	{
		ci.POST("/oidc/exchange", handler.ExchangeOIDC)
		ci.GET("/secrets", handler.CIExportSecrets)
		ci.PUT("/secrets", handler.CISetSecret)
	}

	srv := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           r,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	go func() {
		log.Printf("org-api listening on :%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-sigCtx.Done()
	log.Println("org-api shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("org-api shutdown error: %v", err)
	}
	orgSvc.Wait()
}
