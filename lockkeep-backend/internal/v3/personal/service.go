// Package personal implements the personal-vault product API: accounts,
// profiles, and zero-knowledge vault items.
package personal

import (
	"context"
	"crypto/hmac"
	"errors"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/v3/store"
	"go.mongodb.org/mongo-driver/v2/bson"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrEmailTaken         = errors.New("email already registered")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrInvalidInput       = errors.New("invalid input")
	ErrUnauthorized       = errors.New("unauthorized")
	ErrNotFound           = errors.New("not found")
	ErrVaultNotSetup      = errors.New("vault has not been set up")
	ErrInvalidVaultPass   = errors.New("invalid vault password")
)

type Service struct {
	store *store.Store
	jwt   *auth.Manager
}

func NewService(s *store.Store, jwt *auth.Manager) *Service {
	return &Service{store: s, jwt: jwt}
}

type AuthResult struct {
	Account      *domain.Account `json:"account"`
	Profile      *domain.Profile `json:"profile"`
	AccessToken  string          `json:"access_token"`
	RefreshToken string          `json:"refresh_token"`
}

type RegisterInput struct {
	Email       string `json:"email"`
	Password    string `json:"password"`
	DisplayName string `json:"displayName"`
}

func (s *Service) Register(ctx context.Context, in RegisterInput) (*AuthResult, error) {
	in.Email = normalizeEmail(in.Email)
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	if !validEmail(in.Email) {
		return nil, ErrInvalidInput
	}
	if len(in.Password) < 8 {
		return nil, errors.New("password must be at least 8 characters")
	}
	if in.DisplayName == "" {
		in.DisplayName = strings.Split(in.Email, "@")[0]
	}

	existing, err := s.store.FindAccountByEmail(ctx, in.Email)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		return nil, ErrEmailTaken
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(in.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}

	now := time.Now()
	account := &domain.Account{
		ID:           bson.NewObjectID(),
		Email:        in.Email,
		PasswordHash: string(hash),
		Status:       domain.AccountStatusActive,
		CreatedAt:    now,
		UpdatedAt:    now,
	}
	if err := s.store.CreateAccount(ctx, account); err != nil {
		return nil, err
	}

	profile := &domain.Profile{
		ID:          bson.NewObjectID(),
		AccountID:   account.ID,
		DisplayName: in.DisplayName,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if err := s.store.CreateProfile(ctx, profile); err != nil {
		return nil, err
	}

	return s.issue(account, profile)
}

type LoginInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func (s *Service) Login(ctx context.Context, in LoginInput) (*AuthResult, error) {
	account, err := s.store.FindAccountByEmail(ctx, normalizeEmail(in.Email))
	if err != nil {
		return nil, err
	}
	if account == nil || account.Status != domain.AccountStatusActive {
		return nil, ErrInvalidCredentials
	}
	if err := bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)); err != nil {
		return nil, ErrInvalidCredentials
	}
	profile, err := s.store.FindProfileByAccount(ctx, account.ID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrNotFound
	}
	_ = s.store.TouchLogin(ctx, account.ID)
	return s.issue(account, profile)
}

func (s *Service) Refresh(ctx context.Context, refreshToken string) (*AuthResult, error) {
	accountIDHex, err := s.jwt.ValidateRefresh(refreshToken)
	if err != nil {
		return nil, ErrUnauthorized
	}
	accountID, ok := auth.ObjectID(accountIDHex)
	if !ok {
		return nil, ErrUnauthorized
	}
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil || account.Status != domain.AccountStatusActive {
		return nil, ErrUnauthorized
	}
	profile, err := s.store.FindProfileByAccount(ctx, account.ID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrUnauthorized
	}
	return s.issue(account, profile)
}

func (s *Service) issue(a *domain.Account, p *domain.Profile) (*AuthResult, error) {
	access, refresh, err := s.jwt.GeneratePair(auth.Claims{
		AccountID:   a.ID.Hex(),
		ProfileID:   p.ID.Hex(),
		Email:       a.Email,
		DisplayName: p.DisplayName,
	})
	if err != nil {
		return nil, err
	}
	return &AuthResult{Account: a, Profile: p, AccessToken: access, RefreshToken: refresh}, nil
}

