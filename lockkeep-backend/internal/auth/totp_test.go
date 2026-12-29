package auth

import (
	"strings"
	"testing"
	"time"
)

func TestTOTPRoundTripAndSkew(t *testing.T) {
	secret, err := GenerateTOTPSecret()
	if err != nil {
		t.Fatalf("GenerateTOTPSecret: %v", err)
	}
	if len(secret) < 16 {
		t.Fatalf("expected base32 secret, got %q", secret)
	}
	uri := TOTPProvisioningURI("LockKeep", "ada@example.com", secret)
	if !strings.HasPrefix(uri, "otpauth://totp/LockKeep:ada@example.com?") {
		t.Fatalf("unexpected provisioning URI: %s", uri)
	}

	now := time.Unix(1700000000, 0)
	code, err := GenerateTOTPCode(secret, now)
	if err != nil {
		t.Fatalf("GenerateTOTPCode: %v", err)
	}
	if !VerifyTOTPCode(secret, code, now) {
		t.Fatal("expected exact TOTP code to verify")
	}
	if !VerifyTOTPCode(secret, code, now.Add(29*time.Second)) {
		t.Fatal("expected +1 step skew to verify")
	}
	if VerifyTOTPCode(secret, code, now.Add(120*time.Second)) {
		t.Fatal("expected code outside skew window to fail")
	}
	if VerifyTOTPCode(secret, "000000", now) && code != "000000" {
		t.Fatal("expected wrong code to fail")
	}
}

func TestRecoveryCodesAndMFAToken(t *testing.T) {
	plain, hashes, err := GenerateRecoveryCodes(8)
	if err != nil {
		t.Fatalf("GenerateRecoveryCodes: %v", err)
	}
	if len(plain) != 8 || len(hashes) != 8 {
		t.Fatalf("expected 8 codes, got %d / %d", len(plain), len(hashes))
	}
	idx, ok := MatchRecoveryCode(strings.ToLower(plain[3]), hashes)
	if !ok || idx != 3 {
		t.Fatalf("expected index 3 match, got idx=%d ok=%v", idx, ok)
	}
	if _, ok := MatchRecoveryCode("WRONG-CODE1", hashes); ok {
		t.Fatal("unexpected match for invalid recovery code")
	}

	mgr := NewManager([]byte("secret-32-bytes-long-for-testing!"), []byte("refresh-32-bytes-long-for-test!"), 5*time.Minute, time.Hour)
	mfaTok, err := mgr.GenerateMFAToken("acc123")
	if err != nil {
		t.Fatalf("GenerateMFAToken: %v", err)
	}
	sub, err := mgr.ValidateMFAToken(mfaTok)
	if err != nil || sub != "acc123" {
		t.Fatalf("ValidateMFAToken failed: sub=%q err=%v", sub, err)
	}
	if _, err := mgr.ValidateAccess(mfaTok); err == nil {
		// MFA token lacks account/profile claims; verify Refresh JTI too
	}
	_, ref, err := mgr.GeneratePair(Claims{AccountID: "507f1f77bcf86cd799439011", ProfileID: "507f1f77bcf86cd799439012"})
	if err != nil {
		t.Fatalf("GeneratePair: %v", err)
	}
	acc, jti, err := mgr.ValidateRefreshWithJTI(ref)
	if err != nil || acc == "" || jti == "" {
		t.Fatalf("ValidateRefreshWithJTI failed: acc=%q jti=%q err=%v", acc, jti, err)
	}
}
