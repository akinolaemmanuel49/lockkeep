package crypto

import (
	"bytes"
	"testing"
)

func TestDeriveKeyAndHMAC(t *testing.T) {
	k1, err := DeriveKey([]byte("master-secret"), []byte("salt"), "lockkeep:test", 32)
	if err != nil {
		t.Fatalf("DeriveKey: %v", err)
	}
	k2, err := DeriveKey([]byte("master-secret"), []byte("salt"), "lockkeep:test", 32)
	if err != nil {
		t.Fatalf("DeriveKey: %v", err)
	}
	k3, err := DeriveKey([]byte("master-secret"), []byte("salt"), "lockkeep:other", 32)
	if err != nil {
		t.Fatalf("DeriveKey: %v", err)
	}
	if !ConstantTimeEqual(k1, k2) {
		t.Fatal("expected deterministic HKDF output")
	}
	if ConstantTimeEqual(k1, k3) {
		t.Fatal("expected distinct keys for distinct info strings")
	}

	mac1 := HMACSHA256(k1, []byte("payload"))
	mac2 := HMACSHA256(k1, []byte("payload"))
	if len(mac1) != 32 || !ConstantTimeEqual(mac1, mac2) {
		t.Fatal("unexpected HMAC output")
	}
}

func TestSealAndOpen(t *testing.T) {
	dek := make([]byte, 32)
	for i := range dek {
		dek[i] = byte(i + 1)
	}
	aad := []byte("org|path|1")
	plaintext := []byte("super-secret-value")

	ct, nonce, err := Seal(dek, plaintext, aad)
	if err != nil {
		t.Fatalf("Seal: %v", err)
	}
	got, err := Open(dek, ct, nonce, aad)
	if err != nil {
		t.Fatalf("Open: %v", err)
	}
	if !bytes.Equal(got, plaintext) {
		t.Fatalf("plaintext mismatch: got %q, want %q", got, plaintext)
	}

	// Wrong AAD must fail authentication.
	if _, err := Open(dek, ct, nonce, []byte("wrong-aad")); err != ErrCiphertextTampered {
		t.Fatalf("expected ErrCiphertextTampered on wrong AAD, got %v", err)
	}

	// Invalid nonce length must return ErrCiphertextTampered without panicking.
	if _, err := Open(dek, ct, []byte("short"), aad); err != ErrCiphertextTampered {
		t.Fatalf("expected ErrCiphertextTampered on short nonce, got %v", err)
	}

	// Invalid DEK length must return cipher error.
	if _, _, err := Seal([]byte("short-key"), plaintext, aad); err == nil {
		t.Fatal("expected error for invalid AES key size")
	}
}
