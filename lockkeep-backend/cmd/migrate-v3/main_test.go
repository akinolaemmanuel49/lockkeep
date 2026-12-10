package main

import (
	"testing"

	"go.mongodb.org/mongo-driver/v2/bson"
)

// The v2 Mongo driver decodes embedded documents as bson.D even when the
// parent is decoded into bson.M. Migration helpers must accept that shape or
// every legacy vault, metadata block and wrapped key is silently skipped.
func TestAsDocAcceptsDriverShapes(t *testing.T) {
	cases := []struct {
		name  string
		value any
		want  string
	}{
		{"bson.M", bson.M{"salt": "a"}, "a"},
		{"bson.D", bson.D{{Key: "salt", Value: "b"}}, "b"},
		{"map[string]any", map[string]any{"salt": "c"}, "c"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := asDoc(tc.value)
			if !ok {
				t.Fatalf("asDoc(%T) did not accept the value", tc.value)
			}
			if got["salt"] != tc.want {
				t.Fatalf("asDoc(%T)[salt] = %v, want %q", tc.value, got["salt"], tc.want)
			}
		})
	}
}

func TestDocReadsNestedDriverDocument(t *testing.T) {
	user := bson.M{
		"_id": bson.NewObjectID(),
		"vault": bson.D{
			{Key: "version", Value: int32(2)},
			{Key: "verification_hash", Value: "abc"},
			{Key: "kdf", Value: bson.D{
				{Key: "algorithm", Value: "scrypt"},
				{Key: "salt", Value: "deadbeef"},
			}},
		},
	}

	vault, ok := doc(user, "vault")
	if !ok {
		t.Fatal("doc(user, vault) failed")
	}
	if str(vault, "verification_hash") != "abc" || intOf(vault, "version") != 2 {
		t.Fatalf("unexpected vault document: %#v", vault)
	}
	kdf, ok := doc(vault, "kdf")
	if !ok {
		t.Fatal("doc(vault, kdf) failed")
	}
	if str(kdf, "algorithm") != "scrypt" || str(kdf, "salt") != "deadbeef" {
		t.Fatalf("unexpected kdf document: %#v", kdf)
	}
}

func TestNormalizeItemMetadataPrefersCanonicalKeys(t *testing.T) {
	in := bson.M{
		"url":        "https://canonical.example",
		"siteUrl":    "https://legacy.example",
		"identifier": "legacy-user",
	}
	out := normalizeItemMetadata(in)
	if out["url"] != "https://canonical.example" {
		t.Fatalf("canonical url was overwritten: %#v", out)
	}
	if out["username"] != "legacy-user" {
		t.Fatalf("identifier was not aliased to username: %#v", out)
	}
}
