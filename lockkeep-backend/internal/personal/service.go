// Package personal implements the personal-vault product API: accounts,
// profiles, and zero-knowledge vault items.
package personal

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	appcrypto "github.com/akinolaemmanuel49/lockkeep-backend/internal/crypto"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/seal"
	"go.mongodb.org/mongo-driver/v2/bson"
	"golang.org/x/crypto/bcrypt"
)

var (
	ErrEmailTaken         = errors.New("email already registered")
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrInvalidInput       = errors.New("invalid input")
	ErrPasswordTooShort   = errors.New("password must be at least 8 characters")
	ErrUnauthorized       = errors.New("unauthorized")
	ErrNotFound           = errors.New("not found")
	ErrVaultNotSetup      = errors.New("vault has not been set up")
	ErrVaultAlreadyExists = errors.New("vault is already set up")
	ErrInvalidVaultPass   = errors.New("invalid vault password")
	ErrMFARequired        = errors.New("two-factor authentication required")
	ErrInvalidMFACode     = errors.New("invalid two-factor authentication code")
	ErrMFAAlreadyEnabled  = errors.New("two-factor authentication is already enabled")
	ErrMFANotEnabled      = errors.New("two-factor authentication is not enabled")
)

// Repository defines the persistence operations required by the personal service.
// *store.Store satisfies this interface.
type Repository interface {
	CreateAccount(ctx context.Context, a *domain.Account) error
	FindAccountByEmail(ctx context.Context, email string) (*domain.Account, error)
	FindAccountByID(ctx context.Context, id bson.ObjectID) (*domain.Account, error)
	TouchLogin(ctx context.Context, id bson.ObjectID) error
	UpdateAccountPassword(ctx context.Context, id bson.ObjectID, hash string) error
	UpdateAccountTOTP(ctx context.Context, id bson.ObjectID, enabled bool, ciphertext, nonce []byte, recoveryHashes []string) error

	CreateRefreshSession(ctx context.Context, rs *domain.RefreshSession) error
	FindRefreshSessionByHash(ctx context.Context, hash string) (*domain.RefreshSession, error)
	MarkRefreshSessionReplaced(ctx context.Context, id, replacedBy bson.ObjectID, at time.Time) error
	RevokeRefreshSession(ctx context.Context, id bson.ObjectID, at time.Time) error
	RevokeRefreshFamily(ctx context.Context, familyID string, at time.Time) error
	RevokeAllAccountRefreshSessions(ctx context.Context, accountID bson.ObjectID, at time.Time) error

	CreateProfile(ctx context.Context, p *domain.Profile) error
	FindProfileByAccount(ctx context.Context, accountID bson.ObjectID) (*domain.Profile, error)
	FindProfileByID(ctx context.Context, id bson.ObjectID) (*domain.Profile, error)
	UpdateProfile(ctx context.Context, id bson.ObjectID, set bson.M) error

	UpsertVault(ctx context.Context, v *domain.PersonalVault) error
	FindVault(ctx context.Context, profileID bson.ObjectID) (*domain.PersonalVault, error)
	CreateVaultItem(ctx context.Context, item *domain.VaultItem) error
	ListVaultItems(ctx context.Context, profileID bson.ObjectID) ([]domain.VaultItem, error)
	FindVaultItem(ctx context.Context, id, profileID bson.ObjectID) (*domain.VaultItem, error)
	UpdateVaultItem(ctx context.Context, item *domain.VaultItem) error
	DeleteVaultItem(ctx context.Context, id, profileID bson.ObjectID) error
}

type Service struct {
	store      Repository
	jwt        *auth.Manager
	totpSealer *seal.Sealer
}

func NewService(s Repository, jwt *auth.Manager, totpKey ...[]byte) *Service {
	var key []byte
	if len(totpKey) > 0 && len(totpKey[0]) > 0 {
		key = totpKey[0]
	} else if jwt != nil && len(jwt.Secret()) > 0 {
		key, _ = appcrypto.DeriveKey(jwt.Secret(), nil, "lockkeep:totp:v1", 32)
	}
	sealer, _ := seal.New(key)
	return &Service{store: s, jwt: jwt, totpSealer: sealer}
}

