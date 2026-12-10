package auth

import (
	"testing"
	"time"
)

func TestGeneratePairRoundTrip(t *testing.T) {
	manager := NewManager(
		[]byte("access-secret-material-at-least-32b"),
		[]byte("refresh-secret-material-at-least-32"),
		5*time.Minute,
		24*time.Hour,
	)
	access, refresh, err := manager.GeneratePair(Claims{
		AccountID:   "6a3be2a35bc42c3293d85cc0",
		ProfileID:   "6a3be2a35bc42c3293d85cc1",
		Email:       "jane@example.com",
		DisplayName: "Jane",
	})
	if err != nil {
		t.Fatalf("generate pair: %v", err)
	}

	claims, err := manager.ValidateAccess(access)
	if err != nil {
		t.Fatalf("validate access: %v", err)
	}
	if claims.AccountID != "6a3be2a35bc42c3293d85cc0" ||
		claims.ProfileID != "6a3be2a35bc42c3293d85cc1" {
		t.Fatalf("unexpected claims: %#v", claims)
	}

	accountID, err := manager.ValidateRefresh(refresh)
	if err != nil {
		t.Fatalf("validate refresh: %v", err)
	}
	if accountID != "6a3be2a35bc42c3293d85cc0" {
		t.Fatalf("unexpected refresh subject: %q", accountID)
	}
}

func TestValidateAccessRejectsWrongSecret(t *testing.T) {
	issuer := NewManager(
		[]byte("issuer-secret-material-at-least-32b"),
		[]byte("issuer-refresh-material-at-least-32"),
		time.Minute,
		time.Hour,
	)
	access, _, err := issuer.GeneratePair(Claims{
		AccountID: "6a3be2a35bc42c3293d85cc0",
		ProfileID: "6a3be2a35bc42c3293d85cc1",
	})
	if err != nil {
		t.Fatalf("generate pair: %v", err)
	}

	verifier := NewManager(
		[]byte("different-secret-material-at-least-32"),
		[]byte("different-refresh-at-least-32-bytes"),
		time.Minute,
		time.Hour,
	)
	if _, err := verifier.ValidateAccess(access); err == nil {
		t.Fatal("expected access token signed with another secret to be rejected")
	}
}
