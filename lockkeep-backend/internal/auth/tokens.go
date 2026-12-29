// Package auth issues and validates the JWTs shared by the personal and
// organization services. Tokens carry the account (auth principal) and the
// profile (product identity) so downstream handlers never need to join.
package auth

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type Claims struct {
	AccountID   string `json:"acc"`
	ProfileID   string `json:"pid"`
	Email       string `json:"email"`
	DisplayName string `json:"name"`
	jwt.RegisteredClaims
}

type mfaClaims struct {
	Purpose string `json:"purpose"`
	jwt.RegisteredClaims
}

type Manager struct {
	secret        []byte
	refreshSecret []byte
	accessTTL     time.Duration
	refreshTTL    time.Duration
}

func NewManager(secret, refreshSecret []byte, accessTTL, refreshTTL time.Duration) *Manager {
	return &Manager{secret: secret, refreshSecret: refreshSecret, accessTTL: accessTTL, refreshTTL: refreshTTL}
}

func (m *Manager) GeneratePair(c Claims) (access, refresh string, err error) {
	now := time.Now()

	accessClaims := c
	accessClaims.RegisteredClaims = jwt.RegisteredClaims{
		ExpiresAt: jwt.NewNumericDate(now.Add(m.accessTTL)),
		IssuedAt:  jwt.NewNumericDate(now),
		Subject:   c.AccountID,
	}
	access, err = jwt.NewWithClaims(jwt.SigningMethodHS256, accessClaims).SignedString(m.secret)
	if err != nil {
		return "", "", err
	}

	jti, err := randomHex(16)
	if err != nil {
		return "", "", err
	}
	refreshClaims := jwt.RegisteredClaims{
		ID:        jti,
		ExpiresAt: jwt.NewNumericDate(now.Add(m.refreshTTL)),
		IssuedAt:  jwt.NewNumericDate(now),
		Subject:   c.AccountID,
	}
	refresh, err = jwt.NewWithClaims(jwt.SigningMethodHS256, refreshClaims).SignedString(m.refreshSecret)
	if err != nil {
		return "", "", err
	}
	return access, refresh, nil
}

func (m *Manager) ValidateAccess(tokenString string) (*Claims, error) {
	token, err := jwt.ParseWithClaims(tokenString, &Claims{}, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return m.secret, nil
	})
	if err != nil {
		return nil, err
	}
	claims, ok := token.Claims.(*Claims)
	if !ok || !token.Valid {
		return nil, errors.New("invalid token")
	}
	return claims, nil
}

// ValidateRefresh returns only the account subject; the caller re-loads the
// profile so revoked/renamed profiles cannot be spoofed from an old token.
func (m *Manager) ValidateRefresh(tokenString string) (accountID string, err error) {
	accountID, _, err = m.ValidateRefreshWithJTI(tokenString)
	return accountID, err
}

func (m *Manager) ValidateRefreshWithJTI(tokenString string) (accountID string, jti string, err error) {
	var rc jwt.RegisteredClaims
	token, err := jwt.ParseWithClaims(tokenString, &rc, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return m.refreshSecret, nil
	})
	if err != nil {
		return "", "", err
	}
	if !token.Valid || rc.Subject == "" {
		return "", "", errors.New("invalid refresh token")
	}
	return rc.Subject, rc.ID, nil
}

// GenerateMFAToken creates a short-lived single-purpose token used between
// password verification and 2FA code verification.
func (m *Manager) GenerateMFAToken(accountID string) (string, error) {
	now := time.Now()
	claims := mfaClaims{
		Purpose: "mfa",
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   accountID,
			IssuedAt:  jwt.NewNumericDate(now),
			ExpiresAt: jwt.NewNumericDate(now.Add(5 * time.Minute)),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(m.secret)
}

func (m *Manager) ValidateMFAToken(tokenString string) (string, error) {
	var mc mfaClaims
	token, err := jwt.ParseWithClaims(tokenString, &mc, func(t *jwt.Token) (any, error) {
		if _, ok := t.Method.(*jwt.SigningMethodHMAC); !ok {
			return nil, errors.New("unexpected signing method")
		}
		return m.secret, nil
	})
	if err != nil {
		return "", err
	}
	if !token.Valid || mc.Purpose != "mfa" || mc.Subject == "" {
		return "", errors.New("invalid mfa token")
	}
	return mc.Subject, nil
}

func (m *Manager) RefreshTTL() time.Duration {
	return m.refreshTTL
}

func (m *Manager) Secret() []byte {
	return m.secret
}

func ObjectID(hex string) (bson.ObjectID, bool) {
	id, err := bson.ObjectIDFromHex(hex)
	if err != nil {
		return bson.ObjectID{}, false
	}
	return id, true
}

func randomHex(nBytes int) (string, error) {
	buf := make([]byte, nBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}