type AuthResult struct {
	Account      *domain.Account `json:"account,omitempty"`
	Profile      *domain.Profile `json:"profile,omitempty"`
	AccessToken  string          `json:"access_token,omitempty"`
	RefreshToken string          `json:"refresh_token,omitempty"`
	MFARequired  bool            `json:"mfa_required,omitempty"`
	MFAToken     string          `json:"mfa_token,omitempty"`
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
		return nil, ErrPasswordTooShort
	}
	if len(in.Password) > 72 {
		return nil, ErrInvalidInput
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

	return s.issue(ctx, account, profile, "")
}

type LoginInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

var dummyPasswordHash []byte

func init() {
	buf := make([]byte, 32)
	_, _ = rand.Read(buf)
	h, err := bcrypt.GenerateFromPassword(buf, bcrypt.DefaultCost)
	if err == nil {
		dummyPasswordHash = h
	}
}

func validAvatarURL(raw string) bool {
	if raw == "" {
		return true
	}
	return strings.HasPrefix(raw, "https://") || strings.HasPrefix(raw, "http://")
}

func validKDF(kdf domain.KDFParams) bool {
	return kdf.Memory >= 16384 && kdf.Memory <= 262144 &&
		kdf.Iterations >= 2 && kdf.Iterations <= 10 &&
		kdf.Parallelism >= 1 && kdf.Parallelism <= 8
}

func (s *Service) Login(ctx context.Context, in LoginInput) (*AuthResult, error) {
	account, err := s.store.FindAccountByEmail(ctx, normalizeEmail(in.Email))
	if err != nil {
		return nil, err
	}
	if account == nil || account.Status != domain.AccountStatusActive {
		_ = bcrypt.CompareHashAndPassword(dummyPasswordHash, []byte(in.Password))
		return nil, ErrInvalidCredentials
	}
	if err := bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)); err != nil {
		return nil, ErrInvalidCredentials
	}
	if account.TOTPEnabled {
		mfaToken, err := s.jwt.GenerateMFAToken(account.ID.Hex())
		if err != nil {
			return nil, err
		}
		return &AuthResult{
			MFARequired: true,
			MFAToken:    mfaToken,
		}, nil
	}
	profile, err := s.store.FindProfileByAccount(ctx, account.ID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrNotFound
	}
	_ = s.store.TouchLogin(ctx, account.ID)
	return s.issue(ctx, account, profile, "")
}

type MFALoginInput struct {
	MFAToken string `json:"mfa_token"`
	Code     string `json:"code"`
}

func (s *Service) CompleteMFALogin(ctx context.Context, in MFALoginInput) (*AuthResult, error) {
	accountIDHex, err := s.jwt.ValidateMFAToken(strings.TrimSpace(in.MFAToken))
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
	if !account.TOTPEnabled {
		return nil, ErrMFANotEnabled
	}
	if err := s.verifyAccountMFACode(ctx, account, in.Code, true); err != nil {
		return nil, err
	}
	profile, err := s.store.FindProfileByAccount(ctx, account.ID)
	if err != nil {
		return nil, err
	}
	if profile == nil {
		return nil, ErrNotFound
	}
	_ = s.store.TouchLogin(ctx, account.ID)
	return s.issue(ctx, account, profile, "")
}

