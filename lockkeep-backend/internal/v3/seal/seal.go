// Package seal implements the server-managed encryption used by the shared
// vault. Each organization gets a KEK derived from the deployment master key
// via HKDF, then per-secret AES-256-GCM keys derived from the org KEK and the
// secret path. This keeps one compromised ciphertext from exposing siblings.
package seal

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"

	appcrypto "github.com/akinolaemmanuel49/lockkeep-backend/internal/crypto"
	"go.mongodb.org/mongo-driver/v2/bson"
)

type Sealer struct {
	master []byte
}

func New(master []byte) (*Sealer, error) {
	if len(master) == 0 {
		master = make([]byte, 32)
		if _, err := io.ReadFull(rand.Reader, master); err != nil {
			return nil, err
		}
	}
	return &Sealer{master: master}, nil
}

func (s *Sealer) orgKey(orgID bson.ObjectID) ([]byte, error) {
	return appcrypto.DeriveKey(s.master, nil, "lockkeep:v3:org:"+orgID.Hex(), 32)
}

func (s *Sealer) pathKey(orgID bson.ObjectID, pathID bson.ObjectID) ([]byte, error) {
	return appcrypto.DeriveKey(s.master, nil, "lockkeep:v3:path:"+orgID.Hex()+":"+pathID.Hex(), 32)
}

// aad binds ciphertext to (org, secret path, version).
func aad(orgID, pathID bson.ObjectID, version int) []byte {
	return []byte(orgID.Hex() + "|" + pathID.Hex() + "|" + itoa(version))
}

func (s *Sealer) SealJSON(orgID, pathID bson.ObjectID, version int, value any) (ciphertext, nonce []byte, err error) {
	key, err := s.pathKey(orgID, pathID)
	if err != nil {
		return nil, nil, err
	}
	plaintext, err := json.Marshal(value)
	if err != nil {
		return nil, nil, err
	}
	return appcrypto.Seal(key, plaintext, aad(orgID, pathID, version))
}

func (s *Sealer) OpenJSON(orgID, pathID bson.ObjectID, version int, ciphertext, nonce []byte, out any) error {
	key, err := s.pathKey(orgID, pathID)
	if err != nil {
		return err
	}
	plaintext, err := appcrypto.Open(key, ciphertext, nonce, aad(orgID, pathID, version))
	if err != nil {
		return err
	}
	return json.Unmarshal(plaintext, out)
}

// OrgKey is exposed so migrations can re-encrypt legacy environment secrets
// under the same per-organization key material.
func (s *Sealer) OrgKey(orgID bson.ObjectID) ([]byte, error) { return s.orgKey(orgID) }

var ErrEmptyCiphertext = errors.New("empty ciphertext")

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [20]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}
