package seal

import (
	"bytes"
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
)

func TestSealOpenJSONRoundTrip(t *testing.T) {
	s, err := New([]byte("test-master-key-material-32-bytes!"))
	if err != nil {
		t.Fatalf("new sealer: %v", err)
	}
	orgID := bson.NewObjectID()
	pathID := bson.NewObjectID()
	data := map[string]any{"value": "s3cr3t", "port": float64(5432)}

	ciphertext, nonce, err := s.SealJSON(orgID, pathID, 3, data)
	if err != nil {
		t.Fatalf("seal: %v", err)
	}
	if len(ciphertext) == 0 || len(nonce) == 0 {
		t.Fatal("seal returned empty ciphertext or nonce")
	}

	var out map[string]any
	if err := s.OpenJSON(orgID, pathID, 3, ciphertext, nonce, &out); err != nil {
		t.Fatalf("open: %v", err)
	}
	if out["value"] != "s3cr3t" || out["port"] != float64(5432) {
		t.Fatalf("unexpected decrypted value: %#v", out)
	}
}

func TestOpenJSONRejectsWrongScope(t *testing.T) {
	s, err := New([]byte("test-master-key-material-32-bytes!"))
	if err != nil {
		t.Fatalf("new sealer: %v", err)
	}
	orgID := bson.NewObjectID()
	pathID := bson.NewObjectID()
	ciphertext, nonce, err := s.SealJSON(orgID, pathID, 1, map[string]any{"value": "a"})
	if err != nil {
		t.Fatalf("seal: %v", err)
	}

	cases := []struct {
		name    string
		org     bson.ObjectID
		path    bson.ObjectID
		version int
	}{
		{"different organization", bson.NewObjectID(), pathID, 1},
		{"different path", orgID, bson.NewObjectID(), 1},
		{"different version", orgID, pathID, 2},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out map[string]any
			if err := s.OpenJSON(tc.org, tc.path, tc.version, ciphertext, nonce, &out); err == nil {
				t.Fatal("expected decryption to fail")
			}
		})
	}
}

func TestKeyRingRotationAndBytes(t *testing.T) {
	s1, err := New([]byte("kek-v1-secret-material-32-bytes!!"))
	if err != nil {
		t.Fatal(err)
	}
	orgID := bson.NewObjectID()
	pathID := bson.NewObjectID()
	ct1, n1, kv1, err := s1.SealJSONVersioned(orgID, pathID, 1, map[string]any{"A": "1"})
	if err != nil || kv1 != 1 {
		t.Fatalf("seal v1: kv=%d err=%v", kv1, err)
	}

	ring, err := NewRing(map[int][]byte{
		1: []byte("kek-v1-secret-material-32-bytes!!"),
		2: []byte("kek-v2-secret-material-32-bytes!!"),
	}, 2)
	if err != nil {
		t.Fatal(err)
	}
	if ring.CurrentVersion() != 2 {
		t.Fatalf("expected current version 2, got %d", ring.CurrentVersion())
	}

	// Old v1 ciphertext (and keyVersion=0 legacy default) still decrypts.
	var out1 map[string]any
	if err := ring.OpenJSONVersioned(orgID, pathID, 1, 0, ct1, n1, &out1); err != nil {
		t.Fatalf("open legacy v1: %v", err)
	}
	if out1["A"] != "1" {
		t.Fatalf("unexpected v1 payload: %#v", out1)
	}

	// New writes use v2.
	ct2, n2, kv2, err := ring.SealJSONVersioned(orgID, pathID, 2, map[string]any{"B": "2"})
	if err != nil || kv2 != 2 {
		t.Fatalf("seal v2: kv=%d err=%v", kv2, err)
	}
	var out2 map[string]any
	if err := ring.OpenJSONVersioned(orgID, pathID, 2, kv2, ct2, n2, &out2); err != nil {
		t.Fatalf("open v2: %v", err)
	}

	// SealBytes / OpenBytes roundtrip.
	id := bson.NewObjectID()
	bct, bn, err := ring.SealBytes("totp", id, []byte("JBSWY3DPEHPK3PXP"))
	if err != nil {
		t.Fatal(err)
	}
	plain, err := ring.OpenBytes("totp", id, bct, bn)
	if err != nil || !bytes.Equal(plain, []byte("JBSWY3DPEHPK3PXP")) {
		t.Fatalf("OpenBytes mismatch: %q err=%v", plain, err)
	}
}