func (s *Service) Refresh(ctx context.Context, refreshToken string) (*AuthResult, error) {
	accountIDHex, _, err := s.jwt.ValidateRefreshWithJTI(refreshToken)
	if err != nil {
		return nil, ErrUnauthorized
	}
	accountID, ok := auth.ObjectID(accountIDHex)
	if !ok {
		return nil, ErrUnauthorized
	}

	tokenHash := hashToken(refreshToken)
	session, err := s.store.FindRefreshSessionByHash(ctx, tokenHash)
	if err != nil {
		return nil, err
	}
	if session == nil {
		return nil, ErrUnauthorized
	}
	now := time.Now()
	if session.RevokedAt != nil || session.ReplacedBy != nil {
		// Replay of a rotated or revoked refresh token: revoke entire family.
		_ = s.store.RevokeRefreshFamily(ctx, session.FamilyID, now)
		return nil, ErrUnauthorized
	}
	if now.After(session.ExpiresAt) {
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

	res, newSessionID, err := s.issueSession(ctx, account, profile, session.FamilyID)
	if err != nil {
		return nil, err
	}
	_ = s.store.MarkRefreshSessionReplaced(ctx, session.ID, newSessionID, now)
	return res, nil
}

func (s *Service) Logout(ctx context.Context, refreshToken string) error {
	if strings.TrimSpace(refreshToken) == "" {
		return nil
	}
	session, err := s.store.FindRefreshSessionByHash(ctx, hashToken(refreshToken))
	if err != nil || session == nil {
		return err
	}
	return s.store.RevokeRefreshSession(ctx, session.ID, time.Now())
}

func (s *Service) issue(ctx context.Context, a *domain.Account, p *domain.Profile, familyID string) (*AuthResult, error) {
	res, _, err := s.issueSession(ctx, a, p, familyID)
	return res, err
}

func (s *Service) issueSession(ctx context.Context, a *domain.Account, p *domain.Profile, familyID string) (*AuthResult, bson.ObjectID, error) {
	access, refresh, err := s.jwt.GeneratePair(auth.Claims{
		AccountID:   a.ID.Hex(),
		ProfileID:   p.ID.Hex(),
		Email:       a.Email,
		DisplayName: p.DisplayName,
	})
	if err != nil {
		return nil, bson.ObjectID{}, err
	}
	if familyID == "" {
		familyID = randomFamilyID()
	}
	now := time.Now()
	rs := &domain.RefreshSession{
		ID:        bson.NewObjectID(),
		AccountID: a.ID,
		TokenHash: hashToken(refresh),
		FamilyID:  familyID,
		ExpiresAt: now.Add(s.jwt.RefreshTTL()),
		CreatedAt: now,
	}
	if err := s.store.CreateRefreshSession(ctx, rs); err != nil {
		return nil, bson.ObjectID{}, err
	}
	return &AuthResult{Account: a, Profile: p, AccessToken: access, RefreshToken: refresh}, rs.ID, nil
}

type MeResult struct {
	Account *domain.Account `json:"account"`
	Profile *domain.Profile `json:"profile"`
	Vault   *VaultSummary   `json:"vault"`
}

type VaultSummary struct {
	Version  uint32           `json:"version"`
	KDF      domain.KDFParams `json:"kdf"`
	HasVault bool             `json:"hasVault"`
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
		avatar := strings.TrimSpace(*in.AvatarURL)
		if !validAvatarURL(avatar) {
			return nil, ErrInvalidInput
		}
		set["avatar_url"] = avatar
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
		return ErrPasswordTooShort
	}
	if len(in.NewPassword) > 72 {
		return ErrInvalidInput
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(in.NewPassword), bcrypt.DefaultCost)
	if err != nil {
		return err
	}
	if err := s.store.UpdateAccountPassword(ctx, accountID, string(hash)); err != nil {
		return err
	}
	_ = s.store.RevokeAllAccountRefreshSessions(ctx, accountID, time.Now())
	return nil
}

// ─── Account 2FA (TOTP) ───────────────────────────────────────────────────

type MFASetupResult struct {
	Secret          string `json:"secret"`
	ProvisioningURI string `json:"provisioningUri"`
}

func (s *Service) SetupMFA(ctx context.Context, accountID bson.ObjectID) (*MFASetupResult, error) {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrNotFound
	}
	if account.TOTPEnabled {
		return nil, ErrMFAAlreadyEnabled
	}
	secret, err := auth.GenerateTOTPSecret()
	if err != nil {
		return nil, err
	}
	ct, nonce, err := s.totpSealer.SealBytes("totp", account.ID, []byte(secret))
	if err != nil {
		return nil, err
	}
	if err := s.store.UpdateAccountTOTP(ctx, account.ID, false, ct, nonce, nil); err != nil {
		return nil, err
	}
	return &MFASetupResult{
		Secret:          secret,
		ProvisioningURI: auth.TOTPProvisioningURI("LockKeep", account.Email, secret),
	}, nil
}

