// Command personal-api is the personal-vault service: accounts, profiles, and
// zero-knowledge vault items. It is one of the two independent deployables.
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
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/personal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/server"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/store"
	"github.com/joho/godotenv"
)

func main() {
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found")
	}
	cfg := config.Load()
	if err := cfg.Validate(false); err != nil {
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
	handler := personal.NewHandler(personal.NewService(st, jwtManager, cfg.TOTPEncryptionKey))
	adminHandler := admin.NewHandler(st)

	r, metrics := server.NewWithMetrics(cfg.AllowedOrigins, st.Ping)

	authRateLimit := httpapi.RateLimit(30, 15)
	verifyRateLimit := httpapi.RateLimit(20, 10)

	v1 := r.Group("/api/personal/v1")
	{
		v1.POST("/auth/register", authRateLimit, handler.Register)
		v1.POST("/auth/login", authRateLimit, handler.Login)
		v1.POST("/auth/login/mfa", authRateLimit, handler.LoginMFA)
		v1.POST("/auth/refresh", authRateLimit, handler.Refresh)
		v1.POST("/auth/logout", handler.Logout)
		v1.GET("/crypto-policy", handler.CryptoPolicy)
		v1.GET("/ui-settings", adminHandler.GetUISettings)

		adminGroup := v1.Group("/admin")
		adminGroup.Use(httpapi.Auth(jwtManager), httpapi.RequireAdmin(cfg.AdminEmails))
		{
			adminGroup.GET("/metrics", admin.MetricsHandler("personal-api", metrics, st.StorageStats))
			adminGroup.GET("/ui-settings", adminHandler.GetUISettings)
			adminGroup.PUT("/ui-settings", adminHandler.UpdateUISettings)
		}

		authenticated := v1.Group("")
		authenticated.Use(httpapi.Auth(jwtManager))
		{
			authenticated.GET("/me", handler.Me)
			authenticated.PATCH("/me", handler.UpdateMe)
			authenticated.POST("/me/password", authRateLimit, handler.ChangePassword)

			authenticated.POST("/me/mfa/setup", handler.SetupMFA)
			authenticated.POST("/me/mfa/enable", authRateLimit, handler.EnableMFA)
			authenticated.POST("/me/mfa/disable", authRateLimit, handler.DisableMFA)
			authenticated.POST("/me/mfa/recovery-codes", authRateLimit, handler.RegenerateRecoveryCodes)

			authenticated.GET("/me/vault/kdf", handler.GetKDF)
			authenticated.POST("/me/vault/setup", handler.SetupVault)
			authenticated.POST("/me/vault/rotate", httpapi.MaxBodyBytes(10<<20), handler.RotateVault)
			authenticated.POST("/me/vault/verify", verifyRateLimit, handler.VerifyVault)

			authenticated.GET("/me/vault/items", handler.ListItems)
			authenticated.POST("/me/vault/items", handler.CreateItem)
			authenticated.GET("/me/vault/items/:itemID", handler.GetItem)
			authenticated.PUT("/me/vault/items/:itemID", handler.UpdateItem)
			authenticated.DELETE("/me/vault/items/:itemID", handler.DeleteItem)
		}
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
		log.Printf("personal-api listening on :%s", cfg.Port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	<-sigCtx.Done()
	log.Println("personal-api shutting down...")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		log.Printf("personal-api shutdown error: %v", err)
	}
}
