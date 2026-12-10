package domain

import "testing"

func TestRolePermissions(t *testing.T) {
	cases := []struct {
		role    OrgRole
		perm    Permission
		allowed bool
	}{
		{OrgRoleOwner, PermOrgDelete, true},
		{OrgRoleOwner, PermMemberManage, true},
		{OrgRoleAdmin, PermOrgManage, true},
		{OrgRoleAdmin, PermSecretDelete, true},
		{OrgRoleDeveloper, PermSecretWrite, true},
		{OrgRoleDeveloper, PermSecretDelete, false},
		{OrgRoleDeveloper, PermMemberManage, false},
		{OrgRoleReadonly, PermSecretRead, true},
		{OrgRoleReadonly, PermSecretWrite, false},
		{OrgRoleReadonly, PermProjectManage, false},
	}
	for _, tc := range cases {
		if got := tc.role.Has(tc.perm); got != tc.allowed {
			t.Errorf("%s.Has(%s) = %v, want %v", tc.role, tc.perm, got, tc.allowed)
		}
	}
}

func TestUnknownRoleHasNoPermissions(t *testing.T) {
	if OrgRole("ghost").Has(PermOrgRead) {
		t.Fatal("unknown role should not have permissions")
	}
}
