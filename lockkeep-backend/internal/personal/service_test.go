package personal

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/auth"
	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
	"github.com/gin-gonic/gin"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type memPersonalRepo struct {
	accounts map[bson.ObjectID]domain.Account
	profiles map[bson.ObjectID]domain.Profile
	sessions map[bson.ObjectID]domain.RefreshSession
	vaults   map[bson.ObjectID]domain.PersonalVault
	items    map[bson.ObjectID]domain.VaultItem
	forceErr error
}

func newMemPersonalRepo() *memPersonalRepo {
	return &memPersonalRepo{
		accounts: make(map[bson.ObjectID]domain.Account),
		profiles: make(map[bson.ObjectID]domain.Profile),
		sessions: make(map[bson.ObjectID]domain.RefreshSession),
		vaults:   make(map[bson.ObjectID]domain.PersonalVault),
		items:    make(map[bson.ObjectID]domain.VaultItem),
	}
}

func (r *memPersonalRepo) CreateAccount(_ context.Context, a *domain.Account) error {
	r.accounts[a.ID] = *a
	return nil
}
func (r *memPersonalRepo) FindAccountByEmail(_ context.Context, email string) (*domain.Account, error) {
	if r.forceErr != nil {
		return nil, r.forceErr
	}
	for _, a := range r.accounts {
		if a.Email == email {
			cp := a
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memPersonalRepo) FindAccountByID(_ context.Context, id bson.ObjectID) (*domain.Account, error) {
	a, ok := r.accounts[id]
	if !ok {
		return nil, nil
	}
	cp := a
	return &cp, nil
}
func (r *memPersonalRepo) TouchLogin(_ context.Context, id bson.ObjectID) error {
	if a, ok := r.accounts[id]; ok {
		now := time.Now()
		a.LastLoginAt = &now
		r.accounts[id] = a
	}
	return nil
}
func (r *memPersonalRepo) UpdateAccountPassword(_ context.Context, id bson.ObjectID, hash string) error {
	if a, ok := r.accounts[id]; ok {
		a.PasswordHash = hash
		r.accounts[id] = a
	}
	return nil
}
func (r *memPersonalRepo) UpdateAccountTOTP(_ context.Context, id bson.ObjectID, enabled bool, ct, nonce []byte, hashes []string) error {
	if a, ok := r.accounts[id]; ok {
		a.TOTPEnabled = enabled
		a.TOTPSecretCiphertext = ct
		a.TOTPSecretNonce = nonce
		a.TOTPRecoveryHashes = hashes
		r.accounts[id] = a
	}
	return nil
}
func (r *memPersonalRepo) CreateRefreshSession(_ context.Context, rs *domain.RefreshSession) error {
	r.sessions[rs.ID] = *rs
	return nil
}
func (r *memPersonalRepo) FindRefreshSessionByHash(_ context.Context, hash string) (*domain.RefreshSession, error) {
	for _, s := range r.sessions {
		if s.TokenHash == hash {
			cp := s
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memPersonalRepo) MarkRefreshSessionReplaced(_ context.Context, id, replacedBy bson.ObjectID, at time.Time) error {
	if s, ok := r.sessions[id]; ok {
		s.ReplacedBy = &replacedBy
		s.RevokedAt = &at
		r.sessions[id] = s
	}
	return nil
}
func (r *memPersonalRepo) RevokeRefreshSession(_ context.Context, id bson.ObjectID, at time.Time) error {
	if s, ok := r.sessions[id]; ok {
		s.RevokedAt = &at
		r.sessions[id] = s
	}
	return nil
}
func (r *memPersonalRepo) RevokeRefreshFamily(_ context.Context, familyID string, at time.Time) error {
	for id, s := range r.sessions {
		if s.FamilyID == familyID && s.RevokedAt == nil {
			s.RevokedAt = &at
			r.sessions[id] = s
		}
	}
	return nil
}
func (r *memPersonalRepo) RevokeAllAccountRefreshSessions(_ context.Context, accountID bson.ObjectID, at time.Time) error {
	for id, s := range r.sessions {
		if s.AccountID == accountID && s.RevokedAt == nil {
			s.RevokedAt = &at
			r.sessions[id] = s
		}
	}
	return nil
}
func (r *memPersonalRepo) CreateProfile(_ context.Context, p *domain.Profile) error {
	r.profiles[p.ID] = *p
	return nil
}
func (r *memPersonalRepo) FindProfileByAccount(_ context.Context, accountID bson.ObjectID) (*domain.Profile, error) {
	for _, p := range r.profiles {
		if p.AccountID == accountID {
			cp := p
			return &cp, nil
		}
	}
	return nil, nil
}
func (r *memPersonalRepo) FindProfileByID(_ context.Context, id bson.ObjectID) (*domain.Profile, error) {
	p, ok := r.profiles[id]
	if !ok {
		return nil, nil
	}
	cp := p
	return &cp, nil
}
func (r *memPersonalRepo) UpdateProfile(_ context.Context, id bson.ObjectID, set bson.M) error {
	if p, ok := r.profiles[id]; ok {
		if name, ok := set["display_name"].(string); ok {
			p.DisplayName = name
		}
		r.profiles[id] = p
	}
	return nil
}
func (r *memPersonalRepo) UpsertVault(_ context.Context, v *domain.PersonalVault) error {
	r.vaults[v.ProfileID] = *v
	return nil
}
func (r *memPersonalRepo) FindVault(_ context.Context, profileID bson.ObjectID) (*domain.PersonalVault, error) {
	v, ok := r.vaults[profileID]
	if !ok {
		return nil, nil
	}
	cp := v
	return &cp, nil
}
func (r *memPersonalRepo) CreateVaultItem(_ context.Context, item *domain.VaultItem) error {
	r.items[item.ID] = *item
	return nil
}
func (r *memPersonalRepo) ListVaultItems(_ context.Context, profileID bson.ObjectID) ([]domain.VaultItem, error) {
	var out []domain.VaultItem
	for _, it := range r.items {
		if it.ProfileID == profileID {
			out = append(out, it)
		}
	}
	return out, nil
}
func (r *memPersonalRepo) FindVaultItem(_ context.Context, id, profileID bson.ObjectID) (*domain.VaultItem, error) {
	it, ok := r.items[id]
	if !ok || it.ProfileID != profileID {
		return nil, nil
	}
	cp := it
	return &cp, nil
}
func (r *memPersonalRepo) UpdateVaultItem(_ context.Context, item *domain.VaultItem) error {
	r.items[item.ID] = *item
	return nil
}
func (r *memPersonalRepo) DeleteVaultItem(_ context.Context, id, profileID bson.ObjectID) error {
	if it, ok := r.items[id]; ok && it.ProfileID == profileID {
		delete(r.items, id)
	}
	return nil
}

func newTestPersonalService() (*Service, *memPersonalRepo) {
	repo := newMemPersonalRepo()
	jwt := auth.NewManager([]byte("access-secret-32-bytes-minimum!!"), []byte("refresh-secret-32-bytes-minimum!"), 5*time.Minute, 7*24*time.Hour)
	return NewService(repo, jwt), repo
}

func TestRefreshRotationReplayAndChangePasswordRevocation(t *testing.T) {
	svc, _ := newTestPersonalService()
	ctx := context.Background()

	reg, err := svc.Register(ctx, RegisterInput{Email: "ada@example.com", Password: "password123", DisplayName: "Ada"})
	if err != nil {
		t.Fatalf("Register: %v", err)
	}
	rotated, err := svc.Refresh(ctx, reg.RefreshToken)
	if err != nil {
		t.Fatalf("Refresh: %v", err)
	}
	if rotated.RefreshToken == reg.RefreshToken {
		t.Fatal("expected refresh token to rotate")
	}

	// Replaying old refresh token revokes the entire family.
	if _, err := svc.Refresh(ctx, reg.RefreshToken); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected ErrUnauthorized on replay, got %v", err)
	}
	if _, err := svc.Refresh(ctx, rotated.RefreshToken); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected rotated sibling to be revoked after replay, got %v", err)
	}

	// Fresh login + ChangePassword revokes active sessions.
	loggedIn, err := svc.Login(ctx, LoginInput{Email: "ada@example.com", Password: "password123"})
	if err != nil {
		t.Fatalf("Login: %v", err)
	}
	if err := svc.ChangePassword(ctx, reg.Account.ID, ChangePasswordInput{CurrentPassword: "password123", NewPassword: "new-password123"}); err != nil {
		t.Fatalf("ChangePassword: %v", err)
	}
	if _, err := svc.Refresh(ctx, loggedIn.RefreshToken); !errors.Is(err, ErrUnauthorized) {
		t.Fatalf("expected refresh to fail after password change, got %v", err)
	}
}

func TestAccount2FAAndVaultGuardAndRotation(t *testing.T) {
	svc, _ := newTestPersonalService()
	ctx := context.Background()

	reg, err := svc.Register(ctx, RegisterInput{Email: "grace@example.com", Password: "password123", DisplayName: "Grace"})
	if err != nil {
		t.Fatal(err)
	}

	setup, err := svc.SetupMFA(ctx, reg.Account.ID)
	if err != nil {
		t.Fatalf("SetupMFA: %v", err)
	}
	code, err := auth.GenerateTOTPCode(setup.Secret, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	enabled, err := svc.EnableMFA(ctx, reg.Account.ID, EnableMFAInput{Code: code})
	if err != nil || !enabled.Enabled || len(enabled.RecoveryCodes) != 8 {
		t.Fatalf("EnableMFA failed: res=%#v err=%v", enabled, err)
	}

	// Login now pauses with MFARequired.
	step1, err := svc.Login(ctx, LoginInput{Email: "grace@example.com", Password: "password123"})
	if err != nil || !step1.MFARequired || step1.MFAToken == "" || step1.AccessToken != "" {
		t.Fatalf("expected MFA challenge, got %#v err=%v", step1, err)
	}

	// Single-use recovery code works once, then fails.
	step2, err := svc.CompleteMFALogin(ctx, MFALoginInput{MFAToken: step1.MFAToken, Code: enabled.RecoveryCodes[0]})
	if err != nil || step2.AccessToken == "" {
		t.Fatalf("CompleteMFALogin failed: %v", err)
	}
	if _, err := svc.CompleteMFALogin(ctx, MFALoginInput{MFAToken: step1.MFAToken, Code: enabled.RecoveryCodes[0]}); !errors.Is(err, ErrInvalidMFACode) {
		t.Fatalf("expected reused recovery code to fail, got %v", err)
	}

	// SetupVault overwrite guard + RotateVault.
	kdf1 := domain.KDFParams{Algorithm: "argon2id", Salt: "001122", Memory: 65536, Iterations: 3, Parallelism: 4}
	if err := svc.SetupVault(ctx, reg.Profile.ID, SetupVaultInput{VerificationHash: "hash1", KDF: kdf1}); err != nil {
		t.Fatalf("SetupVault: %v", err)
	}
	if err := svc.SetupVault(ctx, reg.Profile.ID, SetupVaultInput{VerificationHash: "hash2", KDF: kdf1}); !errors.Is(err, ErrVaultAlreadyExists) {
		t.Fatalf("expected ErrVaultAlreadyExists without reset, got %v", err)
	}
	item, err := svc.CreateItem(ctx, reg.Profile.ID, ItemInput{
		Type:   domain.ItemLogin,
		Name:   "GitHub",
		Secret: domain.Secret{Ciphertext: "aa", IV: "bb", Tag: "cc", Version: 1},
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.RotateVault(ctx, reg.Profile.ID, RotateVaultInput{
		CurrentVerificationHash: "hash1",
		NewVerificationHash:     "hash2",
		KDF:                     domain.KDFParams{Algorithm: "argon2id", Salt: "334455", Memory: 65536, Iterations: 3, Parallelism: 4},
		Items:                   []RotateVaultItem{{ID: item.ID.Hex(), Secret: domain.Secret{Ciphertext: "dd", IV: "ee", Tag: "ff", Version: 2}}},
	}); err != nil {
		t.Fatalf("RotateVault: %v", err)
	}
	got, err := svc.GetItem(ctx, reg.Profile.ID, item.ID)
	if err != nil || got.Secret.Ciphertext != "dd" || got.Secret.Version != 2 {
		t.Fatalf("expected rotated item, got %#v err=%v", got, err)
	}
}

func TestHandlerHidesInternalErrors(t *testing.T) {
	gin.SetMode(gin.TestMode)
	svc, repo := newTestPersonalService()
	repo.forceErr = errors.New("mongo: connection refused 10.0.0.5:27017")
	h := NewHandler(svc)

	r := gin.New()
	r.POST("/login", h.Login)
	req := httptest.NewRequest(http.MethodPost, "/login", strings.NewReader(`{"email":"a@b.com","password":"password123"}`))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d", w.Code)
	}
	if strings.Contains(w.Body.String(), "10.0.0.5") {
		t.Fatalf("internal DB error leaked in response: %s", w.Body.String())
	}
}
