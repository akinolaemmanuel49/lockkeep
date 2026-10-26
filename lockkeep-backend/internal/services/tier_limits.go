package services

import (
	"errors"

	"github.com/akinolaemmanuel49/lockkeep-backend/internal/domain"
)

var (
	ErrTierLimitExceeded = errors.New("tier limit exceeded")
	ErrNotAllowedOnTier  = errors.New("feature not available on current tier")
)

type TierLimits struct {
	MaxWorkspaces          int
	MaxMembersPerWorkspace int
	MaxServiceAccounts     int
	MaxAPIKeysPerSA        int
	MaxEnvironmentsPerApp  int
	MaxSecretsPerEnv       int
	AuditLogRetentionDays  int
	SSOEnabled             bool
	CustomRolesEnabled     bool
	SIEMExportEnabled      bool
}

var TierLimitMap = map[domain.WorkspaceTier]TierLimits{
	domain.WorkspaceTierFree: {
		MaxWorkspaces:          1,
		MaxMembersPerWorkspace: 3,
		MaxServiceAccounts:     0,
		MaxAPIKeysPerSA:        0,
		MaxEnvironmentsPerApp:  2,
		MaxSecretsPerEnv:       50,
		AuditLogRetentionDays:  7,
		SSOEnabled:             false,
		CustomRolesEnabled:     false,
		SIEMExportEnabled:      false,
	},
	domain.WorkspaceTierPro: {
		MaxWorkspaces:          5,
		MaxMembersPerWorkspace: 25,
		MaxServiceAccounts:     5,
		MaxAPIKeysPerSA:        10,
		MaxEnvironmentsPerApp:  5,
		MaxSecretsPerEnv:       500,
		AuditLogRetentionDays:  90,
		SSOEnabled:             false,
		CustomRolesEnabled:     true,
		SIEMExportEnabled:      false,
	},
	domain.WorkspaceTierEnterprise: {
		MaxWorkspaces:          -1, // unlimited
		MaxMembersPerWorkspace: -1,
		MaxServiceAccounts:     -1,
		MaxAPIKeysPerSA:        -1,
		MaxEnvironmentsPerApp:  -1,
		MaxSecretsPerEnv:       -1,
		AuditLogRetentionDays:  365,
		SSOEnabled:             true,
		CustomRolesEnabled:     true,
		SIEMExportEnabled:      true,
	},
}

func GetTierLimits(tier domain.WorkspaceTier) TierLimits {
	if limits, ok := TierLimitMap[tier]; ok {
		return limits
	}
	return TierLimitMap[domain.WorkspaceTierFree]
}

func (l TierLimits) Unlimited() bool {
	return l.MaxWorkspaces < 0
}

func (l TierLimits) CheckWorkspaceLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxWorkspaces {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) CheckMemberLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxMembersPerWorkspace {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) CheckServiceAccountLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxServiceAccounts {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) CheckAPIKeyLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxAPIKeysPerSA {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) CheckEnvironmentLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxEnvironmentsPerApp {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) CheckSecretLimit(current int) error {
	if l.Unlimited() {
		return nil
	}
	if current >= l.MaxSecretsPerEnv {
		return ErrTierLimitExceeded
	}
	return nil
}

func (l TierLimits) HasFeature(feature string) bool {
	switch feature {
	case "sso":
		return l.SSOEnabled
	case "custom_roles":
		return l.CustomRolesEnabled
	case "siem_export":
		return l.SIEMExportEnabled
	default:
		return false
	}
}