type MeResult struct {
	Account *domain.Account      `json:"account"`
	Profile *domain.Profile      `json:"profile"`
	Vault   *VaultSummary        `json:"vault"`
}

type VaultSummary struct {
	Version uint32          `json:"version"`
	KDF     domain.KDFParams `json:"kdf"`
	HasVault bool           `json:"hasVault"`
}

func (s *Service) Me(ctx context.Context, accountID, profileID bson.ObjectID) (*MeResult, error) {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrNotFound
	}
	profile, err := s.store.FindProfileByID(ctx, profileID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrNotFound
	}
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return nil, err
	}
	summary := &VaultSummary{KDF: *defaultKDF(), HasVault: false}
	if vault != nil && vault.VerificationHash != "" {
		summary.Version = vault.Version
		summary.KDF = vault.KDF
		summary.HasVault = true
	}
	return &MeResult{Account: account, Profile: profile, Vault: summary}, nil
}

type UpdateMeInput struct {
	DisplayName *string `json:"displayName"`
	AvatarURL   *string `json:"avatarUrl"`
}

func (s *Service) UpdateMe(ctx context.Context, profileID bson.ObjectID, in UpdateMeInput) (*domain.Profile, error) {
	set := bson.M{}
	if in.DisplayName != nil {
		name := strings.TrimSpace(*in.DisplayName)
		if name == "" {
			return nil, ErrInvalidInput
		}
		set["display_name"] = name
	}
	if in.AvatarURL != nil {
		set["avatar_url"] = *in.AvatarURL
	}
	if len(set) == 0 {
		return s.store.FindProfileByID(ctx, profileID)
	}
	if err := s.store.UpdateProfile(ctx, profileID, set); err != nil {
		return nil, err
	}
	return s.store.FindProfileByID(ctx, profileID)
}

type ChangePasswordInput struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

func (s *Service) ChangePassword(ctx context.Context, accountID bson.ObjectID, in ChangePasswordInput) error {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return err
	}
	if account == nil {
		return ErrNotFound
	}
	if err := bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.CurrentPassword)); err != nil {
		return ErrInvalidCredentials
	}
	if len(in.NewPassword) < 8 {
		return errors.New("new password must be at least 8 characters")
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	return s.store.UpdateAccountPassword(ctx, accountID, string(hash))
}

func (s *Service) GetKDF(ctx context.Context, profileID bson.ObjectID) (domain.KDFParams, error) {
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return domain.KDFParams{}, err
	}
	if vault == nil || vault.KDF.Salt == "" {
		return *defaultKDF(), nil
	}
	return vault.KDF, nil
}

type SetupVaultInput struct {
	VerificationHash string          `json:"verificationHash"`
	KDF              domain.KDFParams `json:"kdfParams"`
}

func (s *Service) SetupVault(ctx context.Context, profileID bson.ObjectID, in SetupVaultInput) error {
	if strings.TrimSpace(in.VerificationHash) == "" || in.KDF.Salt == "" {
		return ErrInvalidInput
	}
	if in.KDF.Algorithm == "" {
		in.KDF.Algorithm = "argon2id"
	}
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return err
	}
	version := uint32(1)
	if vault != nil && vault.Version > 0 {
		version = vault.Version
	}
	return s.store.UpsertVault(ctx, &domain.PersonalVault{
		ProfileID:        profileID,
		Version:          version,
		VerificationHash: in.VerificationHash,
		KDF:              in.KDF,
	})
}

type VerifyVaultResult struct {
	Success bool               `json:"success"`
	Items   []domain.VaultItem `json:"items"`
}