type EnableMFAInput struct {
	Code string `json:"code"`
}

type MFAEnableResult struct {
	Enabled       bool     `json:"enabled"`
	RecoveryCodes []string `json:"recoveryCodes"`
}

func (s *Service) EnableMFA(ctx context.Context, accountID bson.ObjectID, in EnableMFAInput) (*MFAEnableResult, error) {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrNotFound
	}
	if account.TOTPEnabled {
		return nil, ErrMFAAlreadyEnabled
	}
	if len(account.TOTPSecretCiphertext) == 0 {
		return nil, ErrInvalidInput
	}
	secretBytes, err := s.totpSealer.OpenBytes("totp", account.ID, account.TOTPSecretCiphertext, account.TOTPSecretNonce)
	if err != nil {
		return nil, err
	}
	if !auth.VerifyTOTPCode(string(secretBytes), in.Code, time.Now()) {
		return nil, ErrInvalidMFACode
	}
	plainCodes, hashes, err := auth.GenerateRecoveryCodes(8)
	if err != nil {
		return nil, err
	}
	if err := s.store.UpdateAccountTOTP(ctx, account.ID, true, account.TOTPSecretCiphertext, account.TOTPSecretNonce, hashes); err != nil {
		return nil, err
	}
	return &MFAEnableResult{Enabled: true, RecoveryCodes: plainCodes}, nil
}

type DisableMFAInput struct {
	Password string `json:"password"`
	Code     string `json:"code"`
}

func (s *Service) DisableMFA(ctx context.Context, accountID bson.ObjectID, in DisableMFAInput) error {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return err
	}
	if account == nil {
		return ErrNotFound
	}
	if !account.TOTPEnabled {
		return ErrMFANotEnabled
	}
	if err := bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)); err != nil {
		return ErrInvalidCredentials
	}
	if err := s.verifyAccountMFACode(ctx, account, in.Code, false); err != nil {
		return err
	}
	return s.store.UpdateAccountTOTP(ctx, account.ID, false, nil, nil, nil)
}

func (s *Service) RegenerateRecoveryCodes(ctx context.Context, accountID bson.ObjectID, in DisableMFAInput) ([]string, error) {
	account, err := s.store.FindAccountByID(ctx, accountID)
	if err != nil {
		return nil, err
	}
	if account == nil {
		return nil, ErrNotFound
	}
	if !account.TOTPEnabled {
		return nil, ErrMFANotEnabled
	}
	if err := bcrypt.CompareHashAndPassword([]byte(account.PasswordHash), []byte(in.Password)); err != nil {
		return nil, ErrInvalidCredentials
	}
	if err := s.verifyAccountMFACode(ctx, account, in.Code, false); err != nil {
		return nil, err
	}
	plainCodes, hashes, err := auth.GenerateRecoveryCodes(8)
	if err != nil {
		return nil, err
	}
	if err := s.store.UpdateAccountTOTP(ctx, account.ID, true, account.TOTPSecretCiphertext, account.TOTPSecretNonce, hashes); err != nil {
		return nil, err
	}
	return plainCodes, nil
}

func (s *Service) verifyAccountMFACode(ctx context.Context, account *domain.Account, code string, allowRecoveryConsume bool) error {
	secretBytes, err := s.totpSealer.OpenBytes("totp", account.ID, account.TOTPSecretCiphertext, account.TOTPSecretNonce)
	if err != nil {
		return err
	}
	if auth.VerifyTOTPCode(string(secretBytes), code, time.Now()) {
		return nil
	}
	if allowRecoveryConsume {
		if idx, ok := auth.MatchRecoveryCode(code, account.TOTPRecoveryHashes); ok {
			nextHashes := make([]string, len(account.TOTPRecoveryHashes))
			copy(nextHashes, account.TOTPRecoveryHashes)
			nextHashes[idx] = ""
			if err := s.store.UpdateAccountTOTP(ctx, account.ID, true, account.TOTPSecretCiphertext, account.TOTPSecretNonce, nextHashes); err != nil {
				return err
			}
			return nil
		}
	}
	return ErrInvalidMFACode
}

