// Command personal-api is the personal-vault service: accounts, profiles, and
// zero-knowledge vault items. It is one of the two independent v3 deployables.
package main

import (
	"context"
	"log"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/config"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/infrastructure/persistence/mongo"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/httpapi"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/personal"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/server"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/store"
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
	handler := personal.NewHandler(personal.NewService(st, jwtManager))

	r := server.New(cfg.AllowedOrigins)

	v1 := r.Group("/api/personal/v1")
	{
		v1.POST("/auth/register", handler.Register)
		v1.POST("/auth/login", handler.Login)
		v1.POST("/auth/refresh", handler.Refresh)
		v1.GET("/crypto-policy", handler.CryptoPolicy)

		auth := v1.Group("")
		auth.Use(httpapi.Auth(jwtManager))
		{
			auth.GET("/me", handler.Me)
			auth.PATCH("/me", handler.UpdateMe)
			auth.POST("/me/password", handler.ChangePassword)

			auth.GET("/me/vault/kdf", handler.GetKDF)
			auth.POST("/me/vault/setup", handler.SetupVault)
			auth.POST("/me/vault/verify", handler.VerifyVault)

			auth.GET("/me/vault/items", handler.ListItems)
			auth.POST("/me/vault/items", handler.CreateItem)
			auth.GET("/me/vault/items/:itemID", handler.GetItem)
			auth.PUT("/me/vault/items/:itemID", handler.UpdateItem)
			auth.DELETE("/me/vault/items/:itemID", handler.DeleteItem)
		}
	}

	log.Printf("personal-api listening on :%s", cfg.Port)
	if err := r.Run(":" + cfg.Port); err != nil {
		log.Fatal(err)
	}
}