func (s *Service) VerifyVault(ctx context.Context, profileID bson.ObjectID, verificationHash string) (*VerifyVaultResult, error) {
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return nil, err
	}
	if vault == nil || vault.VerificationHash == "" {
		return nil, ErrVaultNotSetup
	}
	if !hmac.Equal([]byte(vault.VerificationHash), []byte(verificationHash)) {
		return nil, ErrInvalidVaultPass
	}
	items, err := s.store.ListVaultItems(ctx, profileID)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []domain.VaultItem{}
	}
	return &VerifyVaultResult{Success: true, Items: items}, nil
}

type ItemInput struct {
	Type     domain.VaultItemType `json:"type"`
	Name     string               `json:"name"`
	Metadata bson.M               `json:"metadata"`
	Secret   domain.Secret        `json:"secret"`
	Favorite *bool                `json:"favorite"`
	Archived *bool                `json:"archived"`
}

func (s *Service) ListItems(ctx context.Context, profileID bson.ObjectID) ([]domain.VaultItem, error) {
	items, err := s.store.ListVaultItems(ctx, profileID)
	if err != nil {
		return nil, err
	}
	if items == nil {
		items = []domain.VaultItem{}
	}
	return items, nil
}

func (s *Service) CreateItem(ctx context.Context, profileID bson.ObjectID, in ItemInput) (*domain.VaultItem, error) {
	if !in.Type.Valid() || strings.TrimSpace(in.Name) == "" || in.Secret.Ciphertext == "" {
		return nil, ErrInvalidInput
	}
	item := &domain.VaultItem{
		ID:        bson.NewObjectID(),
		ProfileID: profileID,
		Type:      in.Type,
		Name:      strings.TrimSpace(in.Name),
		Metadata:  in.Metadata,
		Secret:    in.Secret,
	}
	if in.Favorite != nil {
		item.Favorite = *in.Favorite
	}
	if in.Archived != nil {
		item.Archived = *in.Archived
	}
	if err := s.store.CreateVaultItem(ctx, item); err != nil {
		return nil, err
	}
	return s.store.FindVaultItem(ctx, item.ID, profileID)
}

func (s *Service) GetItem(ctx context.Context, profileID, id bson.ObjectID) (*domain.VaultItem, error) {
	item, err := s.store.FindVaultItem(ctx, id, profileID)
	if err != nil {
		return nil, err
	}
	if item == nil {
		return nil, ErrNotFound
	}
	return item, nil
}

func (s *Service) UpdateItem(ctx context.Context, profileID, id bson.ObjectID, in ItemInput) (*domain.VaultItem, error) {
	item, err := s.store.FindVaultItem(ctx, id, profileID)
	if err != nil {
		return nil, err
	}
	if item == nil {
		return nil, ErrNotFound
	}
	if !in.Type.Valid() || strings.TrimSpace(in.Name) == "" || in.Secret.Ciphertext == "" {
		return nil, ErrInvalidInput
	}
	item.Type = in.Type
	item.Name = strings.TrimSpace(in.Name)
	item.Metadata = in.Metadata
	item.Secret = in.Secret
	if in.Favorite != nil {
		item.Favorite = *in.Favorite
	}
	if in.Archived != nil {
		item.Archived = *in.Archived
	}
	if err := s.store.UpdateVaultItem(ctx, item); err != nil {
		return nil, err
	}
	return s.store.FindVaultItem(ctx, id, profileID)
}

func (s *Service) DeleteItem(ctx context.Context, profileID, id bson.ObjectID) error {
	item, err := s.store.FindVaultItem(ctx, id, profileID)
	if err != nil {
		return err
	}
	if item == nil {
		return ErrNotFound
	}
	return s.store.DeleteVaultItem(ctx, id, profileID)
}

func normalizeEmail(email string) string {
	return strings.ToLower(strings.TrimSpace(email))
}

func validEmail(email string) bool {
	at := strings.IndexByte(email, '@')
	return at > 0 && at < len(email)-1 && !strings.ContainsAny(email, " \t\n")
}

func defaultKDF() *domain.KDFParams {
	return &domain.KDFParams{Algorithm: "argon2id", Memory: 65536, Iterations: 3, Parallelism: 4}
}
