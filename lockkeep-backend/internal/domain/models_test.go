package domain

import "testing"

func TestDomainValidationHelpers(t *testing.T) {
	for _, valid := range []VaultItemType{ItemLogin, ItemCard, ItemNote, ItemIdentity, ItemAPIKey, ItemSSHKey} {
		if !valid.Valid() {
			t.Fatalf("expected %q to be valid", valid)
		}
	}
	if VaultItemType("invalid").Valid() {
		t.Fatal("expected invalid VaultItemType")
	}

	for _, r := range []OrgRole{OrgRoleOwner, OrgRoleAdmin, OrgRoleDeveloper, OrgRoleReadonly} {
		if !r.Valid() {
			t.Fatalf("expected %q to be valid", r)
		}
	}
	if OrgRole("guest").Valid() {
		t.Fatal("expected invalid OrgRole")
	}

	if NormalizeKeyKind(KeyKindEnv) != KeyKindEnv || NormalizeKeyKind("unknown") != KeyKindSecret {
		t.Fatal("unexpected NormalizeKeyKind behavior")
	}
	if !KeyKindEnv.Valid() || !KeyKindSecret.Valid() || KeyKind("other").Valid() {
		t.Fatal("unexpected KeyKind.Valid behavior")
	}
	if !TokenScopeRead.Valid() || !TokenScopeWrite.Valid() || TokenScope("admin").Valid() {
		t.Fatal("unexpected TokenScope.Valid behavior")
	}
}