// ─── Personal vault ───────────────────────────────────────────────────────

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
	VerificationHash string           `json:"verificationHash"`
	KDF              domain.KDFParams `json:"kdfParams"`
	Reset            bool             `json:"reset,omitempty"`
}

func (s *Service) SetupVault(ctx context.Context, profileID bson.ObjectID, in SetupVaultInput) error {
	if strings.TrimSpace(in.VerificationHash) == "" || in.KDF.Salt == "" {
		return ErrInvalidInput
	}
	if in.KDF.Algorithm == "" {
		in.KDF.Algorithm = "argon2id"
	}
	if !validKDF(in.KDF) {
		return ErrInvalidInput
	}
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return err
	}
	if vault != nil && vault.VerificationHash != "" && !in.Reset {
		return ErrVaultAlreadyExists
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

type RotateVaultItem struct {
	ID     string        `json:"id"`
	Secret domain.Secret `json:"secret"`
}

type RotateVaultInput struct {
	CurrentVerificationHash string            `json:"currentVerificationHash"`
	NewVerificationHash     string            `json:"newVerificationHash"`
	KDF                     domain.KDFParams  `json:"kdfParams"`
	Items                   []RotateVaultItem `json:"items"`
}

func (s *Service) RotateVault(ctx context.Context, profileID bson.ObjectID, in RotateVaultInput) error {
	if strings.TrimSpace(in.CurrentVerificationHash) == "" || strings.TrimSpace(in.NewVerificationHash) == "" || in.KDF.Salt == "" {
		return ErrInvalidInput
	}
	vault, err := s.store.FindVault(ctx, profileID)
	if err != nil {
		return err
	}
	if vault == nil || vault.VerificationHash == "" {
		return ErrVaultNotSetup
	}
	if !hmac.Equal([]byte(vault.VerificationHash), []byte(in.CurrentVerificationHash)) {
		return ErrInvalidVaultPass
	}
	if in.KDF.Algorithm == "" {
		in.KDF.Algorithm = "argon2id"
	}
	if !validKDF(in.KDF) {
		return ErrInvalidInput
	}

	existingItems, err := s.store.ListVaultItems(ctx, profileID)
	if err != nil {
		return err
	}
	byID := make(map[string]domain.VaultItem, len(existingItems))
	for _, item := range existingItems {
		byID[item.ID.Hex()] = item
	}

	seen := make(map[string]struct{}, len(in.Items))
	toUpdate := make([]domain.VaultItem, 0, len(in.Items))
	for _, rotated := range in.Items {
		if _, dup := seen[rotated.ID]; dup {
			return ErrInvalidInput
		}
		item, ok := byID[rotated.ID]
		if !ok || rotated.Secret.Ciphertext == "" {
			return ErrInvalidInput
		}
		seen[rotated.ID] = struct{}{}
		item.Secret = rotated.Secret
		toUpdate = append(toUpdate, item)
	}
	if len(seen) != len(existingItems) {
		return ErrInvalidInput
	}

	for i := range toUpdate {
		if err := s.store.UpdateVaultItem(ctx, &toUpdate[i]); err != nil {
			return err
		}
	}

	nextVersion := vault.Version + 1
	if nextVersion == 0 {
		nextVersion = 1
	}
	return s.store.UpsertVault(ctx, &domain.PersonalVault{
		ProfileID:        profileID,
		Version:          nextVersion,
		VerificationHash: in.NewVerificationHash,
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

func hashToken(raw string) string {
	sum := sha256.Sum256([]byte(raw))
	return hex.EncodeToString(sum[:])
}

func randomFamilyID() string {
	buf := make([]byte, 16)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}
