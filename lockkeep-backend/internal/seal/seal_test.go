package seal

import (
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
